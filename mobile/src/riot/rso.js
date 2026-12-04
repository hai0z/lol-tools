import { Buffer } from "buffer";

export const REDIRECT_URI = "http://localhost/redirect";

export const AUTHORIZE_URL =
  "https://auth.riotgames.com/authorize" +
  "?client_id=riot-client" +
  "&nonce=1" +
  "&redirect_uri=" + encodeURIComponent(REDIRECT_URI) +
  "&response_type=token+id_token" +
  "&scope=openid+link+ban+lol_region+account";

const RIOT_CLIENT_UA =
  "RiotClient/91.0.4.1.10 (Windows; 10;;Professional, x64)";

export function parseTokenFromRedirect(url) {
  if (!url || typeof url !== "string") return null;
  if (!url.startsWith(REDIRECT_URI)) return null;
  const hashIdx = url.indexOf("#");
  if (hashIdx < 0) return null;
  const frag = url.slice(hashIdx + 1);
  const params = {};
  for (const pair of frag.split("&")) {
    const eq = pair.indexOf("=");
    if (eq < 0) continue;
    const k = decodeURIComponent(pair.slice(0, eq));
    const v = decodeURIComponent(pair.slice(eq + 1));
    params[k] = v;
  }
  const access_token = params.access_token;
  const id_token = params.id_token || null;
  const expires_in = Number(params.expires_in || 3600);
  if (!access_token || access_token.split(".").length !== 3) return null;
  return { access_token, id_token, expires_in };
}

export function decodeJwtPayload(jwt) {
  if (!jwt || typeof jwt !== "string") throw new Error("Malformed JWT");
  const parts = jwt.split(".");
  if (parts.length < 2) throw new Error("Malformed JWT");
  let b64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
  while (b64.length % 4) b64 += "=";
  const json = Buffer.from(b64, "base64").toString("utf8");
  return JSON.parse(json);
}

export function extractSelfAccountFromTokens(tokens) {
  let puuid = null;
  let riotId = null;
  try {
    if (tokens?.access_token) {
      const pl = decodeJwtPayload(tokens.access_token);
      puuid = pl?.sub || null;
    }
  } catch {}
  try {
    if (tokens?.id_token) {
      const idPl = decodeJwtPayload(tokens.id_token);
      if (idPl?.acct?.game_name) {
        riotId = idPl.acct.tag_line
          ? `${idPl.acct.game_name}#${idPl.acct.tag_line}`
          : idPl.acct.game_name;
      }
    }
  } catch {}
  return { puuid, riotId };
}

export async function fetchPasToken(accessToken) {
  const res = await fetch("https://riot-geo.pas.si.riotgames.com/pas/v1/service/chat", {
    method: "GET",
    headers: {
      "User-Agent": RIOT_CLIENT_UA,
      Authorization: `Bearer ${accessToken}`,
    },
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`PAS fetch failed (${res.status}): ${body.slice(0, 160)}`);
  }
  return (await res.text()).trim();
}

export async function fetchEntitlementsToken(accessToken) {
  const res = await fetch("https://entitlements.auth.riotgames.com/api/token/v1", {
    method: "POST",
    headers: {
      "User-Agent": RIOT_CLIENT_UA,
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify({ urn: "urn:entitlement" }),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`Entitlements fetch failed (${res.status}): ${body.slice(0, 160)}`);
  }
  const j = await res.json();
  if (!j?.entitlements_token) {
    throw new Error("Missing entitlements_token in Riot response");
  }
  return j.entitlements_token;
}
