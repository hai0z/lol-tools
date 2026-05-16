// Persistent encounter database — remembers everyone you've played with or
// against in past matches. Keyed by "gameName#tagLine" (lowercased).
//
// Each encounter has `wasAlly` to distinguish teammate vs enemy.
//
// Storage shape:
//   {
//     "name#tag": {
//        riotId: "Name#TAG",
//        puuid: "...",
//        encounters: [
//          { matchId, timestamp, wasAlly, won, championName, championAgainst, queueId }
//        ]
//     }
//   }

import fs from "node:fs/promises";
import path from "node:path";

const DEFAULT_PATH = path.resolve(process.cwd(), "rival-db.json");
const MAX_ENCOUNTERS_PER_PLAYER = 20;

export class RivalDb {
  constructor({ filePath = DEFAULT_PATH, logger = console } = {}) {
    this.filePath = filePath;
    this.logger = logger;
    this.data = {};
  }

  async load() {
    try {
      const raw = await fs.readFile(this.filePath, "utf8");
      this.data = JSON.parse(raw);
      const n = Object.keys(this.data).length;
      this.logger.log?.(`[rival-db] loaded ${n} players from ${this.filePath}`);
    } catch (err) {
      if (err.code !== "ENOENT") this.logger.warn?.(`[rival-db] load fail: ${err.message}`);
      this.data = {};
    }
  }

  async save() {
    try {
      await fs.writeFile(this.filePath, JSON.stringify(this.data, null, 2), "utf8");
    } catch (err) {
      this.logger.warn?.(`[rival-db] save fail: ${err.message}`);
    }
  }

  static key(gameName, tagLine) {
    return `${(gameName || "").toLowerCase()}#${(tagLine || "").toLowerCase()}`;
  }

  // Upsert a single encounter. `wasAlly` true = teammate, false = enemy.
  // `selfWon` is your win result for that match.
  upsert({ gameName, tagLine, puuid, championName, matchId, timestamp, queueId, wasAlly, selfWon, selfChampion }) {
    if (!gameName || !tagLine) return;
    const k = RivalDb.key(gameName, tagLine);
    if (!this.data[k]) {
      this.data[k] = {
        riotId: `${gameName}#${tagLine}`,
        puuid: puuid || null,
        encounters: [],
      };
    }
    const rec = this.data[k];
    if (puuid && !rec.puuid) rec.puuid = puuid;
    // Skip duplicate matchId entries (already recorded).
    if (matchId && rec.encounters.some((e) => e.matchId === matchId)) return;
    rec.encounters.push({
      matchId: matchId || null,
      timestamp: timestamp || Date.now(),
      wasAlly: !!wasAlly,
      // From this player's perspective: ally won when you won, enemy won when you lost.
      won: selfWon === undefined ? null : (wasAlly ? !!selfWon : !selfWon),
      championName: championName || null,
      championAgainst: selfChampion || null,
      queueId: queueId || null,
    });
    if (rec.encounters.length > MAX_ENCOUNTERS_PER_PLAYER) {
      rec.encounters.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
      rec.encounters = rec.encounters.slice(0, MAX_ENCOUNTERS_PER_PLAYER);
    }
  }

  lookup(gameName, tagLine) {
    return this.data[RivalDb.key(gameName, tagLine)] || null;
  }

  // Aggregated stats split by ally vs enemy.
  // Returns:
  //   {
  //     riotId, total,
  //     asAlly: { games, wins, losses, winRate },
  //     asEnemy: { games, wins, losses, winRate }, // wins = times this player beat YOU
  //     lastSeen, lastWasAlly,
  //     topChamps: [{ name, count }]
  //   }
  stats(gameName, tagLine) {
    const r = this.lookup(gameName, tagLine);
    if (!r) return null;
    const enc = r.encounters || [];

    const asAlly = { games: 0, wins: 0, losses: 0 };
    const asEnemy = { games: 0, wins: 0, losses: 0 };
    let lastSeen = 0;
    let lastWasAlly = null;
    const champCount = {};

    for (const e of enc) {
      const bucket = e.wasAlly ? asAlly : asEnemy;
      bucket.games++;
      if (e.won === true) bucket.wins++;
      else if (e.won === false) bucket.losses++;
      if (e.timestamp && e.timestamp > lastSeen) {
        lastSeen = e.timestamp;
        lastWasAlly = e.wasAlly;
      }
      if (e.championName) champCount[e.championName] = (champCount[e.championName] || 0) + 1;
    }
    asAlly.winRate = asAlly.games ? asAlly.wins / asAlly.games : 0;
    asEnemy.winRate = asEnemy.games ? asEnemy.wins / asEnemy.games : 0;

    const topChamps = Object.entries(champCount)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([name, count]) => ({ name, count }));

    return {
      riotId: r.riotId,
      total: enc.length,
      asAlly,
      asEnemy,
      lastSeen,
      lastWasAlly,
      topChamps,
    };
  }

  size() {
    return Object.keys(this.data).length;
  }
}
