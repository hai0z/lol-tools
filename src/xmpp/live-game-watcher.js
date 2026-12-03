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
        res.on("end", () =>
          resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString("utf8") }),
        );
      },
    );
    req.on("error", () => resolve({ status: "ERR", body: "" }));
    req.on("timeout", () => {
      req.destroy();
      resolve({ status: "TIMEOUT", body: "" });
    });
    req.end();
  });
}

// Polls the Live Client Data API at 127.0.0.1:2999 to detect when *you*
// enter a fresh game. Calls `onGameStart({ championName, championId, gameMode, queueId })`
// exactly once per game (deduped by gameMode+startTime).
export class LiveGameWatcher {
  constructor({ logger = console, onActiveGame, onGameStart, onGameEnd, pollIntervalMs = 5000 }) {
    this.logger = logger;
    this.onActiveGame = onActiveGame;
    this.onGameStart = onGameStart;
    this.onGameEnd = onGameEnd;
    this.pollIntervalMs = pollIntervalMs;
    this.running = false;
    this.lastDetectedSig = null;
    this.lastSeenGame = null; // { championName, rawChampionName, gameMode } — remembered so onGameEnd has context
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.logger.log("[live-game] watcher started");
    this.#loop().catch((err) => this.logger.error(`[live-game] fatal: ${err.message}`));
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
          const all = await get("/liveclientdata/allgamedata");
          if (all.status === 200) {
            const data = JSON.parse(all.body);
            const ap = data.activePlayer || {};
            const apName = (ap.riotIdGameName || (ap.riotId ? ap.riotId.split("#")[0] : "") || ap.summonerName || "").toLowerCase();
            const me = data.allPlayers?.find((p) => {
              const pn = (p.riotIdGameName || (p.riotId ? p.riotId.split("#")[0] : "") || p.summonerName || "").toLowerCase();
              return apName && pn === apName;
            });
            if (me) {
              const prevSeen = this.lastSeenGame;
              const rawChamp = me.rawChampionName || null;
              const gameMode = data.gameData?.gameMode || "CLASSIC";
              // Always remember active game so onGameEnd ALWAYS fires (even if app opened mid-game)
              this.lastSeenGame = {
                championName: me.championName,
                rawChampionName: rawChamp,
                gameMode,
              };

              // Fire onActiveGame immediately whenever entering a live game or attaching mid-game
              if (
                this.onActiveGame &&
                (!prevSeen ||
                  prevSeen.championName !== me.championName ||
                  prevSeen.rawChampionName !== rawChamp ||
                  prevSeen.gameMode !== gameMode)
              ) {
                try {
                  await this.onActiveGame({
                    championName: me.championName,
                    rawChampionName: rawChamp,
                    gameMode,
                    mapId: data.gameData?.mapNumber,
                    gameTime: gd.gameTime || 0,
                    myTeam: me.team,
                  });
                } catch (err) {
                  this.logger.error(`[live-game] onActiveGame fail: ${err.message}`);
                }
              }

              // Fire onGameStart once per game (works during early game < 180s)
              if (gd.gameTime !== undefined && gd.gameTime < 180) {
                const sig = `${gameMode}|${apName}|${me.championName}`;
                if (sig !== this.lastDetectedSig) {
                  this.lastDetectedSig = sig;
                  this.logger.log(
                    `[live-game] detected: ${me.championName} | ${gameMode} | t=${Math.floor(gd.gameTime)}s`,
                  );
                  try {
                    await this.onGameStart({
                      championName: me.championName,
                      rawChampionName: rawChamp,
                      gameMode,
                      mapId: data.gameData?.mapNumber,
                      gameTime: gd.gameTime,
                      allPlayers: data.allPlayers || [],
                      myTeam: me.team, // "ORDER" or "CHAOS"
                      myRiotId: ap.riotId || ap.riotIdGameName || me.riotId || me.riotIdGameName,
                    });
                  } catch (err) {
                    this.logger.error(`[live-game] onGameStart fail: ${err.message}`);
                  }
                }
              }
            }
          }
        } else {
          // No live game — reset dedupe so next game triggers.
          // If we just transitioned from playing → not playing, fire onGameEnd once.
          if (this.lastSeenGame && this.onGameEnd) {
            const ended = this.lastSeenGame;
            this.lastSeenGame = null;
            try {
              await this.onGameEnd(ended);
            } catch (err) {
              this.logger.error(`[live-game] onGameEnd fail: ${err.message}`);
            }
          }
          this.lastDetectedSig = null;
        }
      } catch (err) {
        // expected when game closes; just keep polling
      }
      await sleep(this.pollIntervalMs);
    }
  }
}
