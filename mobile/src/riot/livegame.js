import { queueLabel } from "./presence.js";

export const RIOT_PLATFORMS = [
  { id: "vn2", label: "VN2" },
  { id: "sg2", label: "SG2" },
  { id: "tw2", label: "TW2" },
  { id: "jp1", label: "JP1" },
  { id: "kr", label: "KR" },
  { id: "na1", label: "NA1" },
  { id: "euw1", label: "EUW1" },
];

const PLATFORM_TO_REGIONAL = {
  vn2: "asia",
  sg2: "asia",
  tw2: "asia",
  jp1: "asia",
  kr: "asia",
  na1: "americas",
  euw1: "europe",
};

const _encPuuidCache = new Map();

export function formatLiveClock(seconds) {
  const s = Number(seconds);
  if (!Number.isFinite(s) || s < 0) return "Đang tải…";
  const mins = Math.floor(s / 60);
  const secs = Math.floor(s % 60);
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function formatMasteryPoints(pts) {
  const n = Number(pts || 0);
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1000) return `${Math.round(n / 1000)}k`;
  return String(n);
}

// Compute a player's recent 10-match form & familiarity with their current live champion (via SGP)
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

// Riot Developer API requires an API-key-encrypted 78-char PUUID (NOT the raw 36-char XMPP UUID!).
// Resolve gameName#tagLine -> 78-char encrypted PUUID via ACCOUNT-V1 and cache it.
export async function resolveEncryptedPuuid({
  gameName,
  tagLine,
  apiKey,
  platform = "vn2",
}) {
  const cleanKey = String(apiKey || "").trim();
  const gName = String(gameName || "").trim();
  const tLine = String(tagLine || "").trim();
  if (!cleanKey || !gName || !tLine) return { ok: false, reason: "missing_id", puuid: null };

  const regional = PLATFORM_TO_REGIONAL[String(platform || "vn2").toLowerCase()] || "asia";
  const cacheKey = `${cleanKey.slice(-8)}:${regional}:${gName.toLowerCase()}#${tLine.toLowerCase()}`;
  if (_encPuuidCache.has(cacheKey)) {
    return { ok: true, reason: "ok", puuid: _encPuuidCache.get(cacheKey) };
  }

  const url = `https://${regional}.api.riotgames.com/riot/account/v1/accounts/by-riot-id/${encodeURIComponent(gName)}/${encodeURIComponent(tLine)}`;
  const res = await fetch(url, {
    method: "GET",
    headers: { "X-Riot-Token": cleanKey, Accept: "application/json" },
  });
  if (res.status === 401 || res.status === 403) {
    return {
      ok: false,
      reason: "invalid_key",
      message: "Riot API Key không hợp lệ hoặc đã hết hạn 24 giờ.",
      puuid: null,
    };
  }
  if (!res.ok) {
    return {
      ok: false,
      reason: "error",
      message: `Không tìm thấy Riot ID ${gName}#${tLine} (${res.status})`,
      puuid: null,
    };
  }
  const data = await res.json();
  if (!data?.puuid) {
    return { ok: false, reason: "error", message: "Không nhận được PUUID từ Riot Account API", puuid: null };
  }
  _encPuuidCache.set(cacheKey, data.puuid);
  return { ok: true, reason: "ok", puuid: data.puuid };
}

export function normalizeSpectatorGame(raw, targetPuuidOrRiotId, champMap) {
  if (!raw || !Array.isArray(raw.participants)) return null;

  const qLabel = queueLabel(raw.gameQueueConfigId) || raw.gameMode || "LoL";
  const rawStart = Number(raw.gameStartTime || 0);
  const rawLen = Number(raw.gameLength || 0);
  const startedAt =
    rawStart > 0 ? rawStart : rawLen > 0 ? Date.now() - rawLen * 1000 : null;
  const targetLower = String(targetPuuidOrRiotId || "").toLowerCase();

  const participants = raw.participants.map((p) => {
    const riotId = String(p.riotId || p.summonerName || "Ẩn danh");
    const [gName, tLine] = riotId.includes("#") ? riotId.split("#") : [riotId, ""];
    const champId = Number(p.championId || 0);
    const isTarget = Boolean(
      targetLower &&
        (String(p.puuid || "").toLowerCase() === targetLower ||
          riotId.toLowerCase() === targetLower),
    );
    return {
      puuid: p.puuid || "",
      teamId: Number(p.teamId || 100),
      isTarget,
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

// Fetch live 5v5 game from Riot official Spectator v5 API (resolves 78-char encrypted PUUID first!)
export async function fetchSpectatorActiveGame({
  gameName,
  tagLine,
  puuid,
  apiKey,
  platform = "vn2",
  champMap,
}) {
  const cleanKey = String(apiKey || "").trim();
  if (!cleanKey) {
    return { ok: false, reason: "no_key", game: null };
  }

  let encryptedPuuid = puuid;
  // Raw XMPP PUUIDs are 36-char UUIDs with hyphens; Riot Developer API needs 78-char encrypted PUUID!
  if (!encryptedPuuid || encryptedPuuid.length < 50 || encryptedPuuid.includes("-")) {
    const resolved = await resolveEncryptedPuuid({ gameName, tagLine, apiKey: cleanKey, platform });
    if (!resolved.ok || !resolved.puuid) {
      return {
        ok: false,
        reason: resolved.reason || "error",
        message: resolved.message || "Không đổi được Riot ID sang PUUID của Riot API",
        game: null,
      };
    }
    encryptedPuuid = resolved.puuid;
  }

  const plat = String(platform || "vn2").toLowerCase();
  const url = `https://${plat}.api.riotgames.com/lol/spectator/v5/active-games/by-summoner/${encodeURIComponent(encryptedPuuid)}`;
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
  const game = normalizeSpectatorGame(raw, encryptedPuuid, champMap);
  return { ok: Boolean(game), reason: game ? "ok" : "error", game };
}

function formatTierShort(tier, rank, lp) {
  if (!tier) return null;
  const TIER_VI = {
    IRON: "Sắt",
    BRONZE: "Đồng",
    SILVER: "Bạc",
    GOLD: "Vàng",
    PLATINUM: "Bạch Kim",
    EMERALD: "Lục Bảo",
    DIAMOND: "Kim Cương",
    MASTER: "Cao Thủ",
    GRANDMASTER: "Đại Cao Thủ",
    CHALLENGER: "Thách Đấu",
  };
  const label = TIER_VI[tier] || tier;
  const apex = ["MASTER", "GRANDMASTER", "CHALLENGER"].includes(tier);
  return apex ? `${label} ${lp} LP` : `${label} ${rank} · ${lp} LP`;
}

// Scout all 10 live players in parallel using LEAGUE-V4 (Rank/LP/Season WR) + CHAMPION-MASTERY-V4!
export async function scoutLivePlayers({
  players,
  apiKey,
  platform = "vn2",
  concurrency = 5,
}) {
  const cleanKey = String(apiKey || "").trim();
  if (!Array.isArray(players) || players.length === 0 || !cleanKey) {
    return new Map();
  }
  const plat = String(platform || "vn2").toLowerCase();
  const headers = { "X-Riot-Token": cleanKey, Accept: "application/json" };
  const results = new Map();
  let idx = 0;

  const worker = async () => {
    while (idx < players.length) {
      const p = players[idx++];
      if (!p?.puuid) continue;
      try {
        const [leagueRes, masteryRes] = await Promise.all([
          fetch(`https://${plat}.api.riotgames.com/lol/league/v4/entries/by-puuid/${encodeURIComponent(p.puuid)}`, {
            headers,
          })
            .then((r) => (r.ok ? r.json() : []))
            .catch(() => []),
          p.championId > 0
            ? fetch(
                `https://${plat}.api.riotgames.com/lol/champion-mastery/v4/champion-masteries/by-puuid/${encodeURIComponent(p.puuid)}/by-champion/${p.championId}`,
                { headers },
              )
                .then((r) => (r.ok ? r.json() : null))
                .catch(() => null)
            : Promise.resolve(null),
        ]);

        const entries = Array.isArray(leagueRes) ? leagueRes : [];
        const solo = entries.find((e) => e.queueType === "RANKED_SOLO_5x5") || entries[0] || null;
        const wins = Number(solo?.wins || 0);
        const losses = Number(solo?.losses || 0);
        const total = wins + losses;
        const winRate = total > 0 ? Math.round((wins / total) * 100) : null;
        const rankText = solo ? formatTierShort(solo.tier, solo.rank, solo.leaguePoints || 0) : "Chưa Rank";

        const masteryLevel = Number(masteryRes?.championLevel || 0);
        const masteryPoints = Number(masteryRes?.championPoints || 0);
        const masteryText =
          masteryLevel > 0 ? `TT ${masteryLevel} · ${formatMasteryPoints(masteryPoints)}` : null;

        let threatTag = null;
        if (solo?.hotStreak) {
          threatTag = { kind: "hot", label: "🔥 HOT" };
        } else if (["MASTER", "GRANDMASTER", "CHALLENGER"].includes(solo?.tier)) {
          threatTag = { kind: "carry", label: "👑 APEX" };
        } else if (masteryPoints >= 200_000) {
          threatTag = { kind: "carry", label: `★ ${formatMasteryPoints(masteryPoints)}` };
        } else if (winRate != null && total >= 20 && winRate >= 60) {
          threatTag = { kind: "hot", label: "⚡ SMURF" };
        } else if (winRate != null && total >= 20 && winRate <= 42) {
          threatTag = { kind: "tilt", label: "💀 TẠ" };
        }

        results.set(p.puuid, {
          rankText,
          tier: solo?.tier || null,
          wins,
          losses,
          games: total,
          winRate,
          masteryLevel,
          masteryPoints,
          masteryText,
          threatTag,
        });
      } catch {
        results.set(p.puuid, null);
      }
    }
  };

  const workers = Array.from({ length: Math.min(concurrency, players.length) }, () => worker());
  await Promise.all(workers);
  return results;
}
