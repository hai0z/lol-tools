import { setTimeout as sleep } from "node:timers/promises";
import { findLoLClientLockfile, readLoLLockfile, LeagueClient } from "./league-client.js";

// Polls LoL client for matchmaking ready-check pop, then auto-accepts.
//
// Strategy:
// 1. Continuously look for the LoL client lockfile (only present when LoL UI runs).
// 2. While LoL UI is running, GET /lol-matchmaking/v1/ready-check every 1s.
// 3. If state is "InProgress" and playerResponse is "None" -> POST accept.
// 4. If LoL client closes, fall back to lockfile search again.
//
// All work is fire-and-forget — never throws into the main XMPP loop.
export class AutoAcceptManager {
  constructor({ logger = console, onAcceptSuccess = null }) {
    this.logger = logger;
    this.onAcceptSuccess = onAcceptSuccess;
    this.running = false;
    this.lcu = null;
    this.lockfilePath = null;
    this.lastReadyCheckId = null; // to avoid spamming logs
  }

  async start() {
    if (this.running) return;
    this.running = true;
    this.logger.log(`[auto-accept] started — polling for LoL client...`);
    this.#mainLoop().catch((err) => {
      this.logger.error(`[auto-accept] fatal: ${err.message}`);
    });
  }

  stop() {
    this.running = false;
  }

  async #connectLol() {
    while (this.running) {
      const path = await findLoLClientLockfile();
      if (path) {
        try {
          const lock = await readLoLLockfile(path);
          const client = new LeagueClient({ port: lock.port, password: lock.password, logger: this.logger });
          // Sanity check: ping the LCU
          await client.get("/lol-summoner/v1/current-summoner");
          this.lcu = client;
          this.lockfilePath = path;
          this.logger.log(`[auto-accept] connected to LoL client (port ${lock.port})`);
          return;
        } catch (err) {
          // Lockfile exists but LCU not ready yet (still booting)
        }
      }
      await sleep(5000);
    }
  }

  async #pollReadyCheck() {
    while (this.running && this.lcu) {
      let nextDelayMs = 2000;
      try {
        const phase = await this.lcu.get("/lol-gameflow/v1/gameflow-phase");
        if (phase === "ReadyCheck" || phase === "Matchmaking") {
          nextDelayMs = phase === "ReadyCheck" ? 600 : 1200;
          try {
            const rc = await this.lcu.get("/lol-matchmaking/v1/ready-check");
            // rc.state: "Invalid" / "InProgress" / "EndOfGame" ...
            // rc.playerResponse: "None" / "Accepted" / "Declined"
            if (rc && rc.state === "InProgress" && rc.playerResponse === "None") {
              this.logger.log(`[auto-accept] ready-check pop detected — accepting`);
              try {
                await this.lcu.post("/lol-matchmaking/v1/ready-check/accept");
                this.logger.log(`[auto-accept] ✓ accepted`);
                if (this.onAcceptSuccess) {
                  try { await this.onAcceptSuccess(); } catch {}
                }
                nextDelayMs = 2000;
              } catch (acceptErr) {
                this.logger.warn(`[auto-accept] accept POST failed: ${acceptErr.message}`);
              }
            }
          } catch (rcErr) {
            if (rcErr.status !== 404) {
              throw rcErr;
            }
          }
        } else if (phase === "Lobby") {
          nextDelayMs = 2500;
        } else if (
          phase === "ChampSelect" ||
          phase === "GameStart" ||
          phase === "InProgress" ||
          phase === "Reconnect" ||
          phase === "WaitingForStats" ||
          phase === "PreEndOfGame"
        ) {
          // Quiet during champ select & gameplay — zero ready-check 404 spam on LCU
          nextDelayMs = 8000;
        } else {
          nextDelayMs = 4000;
        }
      } catch (err) {
        if (err.status === 404) {
          nextDelayMs = 3000;
        } else if (
          err.code === "ECONNREFUSED" ||
          err.code === "ECONNRESET" ||
          err.code === "EPIPE" ||
          /timeout/i.test(err.message)
        ) {
          this.logger.warn(`[auto-accept] LoL client closed — reconnecting`);
          this.lcu = null;
          return;
        } else {
          this.logger.warn(`[auto-accept] poll error: ${err.message}`);
          nextDelayMs = 3000;
        }
      }
      await sleep(nextDelayMs);
    }
  }

  async #mainLoop() {
    while (this.running) {
      await this.#connectLol();
      await this.#pollReadyCheck();
    }
  }
}
