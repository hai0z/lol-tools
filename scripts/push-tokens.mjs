// Reauth using local Riot cookies, then push the fresh access/pas tokens
// to GitHub repo secrets. The tracker workflow consumes those tokens
// instead of reauthing from a blocked datacenter IP.
//
// Usage:
//   node scripts/push-tokens.mjs               # one-shot: reauth + push, then exit
//   node scripts/push-tokens.mjs --watch       # loop: refresh every 50min
//
// Required env (read from .env):
//   RIOT_SSID, RIOT_TDID, ... — same as xmpp-tracker.js cookie mode
//   GH_REPO                   — "owner/repo" (defaults to detecting from git remote)
//
// Required: `gh` CLI installed and authenticated (`gh auth status`).
import "dotenv/config";
import { spawn } from "node:child_process";
import { readCookiesFromEnv } from "../src/xmpp/cookies.js";
import { reauth, fetchPasToken, decodeJwtPayload } from "../src/xmpp/rso.js";

const WATCH = process.argv.includes("--watch");
const REFRESH_INTERVAL_MS = 50 * 60_000; // 50min — token TTL is 60min

const GH_EXE = process.env.GH_PATH || (process.platform === "win32"
  ? "C:\\Program Files\\GitHub CLI\\gh.exe"
  : "gh");

function run(cmd, args, { input } = {}) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { stdio: ["pipe", "pipe", "pipe"] });
    let out = "", err = "";
    p.stdout.on("data", (d) => out += d);
    p.stderr.on("data", (d) => err += d);
    p.on("error", reject);
    p.on("close", (code) => {
      if (code === 0) resolve({ stdout: out, stderr: err });
      else reject(new Error(`${cmd} exited ${code}: ${err.trim() || out.trim()}`));
    });
    if (input != null) p.stdin.end(input);
    else p.stdin.end();
  });
}

async function detectRepo() {
  if (process.env.GH_REPO) return process.env.GH_REPO;
  const { stdout } = await run("git", ["remote", "get-url", "origin"]);
  // ssh: git@github.com:owner/repo.git  |  https: https://github.com/owner/repo.git
  const m = stdout.trim().match(/[:/]([^/:]+\/[^/]+?)(?:\.git)?$/);
  if (!m) throw new Error(`cannot parse repo from origin URL: ${stdout.trim()}`);
  return m[1];
}

async function pushSecret(repo, name, value) {
  // Pass via --body argument directly (not stdin) — JWT tokens are URL-safe
  // base64 + dots, no shell-unsafe chars, and this avoids stdin EOL conversion
  // on Windows that was corrupting tokens.
  if (/[\r\n]/.test(value)) {
    throw new Error(`secret ${name} contains newline — refusing to push`);
  }
  await run(GH_EXE, ["secret", "set", name, "--repo", repo, "--body", value]);
  console.log(`  ✓ ${name} pushed (len=${value.length})`);
}

async function refreshOnce(repo) {
  const cookies = readCookiesFromEnv();
  if (!cookies) throw new Error("RIOT_SSID missing in .env");

  console.log(`[${new Date().toISOString()}] reauth...`);
  const tokens = await reauth(cookies);
  const pas = await fetchPasToken(tokens.access_token);
  const pasPayload = decodeJwtPayload(pas);
  const accessPayload = decodeJwtPayload(tokens.access_token);
  console.log(`  affinity=${pasPayload.affinity}, access expires in ${tokens.expires_in}s (at ${new Date(accessPayload.exp * 1000).toISOString()})`);

  console.log(`  pushing to ${repo}...`);
  await pushSecret(repo, "RIOT_ACCESS_TOKEN", tokens.access_token);
  await pushSecret(repo, "RIOT_PAS_TOKEN", pas);
  console.log(`  done`);
}

async function main() {
  const repo = await detectRepo();
  console.log(`repo: ${repo}, watch=${WATCH}`);

  await refreshOnce(repo);

  if (!WATCH) return;

  while (true) {
    await new Promise((r) => setTimeout(r, REFRESH_INTERVAL_MS));
    try {
      await refreshOnce(repo);
    } catch (err) {
      console.error(`refresh failed: ${err.message}`);
      // Retry in 5min — usually a transient network issue or expired cookies.
      await new Promise((r) => setTimeout(r, 5 * 60_000));
    }
  }
}

main().catch((err) => {
  console.error("FATAL:", err.message);
  process.exit(1);
});
