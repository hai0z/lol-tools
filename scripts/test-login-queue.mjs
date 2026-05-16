// Test login-queue → session token → ledge endpoints flow.
import { readRiotCookies } from "../src/xmpp/cookies.js";
import { reauth, fetchEntitlementsToken } from "../src/xmpp/rso.js";

// Custom reauth with broader scopes matching the real LoL Client token.
async function reauthWithLolScope(cookies) {
  const { buildCookieHeader } = await import("../src/xmpp/cookies.js");
  const cookieHeader = buildCookieHeader(cookies);
  const u = new URL("https://auth.riotgames.com/authorize");
  u.searchParams.set("client_id", "riot-client");
  u.searchParams.set("nonce", "1");
  u.searchParams.set("redirect_uri", "http://localhost/redirect");
  u.searchParams.set("response_type", "token id_token");
  u.searchParams.set("scope", "openid offline_access lol ban account lol_region summoner");

  const res = await fetch(u.toString(), {
    method: "GET",
    redirect: "manual",
    headers: {
      "User-Agent": "RiotClient/91.0.4.1.10 (Windows; 10;;Professional, x64)",
      Cookie: cookieHeader,
      Accept: "*/*",
    },
  });
  if (res.status >= 300 && res.status < 400) {
    const loc = res.headers.get("location");
    const frag = loc.split("#")[1];
    const params = new URLSearchParams(frag);
    return {
      access_token: params.get("access_token"),
      expires_in: Number(params.get("expires_in") || 3600),
    };
  }
  throw new Error(`reauth failed: ${res.status}`);
}

async function main() {
  const cookies = await readRiotCookies();
  const tokens = await reauthWithLolScope(cookies);
  // Inspect claims of our token
  const payload = JSON.parse(Buffer.from(tokens.access_token.split(".")[1], "base64url").toString());
  console.log("Our RSO scopes:", payload.scp);
  console.log("Our RSO claims:", payload.clm);
  const ent = await fetchEntitlementsToken(tokens.access_token);
  console.log(`RSO access_token: ${tokens.access_token.slice(0, 40)}...`);

  // Step 1: POST login-queue with RSO token — try multiple body variants
  console.log("\n=== Step 1: login-queue ===");
  const bodies = [
    null,
    "",
    "{}",
    JSON.stringify({ clientName: "lcu" }),
    JSON.stringify({ clientName: "lcu-windows" }),
    JSON.stringify({ clientName: "client" }),
    JSON.stringify({ cuid: 0, clientName: "lcu" }),
  ];
  let lqText, lqJson;
  for (const body of bodies) {
    const lqRes = await fetch("https://apse1-red.pp.sgp.pvp.net/login-queue/v2/login/products/lol/regions/VN2", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${tokens.access_token}`,
        ...(body !== null ? { "Content-Type": "application/json" } : {}),
        Accept: "application/json",
        "User-Agent": "RiotClient/91.0.4.1.10 (Windows; 10;;Professional, x64)",
      },
      ...(body !== null ? { body } : {}),
    });
    lqText = await lqRes.text();
    console.log(`  body=${JSON.stringify(body)?.slice(0, 40)}: ${lqRes.status} ${lqText.slice(0, 150)}`);
    if (lqRes.ok) {
      lqJson = JSON.parse(lqText);
      break;
    }
  }
  if (!lqJson) {
    console.log("All variants 403/error — request blocked");
    return;
  }
  const loginToken = lqJson.token;
  console.log(`Got LT: ${loginToken.slice(0, 40)}...`);

  // Step 2: exchange LT for session token
  console.log("\n=== Step 2: session-external ===");
  const candidates = [
    ["POST", "https://apse1-red.pp.sgp.pvp.net/session-external/v1/session/create"],
    ["POST", "https://apse1-red.pp.sgp.pvp.net/session-external/v1/session"],
    ["POST", "https://apse1-red.pp.sgp.pvp.net/session-external/v2/session/create"],
  ];
  let sessionToken = null;
  for (const [method, url] of candidates) {
    const res = await fetch(url, {
      method,
      headers: {
        Authorization: `Bearer ${loginToken}`,
        Accept: "application/json",
        "User-Agent": "LeagueOfLegendsClient/15.10",
        "Content-Type": "application/json",
      },
      body: "{}",
    });
    const text = await res.text();
    console.log(`${res.status} ${method} ${url.replace("https://apse1-red.pp.sgp.pvp.net", "")}`);
    console.log(`  ${text.slice(0, 300)}`);
    if (res.ok) {
      try {
        const j = JSON.parse(text);
        sessionToken = j.token || j;
        if (typeof sessionToken === "string" && sessionToken.startsWith("ey")) {
          console.log(`  ✓ Got LST: ${sessionToken.slice(0, 40)}...`);
          break;
        }
      } catch {}
    }
  }

  if (!sessionToken) {
    console.log("\nNo session token obtained — trying ledge endpoints with login token directly:");
    sessionToken = loginToken;
  }

  // Step 3: try ledge endpoints with session token
  console.log("\n=== Step 3: ledge endpoints ===");
  const puuid = "6aa59ccb-e49d-5b73-b15a-8ca5289e9c2b";
  const tests = [
    `https://vn2-red.lol.sgp.pvp.net/leagues-ledge/v2/rankedStats/puuid/${puuid}`,
    `https://vn2-red.lol.sgp.pvp.net/summoner-ledge/v1/regions/VN2/summonerprofile/${puuid}`,
    `https://vn2-red.lol.sgp.pvp.net/loot/v2/player/${puuid}/loot/definitions`,
    `https://vn2-red.lol.sgp.pvp.net/leaverbuster-ledge/restrictionInfo`,
  ];
  for (const url of tests) {
    const res = await fetch(url, {
      headers: {
        Authorization: `Bearer ${sessionToken}`,
        "X-Riot-Entitlements-JWT": ent,
        Accept: "application/json",
        "User-Agent": "LeagueOfLegendsClient/15.10",
      },
    });
    const text = await res.text();
    const path = url.replace("https://vn2-red.lol.sgp.pvp.net", "");
    console.log(`\n${res.status} GET ${path}`);
    console.log(`  ${text.slice(0, 350)}`);
  }
}

main().catch((err) => { console.error("Fatal:", err); process.exit(1); });
