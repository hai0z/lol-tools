import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";

// We avoid pulling a full YAML parser dependency. The RiotGamesPrivateSettings.yaml
// uses a very narrow YAML subset that we can parse line-by-line.
//
// Structure (relevant parts):
//   riot-login:
//       persist:
//           session:
//               cookies:
//                   hostOnly: "true"
//                   httpOnly: "true"
//                   name: "asid"
//                   path: "/"
//                   persistent: "true"
//                   secureOnly: "true"
//                   value: "<jwt-ish>"
//                   ... (next cookie immediately after, same indent)
//   rso-authenticator:
//       tdid:
//           domain: "..riotgames.com"
//           name: "tdid"
//           value: "..."
//
// Strategy: walk lines, track current indent level. Whenever we see `name:` at
// some indent, start a new cookie record. Accumulate key/value pairs at that
// same indent until either another `name:` appears or indent drops.

function defaultSettingsPath() {
  const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local");
  return path.join(localAppData, "Riot Games", "Riot Client", "Data", "RiotGamesPrivateSettings.yaml");
}

function parseLine(line) {
  const m = line.match(/^(\s*)([\w-]+):\s*(.*)$/);
  if (!m) return null;
  return {
    indent: m[1].length,
    key: m[2],
    rawValue: m[3],
  };
}

function unquote(s) {
  s = s.trim();
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    return s.slice(1, -1);
  }
  return s;
}

export async function readRiotCookies(filePath = defaultSettingsPath()) {
  const raw = await fs.readFile(filePath, "utf8");
  const lines = raw.split(/\r?\n/);

  const cookies = [];
  let current = null;
  let cookieIndent = null;

  for (const rawLine of lines) {
    const parsed = parseLine(rawLine);
    if (!parsed) continue;

    if (parsed.key === "name" && parsed.rawValue) {
      if (current) cookies.push(current);
      current = { name: unquote(parsed.rawValue) };
      cookieIndent = parsed.indent;
      continue;
    }

    if (current && parsed.indent === cookieIndent && parsed.rawValue) {
      current[parsed.key] = unquote(parsed.rawValue);
    } else if (current && parsed.indent < cookieIndent) {
      cookies.push(current);
      current = null;
      cookieIndent = null;
    }
  }
  if (current) cookies.push(current);

  return cookies;
}

// Build a cookie array from env vars — for headless environments (CI, VPS)
// where Riot Client isn't installed. Only `RIOT_SSID` is required; the rest
// are optional and only included if set.
export function readCookiesFromEnv(env = process.env) {
  const ssid = env.RIOT_SSID;
  if (!ssid) return null;
  const cookies = [{ name: "ssid", value: ssid }];
  for (const name of ["tdid", "clid", "csid", "sub", "asid", "ccid"]) {
    const v = env[`RIOT_${name.toUpperCase()}`];
    if (v) cookies.push({ name, value: v });
  }
  return cookies;
}

export function buildCookieHeader(cookies, names = null) {
  const filtered = names ? cookies.filter((c) => names.includes(c.name)) : cookies;
  return filtered.map((c) => `${c.name}=${c.value}`).join("; ");
}

export function summarizeCookies(cookies) {
  return cookies.map((c) => ({
    name: c.name,
    valueLength: (c.value || "").length,
    domain: c.domain || "(default)",
    expiryTime: c.expiryTime || null,
  }));
}
