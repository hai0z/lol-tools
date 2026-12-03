import { setTimeout as sleep } from "node:timers/promises";
import { findLoLClientLockfile, readLoLLockfile, LeagueClient } from "./league-client.js";

// Poll LCU for ChampSelect phase. When entering champ select in an ARAM-like
// mode, call onChampSelect with relevant state. Dedup per session id so we
// only fire once per champ select.
export class ChampSelectWatcher {
  constructor({ logger = console, onChampSelect, onChampSelectEnd = null, onMyChampionChange = null, pollIntervalMs = 2000 }) {
    this.logger = logger;
    this.onChampSelect = onChampSelect;
    this.onChampSelectEnd = onChampSelectEnd;
    this.onMyChampionChange = onMyChampionChange;
    this.pollIntervalMs = pollIntervalMs;
    this.running = false;
    this.lcu = null;
    this.lastFiredSig = null;
    this.lastMyChampSig = null;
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
      let nextDelayMs = this.pollIntervalMs;
      try {
        const phase = await this.lcu.get("/lol-gameflow/v1/gameflow-phase");
        if (phase !== "ChampSelect") {
          // Outside champ select — reset dedup and notify exit if we were active.
          if (this.lastFiredSig !== null || this.lastMyChampSig !== null) {
            this.lastFiredSig = null;
            this.lastMyChampSig = null;
            if (this.onChampSelectEnd) {
              try { await this.onChampSelectEnd({ nextPhase: phase }); } catch {}
            }
          }
          // Adaptive calm cadence outside ChampSelect to minimize LCU load during gameplay
          if (phase === "InProgress" || phase === "GameStart" || phase === "Reconnect") {
            nextDelayMs = 6000;
          } else if (phase === "ReadyCheck" || phase === "Matchmaking" || phase === "Lobby") {
            nextDelayMs = 2500;
          } else {
            nextDelayMs = 4000;
          }
        } else {
          // Fetch session + lobby info (fallback to gameflow session for queueId)
          const [session, lobby, gameflow] = await Promise.all([
            this.lcu.get("/lol-champ-select/v1/session").catch(() => null),
            this.lcu.get("/lol-lobby/v2/lobby").catch(() => null),
            this.lcu.get("/lol-gameflow/v1/session").catch(() => null),
          ]);
          if (session) {
            const queueId =
              lobby?.gameConfig?.queueId ??
              gameflow?.gameData?.queue?.id ??
              null;
            const myCell = session.myTeam?.find((t) => t.cellId === session.localPlayerCellId);
            const myChampionId = myCell?.championId || 0;
            const myPickIntent = myCell?.championPickIntent || 0;
            const effectiveChampId = myChampionId > 0 ? myChampionId : myPickIntent;

            // Fire lightweight all-mode champion pick/hover/swap hook immediately (Ranked, Normal, ARAM, Arena, etc.)
            if (this.onMyChampionChange && effectiveChampId > 0) {
              const champSig = `${queueId}:${session.gameId || ""}:${effectiveChampId}:${myChampionId > 0 ? "locked" : "hover"}`;
              if (champSig !== this.lastMyChampSig) {
                this.lastMyChampSig = champSig;
                try {
                  await this.onMyChampionChange({
                    championId: effectiveChampId,
                    locked: myChampionId > 0,
                    queueId,
                    session,
                  });
                } catch (err) {
                  this.logger.error(`[champ-select] myChamp handler fail: ${err.message}`);
                }
              }
            }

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
        if (
          err.code === "ECONNREFUSED" ||
          err.code === "ECONNRESET" ||
          err.code === "EPIPE" ||
          /timeout/i.test(err.message)
        ) {
          this.logger.warn(`[champ-select] LoL client closed — reconnecting`);
          this.lcu = null;
          return;
        }
        nextDelayMs = 3000;
      }
      await sleep(nextDelayMs);
    }
  }

  async #loop() {
    while (this.running) {
      await this.#connect();
      await this.#pollLoop();
    }
  }
}

// Determine Blue (team 1 / 100 / cellId 0..4) vs Red (team 2 / 200 / cellId 5..9).
export function detectChampSelectSide(session) {
  const myCellId = session?.localPlayerCellId;
  const me = session?.myTeam?.find((t) => t.cellId === myCellId) || session?.myTeam?.[0];
  const teamVal = me?.team;
  if (teamVal === 1 || teamVal === 100) return "blue";
  if (teamVal === 2 || teamVal === 200) return "red";
  if (typeof myCellId === "number" && myCellId >= 0) {
    return myCellId < 5 ? "blue" : "red";
  }
  return null;
}

export function formatSide(side) {
  if (side === "blue") return { short: "🔵 Phe Xanh", full: "🔵 Phe Xanh (Dưới-Trái)" };
  if (side === "red") return { short: "🔴 Phe Đỏ", full: "🔴 Phe Đỏ (Trên-Phải)" };
  return { short: null, full: null };
}

// Extract champion bench (ARAM swap pool), side (blue/red), and your assigned champion from session.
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
  const side = detectChampSelectSide(session);
  const sideText = formatSide(side);
  return {
    myChampionId: me?.championId || 0,
    myCellId,
    side,
    sideShort: sideText.short,
    sideLabel: sideText.full,
    benchIds,
    teamPicks,
    isAram: Boolean(session.benchEnabled) || Array.isArray(session.benchChampions),
  };
}
