// Test headless ledge endpoints — Bearer + Entitlements from cookies, no LoL Client needed.
import { readRiotCookies } from "../src/xmpp/cookies.js";
import { reauth, fetchEntitlementsToken } from "../src/xmpp/rso.js";

async function main() {
  console.log("Reading cookies...");
  const cookies = await readRiotCookies();
  console.log("Re-authing...");
  const tokens = await reauth(cookies);
  console.log("Fetching entitlements...");
  const ent = await fetchEntitlementsToken(tokens.access_token);

  // PUUID self — extracted from sample run earlier
  const puuid = "6aa59ccb-e49d-5b73-b15a-8ca5289e9c2b";

  const headers = {
    Authorization: `Bearer ${tokens.access_token}`,
    "X-Riot-Entitlements-JWT": ent,
    Accept: "application/json",
    "User-Agent": "LeagueOfLegendsClient/15.10",
  };

  const endpoints = [
    ["GET", `https://vn2-red.lol.sgp.pvp.net/leagues-ledge/v2/rankedStats/puuid/${puuid}`],
    ["GET", `https://vn2-red.lol.sgp.pvp.net/summoner-ledge/v1/regions/VN2/summonerprofile/${puuid}`],
    ["GET", `https://vn2-red.lol.sgp.pvp.net/leaverbuster-ledge/restrictionInfo`],
    ["GET", `https://vn2-red.lol.sgp.pvp.net/loot/v2/player/${puuid}/loot/definitions`],
    ["GET", `https://vn2-red.lol.sgp.pvp.net/missions/v5/player`],
    ["GET", `https://vn2-red.lol.sgp.pvp.net/missions/public/v1/product/${puuid}/missions/me`],
    ["GET", `https://vn2-red.lol.sgp.pvp.net/statstones/v1/players/${puuid}/statstones`],
    ["GET", `https://vn2-red.lol.sgp.pvp.net/challenges-client/v2/summary-player-data`],
    ["POST", `https://vn2-red.lol.sgp.pvp.net/summoner-ledge/v1/regions/VN2/summoners/puuids`, [puuid]],
  ];

  for (const [method, url, body] of endpoints) {
    try {
      const opts = { method, headers };
      if (body) {
        opts.body = JSON.stringify(body);
        opts.headers = { ...headers, "Content-Type": "application/json" };
      }
      const res = await fetch(url, opts);
      const text = await res.text();
      const short = text.replace(/\s+/g, " ").slice(0, 300);
      const path = url.replace("https://vn2-red.lol.sgp.pvp.net", "");
      if (res.ok) {
        console.log(`\n✓ ${res.status} ${method} ${path}`);
        console.log(`  ${short}${text.length > 300 ? "..." : ""}`);
      } else {
        console.log(`\n✗ ${res.status} ${method} ${path}`);
        console.log(`  ${short.slice(0, 200)}`);
      }
    } catch (err) {
      console.log(`✗ ERR ${method} ${url}: ${err.message}`);
    }
  }
}

main().catch((err) => {
  console.error("Fatal:", err);
  process.exit(1);
});
