// Scan LCU /help endpoint to enumerate all available LoL Client endpoints.
// Run while LoL Client is open: `node scripts/explore-lcu.mjs`
//
// Prints categorized endpoint list + optionally fetches sample data for
// interesting personal endpoints.

import { findLoLClientLockfile, readLoLLockfile, LeagueClient } from "../src/xmpp/league-client.js";

const INTERESTING_PREFIXES = [
  "/lol-",
  "/riotclient/",
  "/player-",
  "/process-control/",
  "/data-store/",
];

// Sample endpoints we'll actually call to verify they return data.
const SAMPLE_ENDPOINTS = [
  ["GET", "/lol-summoner/v1/current-summoner"],
  ["GET", "/lol-ranked/v1/current-ranked-stats"],
  ["GET", "/lol-ranked/v1/signature-ranked-stats"],
  ["GET", "/lol-chat/v1/me"],
  ["GET", "/lol-chat/v1/friends"],
  ["GET", "/lol-chat/v1/conversations"],
  ["GET", "/lol-loot/v1/player-loot"],
  ["GET", "/lol-inventory/v2/inventory?inventoryTypes=CHAMPION"],
  ["GET", "/lol-collections/v1/inventories/CHAMPION"],
  ["GET", "/lol-match-history/v1/products/lol/current-summoner/matches?begIndex=0&endIndex=5"],
  ["GET", "/lol-honor-v2/v1/profile-info"],
  ["GET", "/lol-honor-v2/v1/honor-options"],
  ["GET", "/lol-end-of-game/v1/eog-stats-block"],
  ["GET", "/lol-clash/v1/team"],
  ["GET", "/lol-leagues/v1/master/queue/RANKED_SOLO_5x5"],
  ["GET", "/lol-platform-config/v1/namespaces/LcuSocial"],
  ["GET", "/lol-store/v1/getStoreUrl"],
  ["GET", "/lol-store/v1/wallet"],
  ["GET", "/lol-summoner/v1/profile-privacy"],
  ["GET", "/lol-pre-end-of-game/v1/currentSequenceEvent"],
  ["GET", "/lol-perks/v1/currentpage"],
  ["GET", "/lol-perks/v1/pages"],
  ["GET", "/performance/threads"],
  ["GET", "/lol-gameflow/v1/availability"],
  ["GET", "/lol-gameflow/v1/session"],
  ["GET", "/lol-spectator/v1/spectate/launch"],
  ["GET", "/lol-tft/v1/tft-mission-assets-public-data"],
  ["GET", "/riotclient/region-locale"],
  ["GET", "/riotclient/get-locale"],
  ["GET", "/riotclient/auth-token"],
  ["GET", "/lol-rso-auth/v1/authorization"],
];

async function main() {
  const lockPath = await findLoLClientLockfile();
  if (!lockPath) {
    console.error("LoL Client lockfile not found — is the client running?");
    process.exit(1);
  }
  const lock = await readLoLLockfile(lockPath);
  console.log(`LCU on port ${lock.port}`);
  const lcu = new LeagueClient({ port: lock.port, password: lock.password });

  console.log("\n=== Sampling known-interesting endpoints ===\n");
  for (const [method, path] of SAMPLE_ENDPOINTS) {
    try {
      const result = await lcu.request(method, path);
      const preview = JSON.stringify(result).slice(0, 200);
      console.log(`✓ ${method} ${path}`);
      console.log(`    → ${preview}${preview.length >= 200 ? "..." : ""}\n`);
    } catch (err) {
      console.log(`✗ ${method} ${path}  (${err.status || err.message})`);
    }
  }

  console.log("\n=== Asking LCU for its full endpoint list (/help) ===\n");
  try {
    const help = await lcu.request("GET", "/help?format=Full");
    const fns = help.functions || {};
    const grouped = {};
    for (const name of Object.keys(fns)) {
      const fn = fns[name];
      const url = fn.help?.tags?.path || fn.url || name;
      const method = fn.help?.tags?.method || "?";
      const prefix = (url.match(/^\/[a-z0-9-]+/i) || ["other"])[0];
      if (!INTERESTING_PREFIXES.some((p) => url.startsWith(p))) continue;
      grouped[prefix] = grouped[prefix] || [];
      grouped[prefix].push(`${method.padEnd(6)} ${url}`);
    }
    for (const [group, list] of Object.entries(grouped).sort()) {
      console.log(`\n--- ${group} (${list.length}) ---`);
      list.sort();
      for (const line of list.slice(0, 40)) console.log("  " + line);
      if (list.length > 40) console.log(`  ... and ${list.length - 40} more`);
    }
  } catch (err) {
    console.error(`/help failed: ${err.message}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
