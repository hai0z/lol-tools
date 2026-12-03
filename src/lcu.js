import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import https from "node:https";

function defaultRiotClientLockfilePaths() {
  const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local");
  return [
    path.join(localAppData, "Riot Games", "Riot Client", "Config", "lockfile"),
    path.join(localAppData, "Riot Games", "Riot Client", "lockfile"),
  ];
}

export async function findRiotClientLockfile(extraPaths = []) {
  const all = [...extraPaths.filter(Boolean), ...defaultRiotClientLockfilePaths()];
  for (const p of all) {
    try {
      await fs.access(p);
      return p;
    } catch {}
  }
  return null;
}

export async function readLockfile(filePath) {
  const raw = await fs.readFile(filePath, "utf8");
  // Format: "<name>:<pid>:<port>:<password>:https"
  const parts = raw.trim().split(":");
  if (parts.length < 5) throw new Error(`Malformed lockfile: ${raw}`);
  return {
    name: parts[0],
    pid: Number(parts[1]),
    port: Number(parts[2]),
    password: parts[3],
    protocol: parts[4],
  };
}

// Shared non-keepAlive agent capped at 1 socket so RiotClientServices.exe's
// RemotingServer NEVER accumulates leaked keep-alive sockets while app runs in tray.
const SHARED_RIOT_CLIENT_AGENT = new https.Agent({
  rejectUnauthorized: false,
  keepAlive: false,
  maxSockets: 1,
});

export class RiotClientApi {
  constructor({ port, password, logger = console }) {
    this.port = port;
    this.password = password;
    this.logger = logger;
    this.agent = SHARED_RIOT_CLIENT_AGENT;
    this.authHeader = "Basic " + Buffer.from(`riot:${password}`).toString("base64");
  }

  #request(p) {
    return new Promise((resolve, reject) => {
      let settled = false;
      const doneOk = (v) => { if (!settled) { settled = true; resolve(v); } };
      const doneErr = (e) => { if (!settled) { settled = true; reject(e); } };
      const req = https.request(
        {
          host: "127.0.0.1",
          port: this.port,
          path: p,
          method: "GET",
          agent: this.agent,
          timeout: 4000,
          headers: {
            Authorization: this.authHeader,
            Accept: "application/json",
            Connection: "close",
          },
        },
        (res) => {
          const chunks = [];
          res.on("data", (c) => chunks.push(c));
          res.on("error", doneErr);
          res.on("end", () => {
            const body = Buffer.concat(chunks).toString("utf8");
            if (res.statusCode && res.statusCode >= 200 && res.statusCode < 300) {
              try {
                doneOk(body ? JSON.parse(body) : null);
              } catch {
                doneErr(new Error(`RiotClient ${p}: invalid JSON — ${body.slice(0, 100)}`));
              }
            } else {
              doneErr(new Error(`RiotClient ${res.statusCode} ${p}: ${body.slice(0, 200)}`));
            }
          });
        },
      );
      req.on("error", doneErr);
      req.on("timeout", () => {
        req.destroy();
        doneErr(new Error(`RiotClient timeout ${p}`));
      });
      req.end();
    });
  }

  async getFriends() {
    const r = await this.#request("/chat/v4/friends");
    return r?.friends || [];
  }

  async getPresences() {
    const r = await this.#request("/chat/v4/presences");
    return r?.presences || [];
  }

  async getSelfSession() {
    return this.#request("/chat/v1/session");
  }
}
