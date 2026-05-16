import https from "node:https";
import { setTimeout as sleep } from "node:timers/promises";

const LIVE_API = { host: "127.0.0.1", port: 2999 };

function get(path) {
  return new Promise((resolve) => {
    const req = https.request(
      { ...LIVE_API, path, rejectUnauthorized: false, timeout: 2000 },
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
  constructor({ logger = console, onGameStart, onGameEnd, pollIntervalMs = 5000 }) {
    this.logger = logger;
    this.onGameStart = onGameStart;
    this.onGameEnd = onGameEnd;
    this.pollIntervalMs = pollIntervalMs;
    this.running = false;
    this.lastDetectedSig = null;
    this.lastSeenGame = null; // { championName, gameMode } — remembered so onGameEnd has context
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
          // Only fire when very early in the game (< 60s) to behave like
          // "vào game" notification, not mid-game.
          if (gd.gameTime !== undefined && gd.gameTime < 60) {
            const all = await get("/liveclientdata/allgamedata");
            if (all.status === 200) {
              const data = JSON.parse(all.body);
              const ap = data.activePlayer;
              const me = data.allPlayers?.find(
                (p) => p.riotIdGameName === ap.riotIdGameName,
              );
              if (me) {
                // Dedupe: gameTime~0 + champion + mode + active player name
                const sig = `${data.gameData.gameMode}|${ap.riotIdGameName}|${me.championName}|${Math.floor(gd.gameTime / 30)}`;
                if (sig !== this.lastDetectedSig) {
                  this.lastDetectedSig = sig;
                  this.lastSeenGame = {
                    championName: me.championName,
                    gameMode: data.gameData.gameMode,
                  };
                  this.logger.log(
                    `[live-game] detected: ${me.championName} | ${data.gameData.gameMode} | t=${Math.floor(gd.gameTime)}s`,
                  );
                  try {
                    await this.onGameStart({
                      championName: me.championName,
                      gameMode: data.gameData.gameMode,
                      mapId: data.gameData.mapNumber,
                      gameTime: gd.gameTime,
                      allPlayers: data.allPlayers || [],
                      myTeam: me.team, // "ORDER" or "CHAOS"
                      myRiotId: ap.riotIdGameName,
                    });
                  } catch (err) {
                    this.logger.error(`[live-game] onGameStart fail: ${err.message}`);
                  }
                } else {
                  // sig matches but we're still mid-game — remember context for end detection
                  this.lastSeenGame = {
                    championName: me.championName,
                    gameMode: data.gameData.gameMode,
                  };
                }
              }
            }
          } else if (gd.gameTime !== undefined && gd.gameTime > 300) {
            // Late in game — reset dedupe so the next fresh game triggers again
            this.lastDetectedSig = null;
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
