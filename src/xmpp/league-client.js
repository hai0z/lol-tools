import fs from "node:fs/promises";
import path from "node:path";
import https from "node:https";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

const DEFAULT_LCU_LOCKFILE_PATHS = [
  "C:\\Riot Games\\League of Legends\\lockfile",
  "D:\\Riot Games\\League of Legends\\lockfile",
  "E:\\Riot Games\\League of Legends\\lockfile",
  "F:\\Riot Games\\League of Legends\\lockfile",
  "G:\\Riot Games\\League of Legends\\lockfile",
  "H:\\Riot Games\\League of Legends\\lockfile",
  "C:\\Riot Games\\Liên Minh Huyền Thoại\\lockfile",
  "D:\\Riot Games\\Liên Minh Huyền Thoại\\lockfile",
  "E:\\Riot Games\\Liên Minh Huyền Thoại\\lockfile",
];

// Riot Client writes this product lockfile the moment it starts launching LoL
// (often 15-35s BEFORE LeagueClient.exe creates its own LCU lockfile).
const LOL_PRODUCT_LOCKFILE_PATHS = [
  path.join(
    process.env.PROGRAMDATA || "C:\\ProgramData",
    "Riot Games",
    "Metadata",
    "league_of_legends.live",
    "league_of_legends.live.lockfile",
  ),
  path.join(
    process.env.PROGRAMDATA || "C:\\ProgramData",
    "Riot Games",
    "Metadata",
    "league_of_legends.pbe",
    "league_of_legends.pbe.lockfile",
  ),
];

// Single shared, non-keepAlive HTTPS agent with a strict concurrency cap of 2 sockets.
// CRITICAL FOR VAN 185: LeagueClient.exe's RemotingServer on Windows has a 64-socket
// Winsock FD_SETSIZE ceiling (~62 client slots). Leaking per-instance keepAlive agents
// freezes RemotingServer within ~3 minutes, blocking League of Legends.exe's own
// LCURemotingClient & Vanguard session heartbeats -> Reason(25) Anti Cheat Exit / VAN 185.
// Using keepAlive: false + Connection: close + maxSockets: 2 guarantees 0 idle sockets
// and at most 2 transient sockets across the entire process.
const SHARED_LCU_AGENT = new https.Agent({
  rejectUnauthorized: false,
  keepAlive: false,
  maxSockets: 2,
});

// Dynamically discover LoL install folders from RiotClientInstalls.json (cached 60s)
// so custom drives / folders are always detected without hardcoding every letter.
let _cachedInstallLockfiles = [];
let _cachedInstallLockfilesAt = 0;

async function getDiscoveredLockfilePaths() {
  const now = Date.now();
  if (now - _cachedInstallLockfilesAt < 60_000) {
    return _cachedInstallLockfiles;
  }
  _cachedInstallLockfilesAt = now;
  const installsPath = path.join(
    process.env.PROGRAMDATA || "C:\\ProgramData",
    "Riot Games",
    "RiotClientInstalls.json",
  );
  const found = [];
  try {
    const raw = await fs.readFile(installsPath, "utf8");
    const data = JSON.parse(raw);
    const assoc = data?.associated_client;
    if (assoc && typeof assoc === "object") {
      for (const dir of Object.keys(assoc)) {
        if (!dir || typeof dir !== "string") continue;
        const lower = dir.toLowerCase();
        if (lower.includes("league of legends") || lower.includes("liên minh")) {
          found.push(path.join(path.normalize(dir), "lockfile"));
        }
      }
    }
  } catch {}
  _cachedInstallLockfiles = found;
  return found;
}

function isPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    // EPERM means the process exists (elevated / owned by another context); ESRCH means dead.
    return err?.code === "EPERM";
  }
}

export async function findLoLClientLockfile(extraPaths = []) {
  const discovered = await getDiscoveredLockfilePaths();
  const seen = new Set();
  const all = [...extraPaths.filter(Boolean), ...discovered, ...DEFAULT_LCU_LOCKFILE_PATHS];
  for (const p of all) {
    const norm = path.normalize(p);
    const key = norm.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    try {
      const raw = await fs.readFile(norm, "utf8");
      const parts = raw.trim().split(":");
      if (parts.length < 5) continue;
      const pid = Number(parts[1]);
      // Reject stale lockfiles left behind by a crashed LeagueClient process
      if (pid > 0 && !isPidAlive(pid)) continue;
      return norm;
    } catch {}
  }
  return null;
}

// Riot Client holds an exclusive OS file lock on `league_of_legends.live.lockfile`
// ONLY while League of Legends is actively launching/running. Trying `r+` distinguishes
// an actively locked launch file (EBUSY/EPERM/EACCES -> true) from a stale unlocked
// 0-byte leftover file from an earlier crash or uninstalled PBE (open succeeds -> false).
export async function isLoLProductLockfilePresent() {
  for (const p of LOL_PRODUCT_LOCKFILE_PATHS) {
    try {
      await fs.access(p);
    } catch {
      continue;
    }
    try {
      const fh = await fs.open(p, "r+");
      await fh.close();
      // File opened cleanly for read+write => NOT held by Riot Client (stale leftover)
    } catch (err) {
      if (err?.code === "EBUSY" || err?.code === "EACCES" || err?.code === "EPERM") {
        return true;
      }
    }
  }
  return false;
}

// Cached + in-flight-deduplicated Windows process check for all Vanguard-protected
// Riot game processes. Catches:
//   - LeagueClient.exe / LeagueClientUx.exe booting BEFORE LCU lockfile exists
//   - League of Legends.exe in-game when user enables "Close client during game"
//   - VALORANT.exe / VALORANT-Win64-Shipping.exe (shares Vanguard session!)
let _procCache = null;
let _procCacheAt = 0;
let _procInFlight = null;

export async function getActiveVanguardGames({ force = false } = {}) {
  if (process.platform !== "win32") {
    return {
      leagueClientRunning: false,
      leagueGameRunning: false,
      valorantRunning: false,
      anyVanguardGameRunning: false,
    };
  }
  const now = Date.now();
  if (!force && _procCache && now - _procCacheAt < 2500) {
    return _procCache;
  }
  if (_procInFlight) return _procInFlight;

  _procInFlight = (async () => {
    try {
      const { stdout } = await execFileAsync("tasklist", ["/FO", "CSV", "/NH"], {
        windowsHide: true,
        timeout: 4000,
      });
      const lower = stdout.toLowerCase();
      const leagueClientRunning =
        lower.includes('"leagueclient.exe"') || lower.includes('"leagueclientux.exe"');
      const leagueGameRunning = lower.includes('"league of legends.exe"');
      const valorantRunning =
        lower.includes('"valorant.exe"') ||
        lower.includes('"valorant-win64-shipping.exe"') ||
        lower.includes('"valorant-win64-shipping"');
      const snap = {
        leagueClientRunning,
        leagueGameRunning,
        valorantRunning,
        anyVanguardGameRunning: leagueClientRunning || leagueGameRunning || valorantRunning,
      };
      _procCache = snap;
      _procCacheAt = Date.now();
      return snap;
    } catch {
      return (
        _procCache || {
          leagueClientRunning: false,
          leagueGameRunning: false,
          valorantRunning: false,
          anyVanguardGameRunning: false,
        }
      );
    } finally {
      _procInFlight = null;
    }
  })();

  return _procInFlight;
}

export async function readLoLLockfile(filePath) {
  const raw = await fs.readFile(filePath, "utf8");
  const parts = raw.trim().split(":");
  if (parts.length < 5) throw new Error(`Malformed LoL lockfile: ${raw}`);
  return {
    name: parts[0],
    pid: Number(parts[1]),
    port: Number(parts[2]),
    password: parts[3],
    protocol: parts[4],
  };
}

export class LeagueClient {
  constructor({ port, password, logger = console }) {
    this.port = port;
    this.password = password;
    this.logger = logger;
    // Reuse shared bounded non-keepAlive agent so NO caller can ever leak sockets to LCU.
    this.agent = SHARED_LCU_AGENT;
    this.authHeader = "Basic " + Buffer.from(`riot:${password}`).toString("base64");
  }

  request(method, reqPath, body = null) {
    return new Promise((resolve, reject) => {
      let settled = false;
      const doneOk = (v) => {
        if (settled) return;
        settled = true;
        resolve(v);
      };
      const doneErr = (err) => {
        if (settled) return;
        settled = true;
        reject(err);
      };

      const headers = {
        Authorization: this.authHeader,
        Accept: "application/json",
        Connection: "close",
      };
      let payload = null;
      if (body !== null) {
        payload = JSON.stringify(body);
        headers["Content-Type"] = "application/json";
        headers["Content-Length"] = Buffer.byteLength(payload);
      }
      const req = https.request(
        {
          host: "127.0.0.1",
          port: this.port,
          path: reqPath,
          method,
          agent: this.agent,
          headers,
          timeout: 5000,
        },
        (res) => {
          const chunks = [];
          res.on("data", (c) => chunks.push(c));
          res.on("error", (err) => doneErr(err));
          res.on("end", () => {
            const text = Buffer.concat(chunks).toString("utf8");
            const status = res.statusCode || 0;
            if (status >= 200 && status < 300) {
              try {
                doneOk(text ? JSON.parse(text) : null);
              } catch {
                doneOk(text);
              }
            } else {
              const err = new Error(`LCU ${status} ${method} ${reqPath}`);
              err.status = status;
              err.body = text.slice(0, 200);
              doneErr(err);
            }
          });
        },
      );
      req.on("error", (err) => doneErr(err));
      req.on("timeout", () => {
        req.destroy();
        doneErr(new Error(`LCU timeout ${method} ${reqPath}`));
      });
      if (payload) req.write(payload);
      req.end();
    });
  }

  get(p) { return this.request("GET", p); }
  post(p, body) { return this.request("POST", p, body); }
  destroy() {
    // Shared agent is non-keepAlive and closes sockets automatically on response end.
  }
}
