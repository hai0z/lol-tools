import { queueLabel } from "./presence.js";
import { fetchMatchHistoryByPuuid } from "./matchhistory.js";

export const RIOT_PLATFORMS = [
  { id: "vn2", label: "VN2" },
  { id: "sg2", label: "SG2" },
  { id: "tw2", label: "TW2" },
  { id: "jp1", label: "JP1" },
  { id: "kr", label: "KR" },
  { id: "na1", label: "NA1" },
  { id: "euw1", label: "EUW1" },
];

export function formatLiveClock(seconds) {
  const s = Number(seconds);
  if (!Number.isFinite(s) || s < 0) return "Đang tải…";
  const mins = Math.floor(s / 60);
  const secs = Math.floor(s % 60);
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

// Compute a player's recent 10-match form & familiarity with their current live champion
export function analyzeRecentForm(matches, currentChampId = null, currentChampName = null) {
  const arr = Array.isArray(matches) ? matches.filter((m) => !m.isRemake) : [];
  const games = arr.length;
  if (games === 0) {
    return {
      games: 0,
      wins: 0,
      losses: 0,
      winRate: null,
      kdaRatio: null,
      avgK: 0,
      avgD: 0,
      avgA: 0,
      avgDamage: 0,
      streak: null,
      champGames: 0,
      champWins: 0,
      champWinRate: null,
      recentWL: [],
      threatTag: null,
    };
  }

  let wins = 0;
  let sumK = 0;
  let sumD = 0;
  let sumA = 0;
  let sumDmg = 0;
  let champGames = 0;
  let champWins = 0;
  const targetNameLower = String(currentChampName || "").trim().toLowerCase();

  for (const m of arr) {
    if (m.win) wins++;
    sumK += Number(m.kills || 0);
    sumD += Number(m.deaths || 0);
    sumA += Number(m.assists || 0);
    sumDmg += Number(m.damage || 0);

    const sameChamp =
      (currentChampId && Number(m.championId) === Number(currentChampId)) ||
      (targetNameLower && String(m.champion || "").toLowerCase() === targetNameLower);
    if (sameChamp) {
      champGames++;
      if (m.win) champWins++;
    }
  }

  const firstWin = Boolean(arr[0].win);
  let streakCount = 0;
  for (const m of arr) {
    if (Boolean(m.win) === firstWin) streakCount++;
    else break;
  }
  const streak = streakCount >= 2 ? { type: firstWin ? "win" : "loss", count: streakCount } : null;

  const winRate = Math.round((wins / games) * 100);
  const kdaRatio = sumD === 0 ? sumK + sumA : Number(((sumK + sumA) / sumD).toFixed(2));

  let threatTag = null;
  if (streak && streak.type === "win" && streak.count >= 3) {
    threatTag = { kind: "hot", label: `🔥 ${streak.count}W` };
  } else if (streak && streak.type === "loss" && streak.count >= 3) {
    threatTag = { kind: "tilt", label: `💀 ${streak.count}L` };
  } else if (games >= 5 && winRate >= 65 && kdaRatio >= 3.0) {
    threatTag = { kind: "carry", label: "⚡ CARRY" };
  } else if (champGames >= 3 && champWins / champGames >= 0.6) {
    threatTag = { kind: "main", label: "★ TỦ" };
  }

  return {
    games,
    wins,
    losses: games - wins,
    winRate,
    kdaRatio,
    avgK: Number((sumK / games).toFixed(1)),
    avgD: Number((sumD / games).toFixed(1)),
    avgA: Number((sumA / games).toFixed(1)),
    avgDamage: Math.round(sumDmg / games),
    streak,
    champGames,
    champWins,
    champWinRate: champGames > 0 ? Math.round((champWins / champGames) * 100) : null,
    recentWL: arr.slice(0, 5).map((m) => (m.win ? "W" : "L")),
    threatTag,
  };
}

export function normalizeSpectatorGame(raw, targetPuuid, champMap) {
  if (!raw || !Array.isArray(raw.participants)) return null;

  const qLabel = queueLabel(raw.gameQueueConfigId) || raw.gameMode || "LoL";
  const rawStart = Number(raw.gameStartTime || 0);
  const rawLen = Number(raw.gameLength || 0);
  const startedAt =
    rawStart > 0 ? rawStart : rawLen > 0 ? Date.now() - rawLen * 1000 : null;

  const participants = raw.participants.map((p) => {
    const riotId = String(p.riotId || p.summonerName || "Ẩn danh");
    const [gName, tLine] = riotId.includes("#") ? riotId.split("#") : [riotId, ""];
    const champId = Number(p.championId || 0);
    return {
      puuid: p.puuid || "",
      teamId: Number(p.teamId || 100),
      isTarget: Boolean(targetPuuid && p.puuid === targetPuuid),
      riotId,
      gameName: gName || riotId,
      tagLine: tLine || "",
      championId: champId,
      champion: champMap?.name?.(champId) || `#${champId}`,
      championIcon: champMap?.iconUrl?.(champId) || null,
      championSplash: champMap?.splashUrl?.(champId) || null,
      spell1Icon: champMap?.spellIconUrl?.(p.spell1Id) || null,
      spell2Icon: champMap?.spellIconUrl?.(p.spell2Id) || null,
      avatarUrl: champMap?.profileIconUrl?.(p.profileIconId) || null,
      form: null,
    };
  });

  const targetPlayer = participants.find((p) => p.isTarget) || null;
  const targetTeamId = targetPlayer?.teamId || 100;

  const bansBlue = [];
  const bansRed = [];
  for (const b of Array.isArray(raw.bannedChampions) ? raw.bannedChampions : []) {
    const cid = Number(b?.championId || 0);
    if (cid <= 0) continue;
    const entry = {
      championId: cid,
      champion: champMap?.name?.(cid) || `#${cid}`,
      icon: champMap?.iconUrl?.(cid) || null,
    };
    if (Number(b.teamId) === 200) bansRed.push(entry);
    else bansBlue.push(entry);
  }

  return {
    gameId: raw.gameId || null,
    queueId: raw.gameQueueConfigId || null,
    queueLabel: qLabel,
    gameMode: raw.gameMode || null,
    startedAt,
    gameLength: rawLen,
    targetTeamId,
    targetPlayer,
    bans: { blue: bansBlue, red: bansRed },
    blueTeam: participants.filter((p) => p.teamId === 100),
    redTeam: participants.filter((p) => p.teamId === 200),
    participants,
  };
}

// Fetch live 5v5 game from Riot official Spectator v5 API (requires optional RGAPI key)
export async function fetchSpectatorActiveGame({
  puuid,
  apiKey,
  platform = "vn2",
  champMap,
}) {
  const cleanKey = String(apiKey || "").trim();
  if (!cleanKey) {
    return { ok: false, reason: "no_key", game: null };
  }
  const plat = String(platform || "vn2").toLowerCase();
  const url = `https://${plat}.api.riotgames.com/lol/spectator/v5/active-games/by-summoner/${encodeURIComponent(puuid)}`;
  const res = await fetch(url, {
    method: "GET",
    headers: {
      "X-Riot-Token": cleanKey,
      Accept: "application/json",
    },
  });

  if (res.status === 404) {
    return {
      ok: false,
      reason: "not_in_game",
      message: "Trận đấu đang ở Chọn Tướng / Tải Trận hoặc vừa kết thúc.",
      game: null,
    };
  }
  if (res.status === 401 || res.status === 403) {
    return {
      ok: false,
      reason: "invalid_key",
      message: "Riot API Key không hợp lệ hoặc đã hết hạn 24 giờ.",
      game: null,
    };
  }
  if (!res.ok) {
    return {
      ok: false,
      reason: "error",
      message: `Lỗi Riot Spectator (${res.status})`,
      game: null,
    };
  }

  const raw = await res.json();
  const game = normalizeSpectatorGame(raw, puuid, champMap);
  return { ok: Boolean(game), reason: game ? "ok" : "error", game };
}

// Parallel-scout all 10 live players' recent 10 matches via zero-key Riot SGP!
export async function scoutLivePlayers({
  players,
  accessToken,
  entitlementsToken,
  pasToken,
  champMap,
  concurrency = 4,
}) {
  if (!Array.isArray(players) || players.length === 0 || !accessToken || !entitlementsToken) {
    return new Map();
  }
  const results = new Map();
  let idx = 0;

  const worker = async () => {
    while (idx < players.length) {
      const p = players[idx++];
      if (!p?.puuid) continue;
      try {
        const res = await fetchMatchHistoryByPuuid({
          accessToken,
          entitlementsToken,
          pasToken,
          puuid: p.puuid,
          count: 10,
          champMap,
        });
        results.set(p.puuid, analyzeRecentForm(res.matches, p.championId, p.champion));
      } catch {
        results.set(p.puuid, null);
      }
    }
  };

  const workers = Array.from({ length: Math.min(concurrency, players.length) }, () => worker());
  await Promise.all(workers);
  return results;
}
