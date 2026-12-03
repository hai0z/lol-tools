// Live Match 5v5 Scout Engine:
// Gathers all 10 players from:
//   1) Running LoL Client LCU (/lol-gameflow/v1/session) — works right from Loading Screen!
//   2) Live Client Data API (127.0.0.1:2999/liveclientdata/allgamedata) — live KDA/level/champion
//   3) Fallback / preview mode: your most recent finished match (so you can inspect 5v5 anytime)
// Then fetches each player's recent 10 matches via MatchHistoryClient in parallel,
// cross-checks RivalDb & Friends list, detects Hot Streaks, Tilt (loss streaks),
// Carry threats, Champion experience, and Premade/Duo groups on each team.

import https from "node:https";
import { extractParticipant } from "./matchhistory.js";
import { findLoLClientLockfile, readLoLLockfile, LeagueClient } from "./league-client.js";
import { queueLabel } from "./presence-detail.js";

function fetchLiveClientAllData() {
  return new Promise((resolve) => {
    const req = https.request(
      {
        host: "127.0.0.1",
        port: 2999,
        path: "/liveclientdata/allgamedata",
        agent: false,
        rejectUnauthorized: false,
        timeout: 2000,
        headers: { Connection: "close" },
      },
      (res) => {
        const chunks = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () => {
          if (res.statusCode === 200) {
            try {
              resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
            } catch {
              resolve(null);
            }
          } else {
            resolve(null);
          }
        });
      },
    );
    req.on("error", () => resolve(null));
    req.on("timeout", () => {
      req.destroy();
      resolve(null);
    });
    req.end();
  });
}

async function getLcuClient() {
  try {
    const lockPath = await findLoLClientLockfile();
    if (!lockPath) return null;
    const lock = await readLoLLockfile(lockPath);
    return new LeagueClient({ port: lock.port, password: lock.password });
  } catch {
    return null;
  }
}

// Compute recent-form statistics (WR, KDA, streak, recent 5 W/L, champion familiarity, recent match IDs)
export function analyzePlayerRecentGames(rawGames, puuid, currentChampId = null, currentChampName = null) {
  const rows = [];
  const teamCoPlayers = new Map(); // matchId -> Set<puuid on same team>

  for (const g of rawGames || []) {
    const p = extractParticipant(g, puuid);
    if (!p) continue;
    const j = g.json || {};
    const matchId = g.metadata?.match_id || String(j.gameId || "");
    const ts = Number(j.gameEndTimestamp || j.gameCreation || g.metadata?.timestamp || 0);
    rows.push({
      matchId,
      ts,
      win: !!p.win,
      k: Number(p.kills ?? 0),
      d: Number(p.deaths ?? 0),
      a: Number(p.assists ?? 0),
      damage: Number(p.totalDamageDealtToChampions ?? 0),
      championId: Number(p.championId || 0),
      championName: p.championName || "",
    });
    if (matchId && Array.isArray(j.participants)) {
      const sameTeam = new Set(
        j.participants
          .filter((o) => o.teamId === p.teamId && o.puuid && o.puuid !== puuid)
          .map((o) => o.puuid),
      );
      teamCoPlayers.set(matchId, sameTeam);
    }
  }

  rows.sort((a, b) => b.ts - a.ts);
  const games = rows.length;
  if (games === 0) {
    return {
      games: 0,
      wins: 0,
      losses: 0,
      winRate: null,
      avgK: 0,
      avgD: 0,
      avgA: 0,
      kdaRatio: null,
      avgDamage: 0,
      streak: { type: null, count: 0 },
      recentWL: [],
      champGames: 0,
      champWins: 0,
      teamCoPlayers,
    };
  }

  let wins = 0;
  let k = 0;
  let d = 0;
  let a = 0;
  let dmg = 0;
  let champGames = 0;
  let champWins = 0;
  const targetNameLower = String(currentChampName || "").toLowerCase();

  for (const r of rows) {
    if (r.win) wins++;
    k += r.k;
    d += r.d;
    a += r.a;
    dmg += r.damage;
    const sameChamp =
      (currentChampId && r.championId === Number(currentChampId)) ||
      (targetNameLower && r.championName.toLowerCase() === targetNameLower);
    if (sameChamp) {
      champGames++;
      if (r.win) champWins++;
    }
  }

  // Consecutive streak from most recent game
  const firstWin = rows[0].win;
  let streakCount = 0;
  for (const r of rows) {
    if (r.win === firstWin) streakCount++;
    else break;
  }

  return {
    games,
    wins,
    losses: games - wins,
    winRate: Math.round((wins / games) * 100),
    avgK: Number((k / games).toFixed(1)),
    avgD: Number((d / games).toFixed(1)),
    avgA: Number((a / games).toFixed(1)),
    kdaRatio: d === 0 ? 99 : Number(((k + a) / d).toFixed(2)),
    avgDamage: Math.round(dmg / games),
    streak: { type: firstWin ? "win" : "loss", count: streakCount },
    recentWL: rows.slice(0, 5).map((r) => (r.win ? "W" : "L")),
    champGames,
    champWins,
    teamCoPlayers,
  };
}

// Detect premade groups within a team using both LCU teamParticipantId (when provided)
// and co-occurrence in ≥ 2 recent matches from match history.
export function detectPremadeGroups(teamPlayers) {
  const n = teamPlayers.length;
  const parent = Array.from({ length: n }, (_, i) => i);
  const find = (x) => (parent[x] === x ? x : (parent[x] = find(parent[x])));
  const union = (a, b) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[ra] = rb;
  };

  const pairCounts = new Map(); // "i:j" -> sharedGames

  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const a = teamPlayers[i];
      const b = teamPlayers[j];
      let sharedGames = 0;

      if (a.puuid && b.puuid && a._coPlayers && a._coPlayers.size > 0) {
        for (const mates of a._coPlayers.values()) {
          if (mates.has(b.puuid)) sharedGames++;
        }
      }
      // Also check from b's perspective in case a's fetch failed
      if (sharedGames === 0 && a.puuid && b.puuid && b._coPlayers && b._coPlayers.size > 0) {
        for (const mates of b._coPlayers.values()) {
          if (mates.has(a.puuid)) sharedGames++;
        }
      }

      const sameLcuParty =
        a.lcuPartyId && b.lcuPartyId && a.lcuPartyId === b.lcuPartyId;

      if (sharedGames >= 2 || sameLcuParty) {
        union(i, j);
        pairCounts.set(`${i}:${j}`, sharedGames);
      }
    }
  }

  const groups = new Map(); // root -> indices[]
  for (let i = 0; i < n; i++) {
    const r = find(i);
    if (!groups.has(r)) groups.set(r, []);
    groups.get(r).push(i);
  }

  let groupNum = 0;
  const labels = ["A", "B", "C"];
  const resultGroups = [];

  for (const indices of groups.values()) {
    if (indices.length < 2) continue;
    const tag = labels[groupNum] || String(groupNum + 1);
    const groupColorIdx = groupNum;
    groupNum++;

    // Find max shared games inside group
    let maxShared = 0;
    for (let x = 0; x < indices.length; x++) {
      for (let y = x + 1; y < indices.length; y++) {
        const key = `${Math.min(indices[x], indices[y])}:${Math.max(indices[x], indices[y])}`;
        maxShared = Math.max(maxShared, pairCounts.get(key) || 0);
      }
    }

    const sizeLabel =
      indices.length === 2
        ? "DUO"
        : indices.length === 3
          ? "TRIO"
          : indices.length === 4
            ? "QUAD"
            : "5-STACK";

    for (const idx of indices) {
      teamPlayers[idx].premade = {
        group: tag,
        colorIdx: groupColorIdx,
        size: indices.length,
        sizeLabel,
        sharedGames: maxShared,
      };
    }

    resultGroups.push({
      group: tag,
      size: indices.length,
      sizeLabel,
      sharedGames: maxShared,
      members: indices.map((idx) => teamPlayers[idx].riotId),
    });
  }

  return resultGroups;
}

function buildPlayerBadges(player) {
  const badges = [];
  const f = player.form;

  if (player.isMe) {
    badges.push({ kind: "me", label: "BẠN" });
  }
  if (player.isFriend && !player.isMe) {
    badges.push({ kind: "friend", label: "BẠN BÈ" });
  }
  if (player.rival) {
    badges.push({
      kind: "rival",
      label: player.rival.tag ? `NGƯỜI CŨ · ${player.rival.tag}` : `NGƯỜI CŨ (${player.rival.total} trận)`,
      note: player.rival.note || null,
    });
  }
  if (f && f.games >= 3) {
    if (f.streak.type === "win" && f.streak.count >= 3) {
      badges.push({ kind: "hot", label: `🔥 CHÁY ${f.streak.count}W` });
    } else if (f.streak.type === "loss" && f.streak.count >= 3) {
      badges.push({ kind: "tilt", label: `🧊 TILT ${f.streak.count}L` });
    } else if (f.games >= 5 && f.winRate >= 70) {
      badges.push({ kind: "hot", label: `🔥 ${f.winRate}% WR` });
    }

    if (f.games >= 5 && f.kdaRatio >= 4.0 && f.winRate >= 60) {
      badges.push({ kind: "carry", label: "💀 CARRY" });
    }
    if (f.champGames >= 3 && f.champWins / f.champGames >= 0.6) {
      badges.push({ kind: "otp", label: `⭐ TỦ (${f.champWins}W/${f.champGames})` });
    }
  }
  return badges;
}

function summarizeTeam(players, premades) {
  const withWr = players.filter((p) => p.form?.winRate !== null && p.form?.winRate !== undefined);
  const avgWinRate =
    withWr.length > 0
      ? Math.round(withWr.reduce((acc, p) => acc + p.form.winRate, 0) / withWr.length)
      : null;
  const hotCount = players.filter((p) => p.badges.some((b) => b.kind === "hot" || b.kind === "carry")).length;
  const tiltCount = players.filter((p) => p.badges.some((b) => b.kind === "tilt")).length;
  const rivalCount = players.filter((p) => !!p.rival).length;
  const friendCount = players.filter((p) => p.isFriend && !p.isMe).length;
  return {
    avgWinRate,
    hotCount,
    tiltCount,
    rivalCount,
    friendCount,
    premadeCount: premades.length,
    premades,
  };
}

// Run with bounded concurrency so we scout all 10 players in ~1-2s without rate-limit spikes
async function mapConcurrent(items, limit, fn) {
  const results = new Array(items.length);
  let cursor = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const idx = cursor++;
      results[idx] = await fn(items[idx], idx);
    }
  });
  await Promise.all(workers);
  return results;
}

export class LiveMatchScout {
  constructor({
    matchClientProvider,
    championMap,
    rivalDb,
    nameCache,
    getSelfPuuid,
    getSelfAccount,
    logger = console,
  }) {
    this.matchClientProvider = matchClientProvider;
    this.championMap = championMap;
    this.rivalDb = rivalDb;
    this.nameCache = nameCache;
    this.getSelfPuuid = getSelfPuuid;
    this.getSelfAccount = getSelfAccount;
    this.logger = logger;
  }

  async #gatherPlayersFromLive() {
    const [lcu, liveData] = await Promise.all([
      getLcuClient(),
      fetchLiveClientAllData(),
    ]);

    let gameflow = null;
    if (lcu) {
      try {
        const phase = await lcu.get("/lol-gameflow/v1/gameflow-phase");
        if (phase === "GameStart" || phase === "InProgress" || phase === "Reconnect") {
          gameflow = await lcu.get("/lol-gameflow/v1/session").catch(() => null);
        }
      } catch {}
    }

    if (!gameflow && !liveData) return null;

    const livePlayers = liveData?.allPlayers || [];
    const liveByChamp = new Map();
    const liveByName = new Map();
    for (const lp of livePlayers) {
      if (lp.championName) liveByChamp.set(lp.championName.toLowerCase(), lp);
      const rid = lp.riotId || (lp.riotIdGameName && lp.riotIdTagLine ? `${lp.riotIdGameName}#${lp.riotIdTagLine}` : lp.riotIdGameName || lp.summonerName || "");
      if (rid) liveByName.set(rid.toLowerCase(), lp);
    }

    const queueId = gameflow?.gameData?.queue?.id || null;
    const gameMode =
      liveData?.gameData?.gameMode ||
      gameflow?.gameData?.queue?.gameMode ||
      "CLASSIC";
    const modeLabel =
      queueLabel(queueId) ||
      (gameMode === "KIWI" ? "ARAM Hỗn Loạn" : gameMode === "ARAM" ? "ARAM" : gameMode);
    const gameId = gameflow?.gameData?.gameId || null;

    const rawTeam = [];
    const pushLcuTeam = async (list, side) => {
      for (const m of list || []) {
        const puuid = m.puuid || null;
        const champId = Number(m.championId || 0);
        const champName = champId ? this.championMap.name(champId) : "";
        let riotId =
          m.riotId ||
          (m.gameName && m.tagLine ? `${m.gameName}#${m.tagLine}` : "") ||
          m.summonerName ||
          "";

        // Match with Live Client Data if available
        let lp = riotId ? liveByName.get(riotId.toLowerCase()) : null;
        if (!lp && champName) {
          lp = livePlayers.find(
            (p) =>
              (p.team === (side === "blue" ? "ORDER" : "CHAOS")) &&
              (p.championName?.toLowerCase() === champName.toLowerCase() ||
                this.championMap.idByInternalName(p.championName) === champId),
          );
        }
        if (!riotId && lp) {
          riotId =
            lp.riotId ||
            (lp.riotIdGameName && lp.riotIdTagLine
              ? `${lp.riotIdGameName}#${lp.riotIdTagLine}`
              : lp.riotIdGameName || lp.summonerName || "");
        }

        // Try LCU summoner lookup if riotId still blank and we have puuid
        if (!riotId && puuid && lcu) {
          try {
            const sum = await lcu.get(`/lol-summoner/v2/summoners/puuid/${puuid}`);
            if (sum?.gameName) {
              riotId = sum.tagLine ? `${sum.gameName}#${sum.tagLine}` : sum.gameName;
            } else if (sum?.displayName) {
              riotId = sum.displayName;
            }
          } catch {}
        }

        rawTeam.push({
          side,
          puuid,
          riotId: riotId || "Người chơi ẩn",
          championId: champId || (lp ? this.championMap.idByInternalName(lp.championName) : 0),
          championName: champName || lp?.championName || "?",
          championIcon: this.championMap.iconUrl(champId || lp?.championName || ""),
          lcuPartyId: m.teamParticipantId || null,
          liveStats: lp?.scores
            ? {
                k: lp.scores.kills ?? 0,
                d: lp.scores.deaths ?? 0,
                a: lp.scores.assists ?? 0,
                cs: lp.scores.creepScore ?? 0,
                level: lp.level ?? 1,
              }
            : null,
        });
      }
    };

    if (gameflow?.gameData?.teamOne?.length || gameflow?.gameData?.teamTwo?.length) {
      await pushLcuTeam(gameflow.gameData.teamOne, "blue");
      await pushLcuTeam(gameflow.gameData.teamTwo, "red");
    } else if (livePlayers.length > 0) {
      for (const lp of livePlayers) {
        const side = lp.team === "CHAOS" ? "red" : "blue";
        const champId = this.championMap.idByInternalName(lp.championName) || 0;
        const riotId =
          lp.riotId ||
          (lp.riotIdGameName && lp.riotIdTagLine
            ? `${lp.riotIdGameName}#${lp.riotIdTagLine}`
            : lp.riotIdGameName || lp.summonerName || "?");
        rawTeam.push({
          side,
          puuid: null,
          riotId,
          championId: champId,
          championName: champId ? this.championMap.name(champId) : lp.championName || "?",
          championIcon: this.championMap.iconUrl(champId || lp.championName || ""),
          lcuPartyId: null,
          liveStats: lp.scores
            ? {
                k: lp.scores.kills ?? 0,
                d: lp.scores.deaths ?? 0,
                a: lp.scores.assists ?? 0,
                cs: lp.scores.creepScore ?? 0,
                level: lp.level ?? 1,
              }
            : null,
        });
      }
    }

    if (rawTeam.length === 0) return null;

    return {
      source: "live",
      matchId: gameId ? `LIVE_${gameId}` : `LIVE_${Date.now()}`,
      modeLabel,
      queueId,
      gameTime: liveData?.gameData?.gameTime ?? null,
      players: rawTeam,
    };
  }

  async #gatherPlayersFromLastMatch() {
    const matchClient = this.matchClientProvider();
    const selfPuuid = this.getSelfPuuid();
    if (!matchClient || !selfPuuid) {
      throw new Error("Chưa đăng nhập Riot hoặc chưa sẵn sàng dữ liệu trận đấu.");
    }
    const games = await matchClient.getSummaryByPuuid(selfPuuid, 1);
    const latest = games?.[0];
    if (!latest?.json?.participants?.length) {
      throw new Error("Không tìm thấy trận gần nhất nào trong lịch sử của bạn.");
    }
    const j = latest.json;
    const modeLabel = queueLabel(j.queueId) || j.gameMode || "LoL";
    const players = j.participants.map((p) => {
      const side = Number(p.teamId) === 200 ? "red" : "blue";
      const riotId = p.riotIdGameName
        ? p.riotIdTagline
          ? `${p.riotIdGameName}#${p.riotIdTagline}`
          : p.riotIdGameName
        : p.summonerName || "?";
      const champId = Number(p.championId || 0);
      return {
        side,
        puuid: p.puuid || null,
        riotId,
        championId: champId,
        championName: champId ? this.championMap.name(champId) : p.championName || "?",
        championIcon: this.championMap.iconUrl(champId || p.championName || ""),
        lcuPartyId: null,
        liveStats: {
          k: p.kills ?? 0,
          d: p.deaths ?? 0,
          a: p.assists ?? 0,
          cs: (p.totalMinionsKilled ?? 0) + (p.neutralMinionsKilled ?? 0),
          level: p.champLevel ?? 1,
        },
      };
    });

    return {
      source: "recent",
      matchId: latest.metadata?.match_id || String(j.gameId || ""),
      modeLabel,
      queueId: j.queueId || null,
      gameTime: j.gameDuration || null,
      playedAt: Number(j.gameEndTimestamp || j.gameCreation || latest.metadata?.timestamp || 0),
      players,
    };
  }

  async scout({ preferRecent = false } = {}) {
    let base = null;
    if (!preferRecent) {
      base = await this.#gatherPlayersFromLive();
    }
    if (!base && preferRecent) {
      base = await this.#gatherPlayersFromLastMatch();
    }
    if (!base) {
      return {
        active: false,
        source: "idle",
        scannedAt: Date.now(),
        message: "Hiện chưa vào trận. Vào màn hình tải trận (Loading) để app tự quét 5v5, hoặc bấm 'Soi trận vừa đánh' để xem thử.",
      };
    }

    const matchClient = this.matchClientProvider();
    const selfPuuid = this.getSelfPuuid();
    const selfAccountLower = String(this.getSelfAccount() || "").trim().toLowerCase();

    // Build quick lookup set of friend PUUIDs and Riot IDs
    const friendPuuids = new Set();
    const friendIdsLower = new Set();
    if (this.nameCache?.map) {
      for (const [puuid, info] of this.nameCache.map) {
        friendPuuids.add(puuid);
        if (info?.gameName && info?.tagLine) {
          friendIdsLower.add(`${info.gameName}#${info.tagLine}`.toLowerCase());
        }
      }
    }

    // Fetch recent 10 matches per player in parallel (concurrency 5)
    const enriched = await mapConcurrent(base.players, 5, async (p) => {
      let rawGames = [];
      let resolvedRiotId = p.riotId;

      if (matchClient && p.puuid) {
        try {
          rawGames = await matchClient.getSummaryByPuuid(p.puuid, 10);
          // Backfill exact Riot ID from match history if LCU had blank name
          if ((!resolvedRiotId || resolvedRiotId === "Người chơi ẩn") && rawGames.length > 0) {
            const mp = extractParticipant(rawGames[0], p.puuid);
            if (mp?.riotIdGameName) {
              resolvedRiotId = mp.riotIdTagline
                ? `${mp.riotIdGameName}#${mp.riotIdTagline}`
                : mp.riotIdGameName;
            }
          }
        } catch (err) {
          this.logger.warn(`[scout] summary fetch fail (${p.riotId}): ${err.message}`);
        }
      }

      // When scouting a finished recent match, exclude that exact match from "recent form"
      // so stats reflect form going INTO that match (unless it's their only match).
      const formGames =
        base.source === "recent" && rawGames.length > 1
          ? rawGames.filter((g) => g.metadata?.match_id !== base.matchId)
          : rawGames;

      const form = analyzePlayerRecentGames(
        formGames,
        p.puuid,
        p.championId,
        p.championName,
      );

      const isMe =
        (selfPuuid && p.puuid === selfPuuid) ||
        (selfAccountLower && resolvedRiotId.toLowerCase() === selfAccountLower);

      const isFriend =
        !isMe &&
        ((p.puuid && friendPuuids.has(p.puuid)) ||
          friendIdsLower.has(resolvedRiotId.toLowerCase()));

      let rival = null;
      if (!isMe && this.rivalDb) {
        const st = this.rivalDb.stats(resolvedRiotId);
        if (st && st.total > 0) {
          rival = {
            total: st.total,
            asAlly: st.asAlly,
            asEnemy: st.asEnemy,
            tag: st.tag || null,
            note: st.note || "",
            lastSeen: st.lastSeen || null,
          };
        }
      }

      const entry = {
        side: p.side,
        puuid: p.puuid,
        riotId: resolvedRiotId,
        championId: p.championId,
        championName: p.championName,
        championIcon: p.championIcon,
        lcuPartyId: p.lcuPartyId,
        liveStats: p.liveStats,
        isMe,
        isFriend,
        rival,
        premade: null,
        form: {
          games: form.games,
          wins: form.wins,
          losses: form.losses,
          winRate: form.winRate,
          avgK: form.avgK,
          avgD: form.avgD,
          avgA: form.avgA,
          kdaRatio: form.kdaRatio,
          avgDamage: form.avgDamage,
          streak: form.streak,
          recentWL: form.recentWL,
          champGames: form.champGames,
          champWins: form.champWins,
        },
        _coPlayers: form.teamCoPlayers,
        badges: [],
      };
      entry.badges = buildPlayerBadges(entry);
      return entry;
    });

    const blue = enriched.filter((p) => p.side === "blue");
    const red = enriched.filter((p) => p.side === "red");

    const bluePremades = detectPremadeGroups(blue);
    const redPremades = detectPremadeGroups(red);

    // Strip internal _coPlayers Map before IPC serialization
    for (const p of enriched) delete p._coPlayers;

    const mySide =
      blue.some((p) => p.isMe) ? "blue" : red.some((p) => p.isMe) ? "red" : null;

    const blueSummary = summarizeTeam(blue, bluePremades);
    const redSummary = summarizeTeam(red, redPremades);

    // Generate concise tactical callouts for the enemy team
    const enemyPlayers = mySide === "red" ? blue : red;
    const enemySummary = mySide === "red" ? blueSummary : redSummary;
    const callouts = [];

    const enemyTilts = enemyPlayers.filter((p) => p.form?.streak?.type === "loss" && p.form.streak.count >= 3);
    if (enemyTilts.length > 0) {
      callouts.push({
        tone: "ok",
        text: `Địch đang Tilt: ${enemyTilts.map((p) => `${p.championName} (${p.form.streak.count}L)`).join(", ")} — nên khai thác!`,
      });
    }
    const enemyThreats = enemyPlayers.filter((p) =>
      p.badges.some((b) => b.kind === "hot" || b.kind === "carry"),
    );
    if (enemyThreats.length > 0) {
      callouts.push({
        tone: "err",
        text: `Mối nguy bên địch: ${enemyThreats.map((p) => `${p.championName} (${p.form.winRate}% WR)`).join(", ")}`,
      });
    }
    if (enemySummary.premades.length > 0) {
      callouts.push({
        tone: "warn",
        text: `Địch đi chung: ${enemySummary.premades.map((g) => `${g.sizeLabel} ${g.group}${g.sharedGames ? ` (${g.sharedGames} trận chung)` : ""}`).join(" · ")}`,
      });
    }
    const allRivals = enriched.filter((p) => !!p.rival);
    if (allRivals.length > 0) {
      callouts.push({
        tone: "info",
        text: `Gặp ${allRivals.length} người cũ: ${allRivals.map((p) => `${p.riotId}${p.rival.tag ? ` [${p.rival.tag}]` : ""}`).join(", ")}`,
      });
    }

    return {
      active: true,
      source: base.source,
      matchId: base.matchId,
      modeLabel: base.modeLabel,
      queueId: base.queueId,
      gameTime: base.gameTime,
      playedAt: base.playedAt || null,
      scannedAt: Date.now(),
      mySide,
      blue,
      red,
      blueSummary,
      redSummary,
      callouts,
    };
  }
}
