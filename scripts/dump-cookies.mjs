// Read Riot cookies from RiotGamesPrivateSettings.yaml and print them in
// .env format. Use locally (where Riot Client is installed) to generate
// env vars for headless deployment (GitHub Actions / VPS).
//
// Usage:
//   node scripts/dump-cookies.mjs              # print to stdout
//   node scripts/dump-cookies.mjs > .env.riot  # save to file
import { readRiotCookies } from "../src/xmpp/cookies.js";

const COOKIE_NAMES = ["ssid", "tdid", "clid", "csid", "sub", "asid", "ccid"];

const cookies = await readRiotCookies();
const byName = new Map(cookies.map((c) => [c.name, c.value]));

const missing = [];
for (const name of COOKIE_NAMES) {
  const v = byName.get(name);
  if (!v) {
    missing.push(name);
    continue;
  }
  console.log(`RIOT_${name.toUpperCase()}=${v}`);
}

if (missing.length > 0) {
  console.error(`\n# WARN: missing cookies — ${missing.join(", ")}`);
  console.error(`# (open Riot Client and log in to refresh cookies)`);
}
