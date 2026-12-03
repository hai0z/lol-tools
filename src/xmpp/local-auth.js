import https from "node:https";
import { findLoLClientLockfile, readLoLLockfile, LeagueClient } from "./league-client.js";
import { findRiotClientLockfile, readLockfile } from "../lcu.js";
import { decodeJwtPayload } from "./rso.js";

const MIN_REMAINING_SECONDS = 90;

function extractValidToken(data, source) {
  const token = data?.token || data?.accessToken;
  if (!token || typeof token !== "string" || token.split(".").length !== 3) {
    return null;
  }
  let expSec = null;
  try {
    const payload = decodeJwtPayload(token);
    if (typeof payload?.exp === "number") expSec = payload.exp;
  } catch {
    return null;
  }
  if (!expSec && typeof data?.expiry === "number") {
    expSec = data.expiry > 1e12 ? Math.floor(data.expiry / 1000) : data.expiry;
  }
  const nowSec = Math.floor(Date.now() / 1000);
  const expiresIn = expSec ? expSec - nowSec : 3000;
  if (expiresIn < MIN_REMAINING_SECONDS) return null;
  return {
    access_token: token,
    id_token: null,
    expires_in: expiresIn,
    source,
  };
}

function httpsGetJson({ port, password, path }) {
  return new Promise((resolve, reject) => {
    const auth = "Basic " + Buffer.from(`riot:${password}`).toString("base64");
    const req = https.request(
      {
        host: "127.0.0.1",
        port,
        path,
        method: "GET",
        agent: false,
        rejectUnauthorized: false,
        timeout: 3000,
        headers: {
          Authorization: auth,
          Accept: "application/json",
          Connection: "close",
        },
      },
      (res) => {
        const chunks = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () => {
          if (res.statusCode && res.statusCode >= 200 && res.statusCode < 300) {
            try {
              resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
            } catch (err) {
              reject(err);
            }
          } else {
            reject(new Error(`HTTP ${res.statusCode}`));
          }
        });
      },
    );
    req.on("error", reject);
    req.on("timeout", () => {
      req.destroy();
      reject(new Error("timeout"));
    });
    req.end();
  });
}

// Read LCU's own active access token + entitlements token directly from local LCU API.
// 100% local & read-only — ZERO calls to auth.riotgames.com, entitlements.auth.riotgames.com,
// or pas.si.riotgames.com, preventing any session conflict with Riot Vanguard (VAN 185).
export async function readLocalLcuSession(lcuClient = null) {
  let lcu = lcuClient;
  let lock = null;
  if (!lcu) {
    const lolLockPath = await findLoLClientLockfile();
    if (!lolLockPath) return null;
    lock = await readLoLLockfile(lolLockPath);
    lcu = new LeagueClient({ port: lock.port, password: lock.password });
  }
  const [authData, entData] = await Promise.all([
    lcu.get("/lol-rso-auth/v1/authorization/access-token").catch(() => null),
    lcu.get("/entitlements/v1/token").catch(() => null),
  ]);
  const parsed = extractValidToken(authData, "lcu-safe");
  if (!parsed) return null;
  const entitlementsToken = entData?.token || null;
  return {
    ...parsed,
    entitlements_token: entitlementsToken,
    lcu,
    lock,
  };
}

// Fallback auth: try reading an active RSO access token from a running
// League Client (LCU) or Riot Client UI local API. Safe and read-only —
// never touches Riot Client's persisted PSL refresh token.
export async function readLocalClientAccessToken() {
  // 1. Try League Client (LCU) first — always has /lol-rso-auth when LoL is open.
  try {
    const lolLockPath = await findLoLClientLockfile();
    if (lolLockPath) {
      const lock = await readLoLLockfile(lolLockPath);
      const lcu = new LeagueClient({ port: lock.port, password: lock.password });
      const data = await lcu.get("/lol-rso-auth/v1/authorization/access-token");
      const parsed = extractValidToken(data, "lcu");
      if (parsed) return parsed;
    }
  } catch {}

  // 2. Try Riot Client local API (works when Riot Client UI is open).
  try {
    const rcLockPath = await findRiotClientLockfile();
    if (rcLockPath) {
      const lock = await readLockfile(rcLockPath);
      const data = await httpsGetJson({
        port: lock.port,
        password: lock.password,
        path: "/rso-auth/v1/authorization/access-token",
      });
      const parsed = extractValidToken(data, "riot-client");
      if (parsed) return parsed;
    }
  } catch {}

  return null;
}
