// Friend & Any-Player Live Game 5v5 Scout Engine (Desktop Electron):
// Uses Riot Official APIs (ACCOUNT-V1 -> SPECTATOR-V5 -> LEAGUE-V4 + CHAMPION-MASTERY-V4)
// so you can inspect ANY friend's (or any Riot ID's) live 5v5 match in real time:
//   - Live ticking game clock, queue mode, Blue vs Red bans
//   - All 10 players' Champions + 2 Summoner Spells
//   - Real Ranked Tier, LP, Season W/L & Winrate (LEAGUE-V4)
//   - Champion Mastery Level & Points on the champion they're playing right now
//   - Cross-check against RivalDb & Friends list

import { queueLabel } from "./presence-detail.js";

const PLATFORM_TO_REGIONAL = {
  vn2: "asia",
  sg2: "asia",
  tw2: "asia",
  jp1: "asia",
  kr: "asia",
  na1: "americas",
  euw1: "europe",
};

const SPELL_KEYS = {
  1: "SummonerBoost",
  3: "SummonerExhaust",
  4: "SummonerFlash",
  6: "SummonerHaste",
  7: "SummonerHeal",
  11: "SummonerSmite",
  12: "SummonerTeleport",
  14: "SummonerDot",
  21: "SummonerBarrier",
  32: "SummonerSnowball",
  39: "SummonerSnowURFSnowball_Mark",
  2201: "SummonerCherryHold",
  2202: "SummonerCherryFlash",
};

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

const _encPuuidCache = new Map();

export function formatMasteryPoints(pts) {
  const n = Number(pts || 0);
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1000) return `${Math.round(n / 1000)}k`;
  return String(n);
}

export function formatTierShort(tier, rank, lp) {
  if (!tier) return "Chưa Rank";
  const label = TIER_VI[tier] || tier;
  if (["MASTER", "GRANDMASTER", "CHALLENGER"].includes(tier)) {
    return `${label} ${lp} LP`;
  }
  return `${label} ${rank} · ${lp} LP`;
}

function spellIconUrl(spellId, version = "15.23.1") {
  const key = SPELL_KEYS[Number(spellId)];
  if (!key) return null;
  return `https://ddragon.leagueoflegends.com/cdn/${version}/img/spell/${key}.png`;
}

export async function resolveEncryptedPuuid({ gameName, tagLine, apiKey, platform = "vn2" }) {
  const cleanKey = String(apiKey || "").trim();
  const gName = String(gameName || "").trim();
  const tLine = String(tagLine || "").trim();
  if (!cleanKey || !gName || !tLine) {
    return { ok: false, reason: "missing_id", message: "Vui lòng nhập đủ Tên#Tag (vd: Canon in D#pcb)", puuid: null };
  }

  const regional = PLATFORM_TO_REGIONAL[String(platform || "vn2").toLowerCase()] || "asia";
  const cacheKey = `${cleanKey.slice(-8)}:${regional}:${gName.toLowerCase()}#${tLine.toLowerCase()}`;
  if (_encPuuidCache.has(cacheKey)) {
    return { ok: true, reason: "ok", puuid: _encPuuidCache.get(cacheKey) };
  }

  const url = `https://${regional}.api.riotgames.com/riot/account/v1/accounts/by-riot-id/${encodeURIComponent(gName)}/${encodeURIComponent(tLine)}`;
  const res = await fetch(url, {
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
  if (res.status === 404) {
    return {
      ok: false,
      reason: "not_found",
      message: `Không tìm thấy Riot ID "${gName}#${tLine}".`,
      puuid: null,
    };
  }
  if (!res.ok) {
    return {
      ok: false,
      reason: "error",
      message: `Lỗi Riot Account API (${res.status})`,
      puuid: null,
    };
  }
  const data = await res.json();
  if (!data?.puuid) {
    return { ok: false, reason: "error", message: "Không nhận được PUUID từ Riot", puuid: null };
  }
  _encPuuidCache.set(cacheKey, data.puuid);
  return { ok: true, reason: "ok", puuid: data.puuid };
}

function summarizeTeam(players) {
  const withWr = players.filter((p) => p.form?.winRate != null);
  const avgWinRate =
    withWr.length > 0
      ? Math.round(withWr.reduce((s, p) => s + p.form.winRate, 0) / withWr.length)
      : null;
  let hotCount = 0;
  let tiltCount = 0;
  let rivalCount = 0;
  let friendCount = 0;
  for (const p of players) {
    if (p.badges?.some((b) => b.kind === "hot" || b.kind === "carry")) hotCount++;
    if (p.badges?.some((b) => b.kind === "tilt")) tiltCount++;
    if (p.rival) rivalCount++;
    if (p.isFriend) friendCount++;
  }
  return { avgWinRate, hotCount, tiltCount, rivalCount, friendCount, premades: [] };
}

export async function scoutFriendLiveGame({
  riotId,
  apiKey,
  platform = "vn2",
  championMap = null,
  rivalDb = null,
  nameCache = null,
}) {
  const cleanKey = String(apiKey || "").trim();
  if (!cleanKey) {
    return {
      active: false,
      source: "friend-live",
      reason: "no_key",
      message: "Vui lòng nhập Riot API Key (RGAPI-...) ở thanh Soi Live Bạn Bè để quét trận 5v5 của bạn bè.",
    };
  }

  const rawId = String(riotId || "").trim();
  const hashIdx = rawId.indexOf("#");
  if (hashIdx <= 0 || hashIdx === rawId.length - 1) {
    return {
      active: false,
      source: "friend-live",
      reason: "invalid_id",
      message: "Nhập đúng định dạng Tên#Tag (ví dụ: Canon in D#pcb).",
    };
  }

  const gameName = rawId.slice(0, hashIdx).trim();
  const tagLine = rawId.slice(hashIdx + 1).trim();
  const plat = String(platform || "vn2").toLowerCase();

  const resolved = await resolveEncryptedPuuid({ gameName, tagLine, apiKey: cleanKey, platform: plat });
  if (!resolved.ok || !resolved.puuid) {
    return {
      active: false,
      source: "friend-live",
      reason: resolved.reason,
      message: resolved.message,
    };
  }

  const encryptedPuuid = resolved.puuid;
  const headers = { "X-Riot-Token": cleanKey, Accept: "application/json" };
  const specUrl = `https://${plat}.api.riotgames.com/lol/spectator/v5/active-games/by-summoner/${encodeURIComponent(encryptedPuuid)}`;
  const specRes = await fetch(specUrl, { headers });

  if (specRes.status === 404) {
    return {
      active: false,
      source: "friend-live",
      reason: "not_in_game",
      message: `${gameName}#${tagLine} hiện chưa vào trận (hoặc đang ở Chọn Tướng / vừa đánh xong).`,
    };
  }
  if (specRes.status === 401 || specRes.status === 403) {
    return {
      active: false,
      source: "friend-live",
      reason: "invalid_key",
      message: "Riot API Key không hợp lệ hoặc đã hết hạn 24 giờ.",
    };
  }
  if (!specRes.ok) {
    return {
      active: false,
      source: "friend-live",
      reason: "error",
      message: `Lỗi Riot Spectator API (${specRes.status})`,
    };
  }

  const raw = await specRes.json();
  const version = championMap?.version || "15.23.1";
  const rawStart = Number(raw.gameStartTime || 0);
  const rawLen = Number(raw.gameLength || 0);
  const startedAt = rawStart > 0 ? rawStart : rawLen > 0 ? Date.now() - rawLen * 1000 : Date.now();
  const modeLabel = queueLabel(raw.gameQueueConfigId) || raw.gameMode || "LoL";

  // Build friend lookup set from nameCache (by lowercase Riot ID)
  const friendRiotIds = new Set();
  if (nameCache?.entries) {
    for (const [, entry] of nameCache.entries()) {
      if (entry?.gameName) {
        const lbl = entry.tagLine ? `${entry.gameName}#${entry.tagLine}` : entry.gameName;
        friendRiotIds.add(lbl.toLowerCase());
      }
    }
  }

  const participants = Array.isArray(raw.participants) ? raw.participants : [];
  const enriched = new Array(participants.length);
  let idx = 0;

  const worker = async () => {
    while (idx < participants.length) {
      const i = idx++;
      const p = participants[i];
      const pRiotId = String(p.riotId || p.summonerName || "Ẩn danh");
      const champId = Number(p.championId || 0);
      const champName = championMap?.name?.(champId) || `#${champId}`;
      const champIcon = championMap?.iconUrl?.(champId) || null;
      const isTarget =
        String(p.puuid || "") === encryptedPuuid ||
        pRiotId.toLowerCase() === `${gameName}#${tagLine}`.toLowerCase();
      const isFriend = !isTarget && friendRiotIds.has(pRiotId.toLowerCase());

      let leagueEntries = [];
      let mastery = null;
      if (p.puuid) {
        [leagueEntries, mastery] = await Promise.all([
          fetch(`https://${plat}.api.riotgames.com/lol/league/v4/entries/by-puuid/${encodeURIComponent(p.puuid)}`, {
            headers,
          })
            .then((r) => (r.ok ? r.json() : []))
            .catch(() => []),
          champId > 0
            ? fetch(
                `https://${plat}.api.riotgames.com/lol/champion-mastery/v4/champion-masteries/by-puuid/${encodeURIComponent(p.puuid)}/by-champion/${champId}`,
                { headers },
              )
                .then((r) => (r.ok ? r.json() : null))
                .catch(() => null)
            : Promise.resolve(null),
        ]);
      }

      const entries = Array.isArray(leagueEntries) ? leagueEntries : [];
      const solo = entries.find((e) => e.queueType === "RANKED_SOLO_5x5") || entries[0] || null;
      const wins = Number(solo?.wins || 0);
      const losses = Number(solo?.losses || 0);
      const games = wins + losses;
      const winRate = games > 0 ? Math.round((wins / games) * 100) : null;
      const rankText = solo ? formatTierShort(solo.tier, solo.rank, solo.leaguePoints || 0) : "Chưa Rank";

      const masteryLevel = Number(mastery?.championLevel || 0);
      const masteryPoints = Number(mastery?.championPoints || 0);
      const masteryText =
        masteryLevel > 0 ? `TT ${masteryLevel} · ${formatMasteryPoints(masteryPoints)}` : null;

      const rival = rivalDb?.find?.(p.puuid, pRiotId) || null;
      const badges = [];
      if (isTarget) badges.push({ kind: "me", label: "MỤC TIÊU" });
      if (isFriend) badges.push({ kind: "friend", label: "🤝 Bạn bè" });
      if (solo?.hotStreak) badges.push({ kind: "hot", label: "🔥 Chuỗi thắng" });
      if (["MASTER", "GRANDMASTER", "CHALLENGER"].includes(solo?.tier)) {
        badges.push({ kind: "carry", label: "👑 Cao Thủ+" });
      }
      if (masteryPoints >= 200_000) {
        badges.push({ kind: "carry", label: `★ ${formatMasteryPoints(masteryPoints)}` });
      }
      if (winRate != null && games >= 20 && winRate >= 60) {
        badges.push({ kind: "hot", label: "⚡ Smurf" });
      } else if (winRate != null && games >= 20 && winRate <= 42) {
        badges.push({ kind: "tilt", label: "💀 WR thấp" });
      }
      if (rival) {
        badges.push({ kind: "rival", label: rival.tag || "🔄 Người cũ", note: rival.note || "" });
      }

      enriched[i] = {
        puuid: p.puuid || "",
        teamId: Number(p.teamId || 100),
        riotId: pRiotId,
        championId: champId,
        championName: champName,
        championIcon: champIcon,
        spell1Icon: spellIconUrl(p.spell1Id, version),
        spell2Icon: spellIconUrl(p.spell2Id, version),
        isMe: isTarget,
        isFriend,
        rival: rival ? { tag: rival.tag, note: rival.note } : null,
        rankText,
        masteryText,
        badges,
        form: {
          games,
          wins,
          losses,
          winRate,
          avgK: null,
          avgD: null,
          avgA: null,
          kdaRatio: null,
          recentWL: [],
        },
      };
    }
  };

  await Promise.all(Array.from({ length: Math.min(5, participants.length) }, () => worker()));

  const blue = enriched.filter((p) => p && p.teamId === 100);
  const red = enriched.filter((p) => p && p.teamId === 200);
  const target = enriched.find((p) => p?.isMe) || null;
  const mySide = target?.teamId === 200 ? "red" : "blue";

  const bans = { blue: [], red: [] };
  for (const b of Array.isArray(raw.bannedChampions) ? raw.bannedChampions : []) {
    const cid = Number(b?.championId || 0);
    if (cid <= 0) continue;
    const item = {
      championId: cid,
      name: championMap?.name?.(cid) || `#${cid}`,
      icon: championMap?.iconUrl?.(cid) || null,
    };
    if (Number(b.teamId) === 200) bans.red.push(item);
    else bans.blue.push(item);
  }

  const blueSummary = summarizeTeam(blue);
  const redSummary = summarizeTeam(red);

  const callouts = [];
  const enemyTeam = mySide === "blue" ? red : blue;
  const hotEnemies = enemyTeam.filter((p) => p.badges.some((b) => b.kind === "hot" || b.kind === "carry"));
  if (hotEnemies.length > 0) {
    callouts.push({
      tone: "warn",
      text: `Đối thủ đáng chú ý: ${hotEnemies.map((p) => `${p.riotId.split("#")[0]} (${p.championName} · ${p.rankText})`).join(", ")}`,
    });
  }
  const duoAllies = (mySide === "blue" ? blue : red).filter((p) => p.isFriend);
  if (duoAllies.length > 0) {
    callouts.push({
      tone: "ok",
      text: `Bạn bè chung đội: ${duoAllies.map((p) => `${p.riotId.split("#")[0]} (${p.championName})`).join(", ")}`,
    });
  }

  return {
    active: true,
    source: "friend-live",
    matchId: raw.gameId ? `${plat.toUpperCase()}_${raw.gameId}` : null,
    targetRiotId: `${gameName}#${tagLine}`,
    modeLabel,
    startedAt,
    gameLength: rawLen,
    mySide,
    bans,
    blue,
    red,
    blueSummary,
    redSummary,
    callouts,
    scannedAt: Date.now(),
  };
}
