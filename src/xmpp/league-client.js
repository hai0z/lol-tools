import fs from "node:fs/promises";
import https from "node:https";

const DEFAULT_LCU_LOCKFILE_PATHS = [
  "C:\\Riot Games\\League of Legends\\lockfile",
  "D:\\Riot Games\\League of Legends\\lockfile",
  "E:\\Riot Games\\League of Legends\\lockfile",
  "C:\\Riot Games\\Liên Minh Huyền Thoại\\lockfile",
  "D:\\Riot Games\\Liên Minh Huyền Thoại\\lockfile",
];

export async function findLoLClientLockfile(extraPaths = []) {
  const all = [...extraPaths.filter(Boolean), ...DEFAULT_LCU_LOCKFILE_PATHS];
  for (const p of all) {
    try {
      await fs.access(p);
      return p;
    } catch {}
  }
  return null;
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
    this.agent = new https.Agent({ rejectUnauthorized: false, keepAlive: true });
    this.authHeader = "Basic " + Buffer.from(`riot:${password}`).toString("base64");
  }

  request(method, path, body = null) {
    return new Promise((resolve, reject) => {
      const headers = {
        Authorization: this.authHeader,
        Accept: "application/json",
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
          path,
          method,
          agent: this.agent,
          headers,
          timeout: 5000,
        },
        (res) => {
          const chunks = [];
          res.on("data", (c) => chunks.push(c));
          res.on("end", () => {
            const text = Buffer.concat(chunks).toString("utf8");
            const status = res.statusCode || 0;
            if (status >= 200 && status < 300) {
              try {
                resolve(text ? JSON.parse(text) : null);
              } catch {
                resolve(text);
              }
            } else {
              const err = new Error(`LCU ${status} ${method} ${path}`);
              err.status = status;
              err.body = text.slice(0, 200);
              reject(err);
            }
          });
        },
      );
      req.on("error", reject);
      req.on("timeout", () => {
        req.destroy();
        reject(new Error(`LCU timeout ${method} ${path}`));
      });
      if (payload) req.write(payload);
      req.end();
    });
  }

  get(p) { return this.request("GET", p); }
  post(p, body) { return this.request("POST", p, body); }
}
