// Polls the Live Client Data API every N minutes during an active game.
// Picks the worst-performing teammate (you included) and fires onTick({ worst, allTeam, gameTime }).
//
// "Worst" = lowest KDA ratio. Ties broken by most deaths.

import https from "node:https";
import { setTimeout as sleep } from "node:timers/promises";

const LIVE_API = { host: "127.0.0.1", port: 2999 };

function get(path) {
  return new Promise((resolve) => {
    const req = https.request(
      {
        ...LIVE_API,
        path,
        agent: false,
        rejectUnauthorized: false,
        timeout: 2000,
        headers: { Connection: "close" },
      },
      (res) => {
        const chunks = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () => resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString("utf8") }));
      },
    );
    req.on("error", () => resolve({ status: "ERR", body: "" }));
    req.on("timeout", () => { req.destroy(); resolve({ status: "TIMEOUT", body: "" }); });
    req.end();
  });
}

export class WorstPlayerWatcher {
  constructor({ logger = console, onTick, intervalMs = 5 * 60_000, minGameTime = 60 }) {
    this.logger = logger;
    this.onTick = onTick;
    this.intervalMs = intervalMs;
    this.minGameTime = minGameTime; // don't fire before this many seconds in
    this.running = false;
    this.lastFiredGameTime = 0;
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.logger.log?.("[worst-player] watcher started");
    this.#loop().catch((err) => this.logger.error?.(`[worst-player] fatal: ${err.message}`));
  }

  stop() {
    this.running = false;
  }

  async #loop() {
    while (this.running) {
      try {
        const stats = await get("/liveclientdata/gamestats");
        if (stats.status === 200) {
          const gd = JSON.parse(stats.body);
          if (gd.gameTime !== undefined && gd.gameTime > this.minGameTime) {
            const all = await get("/liveclientdata/allgamedata");
            if (all.status === 200) {
              const data = JSON.parse(all.body);
              const ap = data.activePlayer;
              const me = data.allPlayers?.find((p) => p.riotIdGameName === ap.riotIdGameName);
              if (me) {
                const myTeam = me.team;
                const teammates = data.allPlayers.filter((p) => p.team === myTeam);
                const ranked = teammates
                  .map((p) => {
                    const k = p.scores?.kills ?? 0;
                    const d = p.scores?.deaths ?? 0;
                    const a = p.scores?.assists ?? 0;
                    const kda = d === 0 ? (k + a) : (k + a) / d;
                    return { player: p, k, d, a, kda, cs: p.scores?.creepScore ?? 0, ward: p.scores?.wardScore ?? 0 };
                  })
                  .sort((x, y) => x.kda - y.kda || y.d - x.d); // lowest KDA first; ties = more deaths
                const worst = ranked[0];
                try {
                  await this.onTick({
                    worst,
                    team: ranked,
                    gameTime: gd.gameTime,
                    isMe: worst.player.riotIdGameName === ap.riotIdGameName,
                  });
                  this.lastFiredGameTime = gd.gameTime;
                } catch (err) {
                  this.logger.error?.(`[worst-player] onTick fail: ${err.message}`);
                }
              }
            }
          }
        }
      } catch (err) {
        // game not running, ignore
      }
      await sleep(this.intervalMs);
    }
  }
}
