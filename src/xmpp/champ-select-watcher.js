import { setTimeout as sleep } from "node:timers/promises";
import { findLoLClientLockfile, readLoLLockfile, LeagueClient } from "./league-client.js";

// Poll LCU for ChampSelect phase. When entering champ select in an ARAM-like
// mode, call onChampSelect with relevant state. Dedup per session id so we
// only fire once per champ select.
export class ChampSelectWatcher {
  constructor({ logger = console, onChampSelect, pollIntervalMs = 3000 }) {
    this.logger = logger;
    this.onChampSelect = onChampSelect;
    this.pollIntervalMs = pollIntervalMs;
    this.running = false;
    this.lcu = null;
    this.lastFiredSig = null;
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.logger.log("[champ-select] watcher started");
    this.#loop().catch((err) => this.logger.error(`[champ-select] fatal: ${err.message}`));
  }

  stop() { this.running = false; }

  async #connect() {
    while (this.running) {
      const path = await findLoLClientLockfile();
      if (path) {
        try {
          const lock = await readLoLLockfile(path);
          const lcu = new LeagueClient({ port: lock.port, password: lock.password, logger: this.logger });
          await lcu.get("/lol-summoner/v1/current-summoner");
          this.lcu = lcu;
          this.logger.log(`[champ-select] connected to LoL client (port ${lock.port})`);
          return;
        } catch {}
      }
      await sleep(5000);
    }
  }

  async #pollLoop() {
    while (this.running && this.lcu) {
      try {
        const phase = await this.lcu.get("/lol-gameflow/v1/gameflow-phase");
        if (phase !== "ChampSelect") {
          // Outside champ select — reset dedup so next ChampSelect fires
          this.lastFiredSig = null;
        } else {
          // Fetch session + lobby info
          const [session, lobby] = await Promise.all([
            this.lcu.get("/lol-champ-select/v1/session").catch(() => null),
            this.lcu.get("/lol-lobby/v2/lobby").catch(() => null),
          ]);
          if (session && lobby) {
            const queueId = lobby.gameConfig?.queueId;
            const myCell = session.myTeam?.find((t) => t.cellId === session.localPlayerCellId);
            const myChampionId = myCell?.championId || 0;
            const myChampionPicked = myChampionId > 0;
            const benchPopulated = (session.benchChampions?.length || 0) > 0;
            const teammatesLocking = (session.myTeam || []).some(
              (t) => t.cellId !== session.localPlayerCellId && t.championId > 0,
            );
            const isReady = myChampionPicked && (benchPopulated || teammatesLocking);
            // Dedup signature: queue + gameId + MY champion. When I swap, the
            // champion id changes → sig changes → handler fires again.
            // Teammate picks / bench refresh don't move the sig, so we don't spam.
            const sig = `${queueId}:${session.gameId || ""}:${session.localPlayerCellId || ""}:${myChampionId}`;
            if (!isReady) {
              // Still waiting for state to settle — don't fire yet.
            } else if (sig !== this.lastFiredSig) {
              const isSwap = this.lastFiredSig !== null;
              this.lastFiredSig = sig;
              try {
                await this.onChampSelect({ session, lobby, queueId, isSwap });
              } catch (err) {
                this.logger.error(`[champ-select] handler fail: ${err.message}`);
              }
            }
          }
        }
      } catch (err) {
        if (err.code === "ECONNREFUSED" || /timeout/.test(err.message)) {
          this.logger.warn(`[champ-select] LoL client closed — reconnecting`);
          this.lcu = null;
          return;
        }
      }
      await sleep(this.pollIntervalMs);
    }
  }

  async #loop() {
    while (this.running) {
      await this.#connect();
      await this.#pollLoop();
    }
  }
}

// Extract champion bench (ARAM swap pool) + your assigned champion from session.
// `myCellId` is `session.localPlayerCellId`. The bench is `session.benchChampions`.
export function extractAramChampSelect(session) {
  const myCellId = session.localPlayerCellId;
  // myTeam is array of 5; find me
  const me = session.myTeam?.find((t) => t.cellId === myCellId);
  const benchIds = (session.benchChampions || [])
    .map((b) => b.championId)
    .filter((id) => id && id > 0);
  // Teammate champions (champion they're CURRENTLY assigned to — random in ARAM)
  const teamPicks = (session.myTeam || []).map((t) => ({
    cellId: t.cellId,
    championId: t.championId,
    isMe: t.cellId === myCellId,
    summonerId: t.summonerId,
  }));
  return {
    myChampionId: me?.championId || 0,
    myCellId,
    benchIds,
    teamPicks,
    isAram: Array.isArray(session.benchChampions), // bench only exists in ARAM modes
  };
}
