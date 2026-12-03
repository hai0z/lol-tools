import { buildCookieHeader } from "./cookies.js";

// Riot Client uses this exact User-Agent for RSO auth requests.
// Cloudflare fingerprints UA + IP — using the real client UA helps pass.
const RIOT_CLIENT_UA =
  "RiotClient/91.0.4.1.10 (Windows; 10;;Professional, x64)";

const REAUTH_PARAMS = {
  client_id: "riot-client",
  nonce: "1",
  redirect_uri: "http://localhost/redirect",
  response_type: "token id_token",
  scope: "openid link ban lol_region account",
};

export function buildAuthorizeUrl() {
  const u = new URL("https://auth.riotgames.com/authorize");
  for (const [k, v] of Object.entries(REAUTH_PARAMS)) u.searchParams.set(k, v);
  return u.toString();
}

export function parseTokenFromRedirect(location) {
  // Location header looks like: http://localhost/redirect#access_token=...&scope=...&id_token=...&token_type=Bearer&expires_in=3600
  if (!location) throw new Error("No Location header on /authorize response");
  const hashIdx = location.indexOf("#");
  if (hashIdx < 0) throw new Error(`No fragment in redirect: ${location}`);
  const frag = location.slice(hashIdx + 1);
  const params = new URLSearchParams(frag);
  const access_token = params.get("access_token");
  const id_token = params.get("id_token");
  const expires_in = Number(params.get("expires_in") || 3600);
  if (!access_token) throw new Error(`No access_token in redirect: ${location.slice(0, 200)}`);
  return { access_token, id_token, expires_in };
}

export async function reauth(cookies) {
  const url = buildAuthorizeUrl();
  const cookieHeader = buildCookieHeader(cookies);

  const res = await fetch(url, {
    method: "GET",
    redirect: "manual",
    headers: {
      "User-Agent": RIOT_CLIENT_UA,
      Cookie: cookieHeader,
      Accept: "*/*",
      "Accept-Language": "en-US,en;q=0.9",
    },
  });

  // Expected: 303 / 302 / 301 with Location header containing tokens in fragment.
  // If Cloudflare blocks: 403 with HTML body.
  if (res.status >= 300 && res.status < 400) {
    const loc = res.headers.get("location");
    const tokens = parseTokenFromRedirect(loc);
    return tokens;
  }

  if (res.status === 200) {
    // Sometimes auth returns 200 with login HTML if cookies expired.
    const body = await res.text();
    throw new Error(
      `RSO reauth returned 200 (cookies likely expired). Body starts: ${body.slice(0, 200)}`,
    );
  }

  const body = await res.text().catch(() => "");
  throw new Error(`RSO reauth failed: ${res.status} ${res.statusText} — ${body.slice(0, 300)}`);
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
    throw new Error(`PAS fetch failed: ${res.status} ${res.statusText} — ${body.slice(0, 200)}`);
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
    throw new Error(`Entitlements fetch failed: ${res.status} — ${body.slice(0, 200)}`);
  }
  const j = await res.json();
  if (!j.entitlements_token) throw new Error(`No entitlements_token in response`);
  return j.entitlements_token;
}

export function decodeJwtPayload(jwt) {
  const parts = jwt.split(".");
  if (parts.length < 2) throw new Error("Malformed JWT");
  // base64url -> base64
  let b64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
  while (b64.length % 4) b64 += "=";
  const json = Buffer.from(b64, "base64").toString("utf8");
  return JSON.parse(json);
}
