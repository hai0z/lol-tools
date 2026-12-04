import { decodeJwtPayload } from "./rso.js";
import { queueLabel } from "./presence.js";

// Riot SGP cloud match-history edges (zero-server, uses RSO access_token + entitlements_token)
const AFFINITY_TO_SGP = {
  asia: "apse1-red.pp.sgp.pvp.net",
  sea1: "apse1-red.pp.sgp.pvp.net",
  sea2: "apse1-red.pp.sgp.pvp.net",
  sea3: "apse1-red.pp.sgp.pvp.net",
  sea4: "apse1-red.pp.sgp.pvp.net",
  vn2: "apse1-red.pp.sgp.pvp.net",
  sg2: "apse1-red.pp.sgp.pvp.net",
  th2: "apse1-red.pp.sgp.pvp.net",
  ph2: "apse1-red.pp.sgp.pvp.net",
  tw2: "apse1-red.pp.sgp.pvp.net",
  jp1: "apse1-red.pp.sgp.pvp.net",
  kr: "apse1-red.pp.sgp.pvp.net",
  europe: "euc1-red.pp.sgp.pvp.net",
  eu: "euc1-red.pp.sgp.pvp.net",
  euw1: "euc1-red.pp.sgp.pvp.net",
  eun1: "euc1-red.pp.sgp.pvp.net",
  americas: "usw2-red.pp.sgp.pvp.net",
  na: "usw2-red.pp.sgp.pvp.net",
  na1: "usw2-red.pp.sgp.pvp.net",
};

export function resolveSgpHost(pasToken) {
  try {
    if (pasToken) {
      const pl = decodeJwtPayload(pasToken);
      const key = String(pl?.["desired.affinity"] || pl?.affinity || "").toLowerCase();
      if (AFFINITY_TO_SGP[key]) return AFFINITY_TO_SGP[key];
    }
  } catch {}
  return "apse1-red.pp.sgp.pvp.net";
}

export function classifyMatchQueue(queueId, queueText, gameMode) {
  const q = Number(queueId);
  if (q === 450 || q === 2400 || String(gameMode || "").toUpperCase() === "ARAM") return "aram";
  if (q === 420 || q === 440) return "ranked";
  const s = `${queueText || ""} ${gameMode || ""}`.toLowerCase();
  if (s.includes("aram")) return "aram";
  if (s.includes("xếp hạng") || s.includes("rank") || s.includes("đơn/đôi") || s.includes("linh hoạt")) {
    return "ranked";
  }
  return "other";
}

export function formatMatchDuration(seconds) {
  const s = Number(seconds);
  if (!Number.isFinite(s) || s <= 0) return "—";
  const mins = Math.floor(s / 60);
  const secs = Math.floor(s % 60);
  return `${mins}p${String(secs).padStart(2, "0")}`;
}

export function formatRelativeTime(ts) {
  const n = Number(ts);
  if (!Number.isFinite(n) || n <= 0) return "—";
  const diffMin = Math.max(0, Math.floor((Date.now() - n) / 60_000));
  if (diffMin < 2) return "Vừa xong";
  if (diffMin < 60) return `${diffMin}p trước`;
  const hrs = Math.floor(diffMin / 60);
  if (hrs < 24) return `${hrs}g trước`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days} ngày trước`;
  const d = new Date(n);
  return `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}`;
}

export function normalizeMatchSummary(entry, targetPuuid, champMap) {
  const j = entry?.json || {};
  const participants = Array.isArray(j.participants) ? j.participants : [];
  const p = participants.find((x) => x?.puuid === targetPuuid) || null;
  if (!p) return null;

  const kills = Number(p.kills || 0);
  const deaths = Number(p.deaths || 0);
  const assists = Number(p.assists || 0);
  const kdaRatio = deaths === 0 ? kills + assists : (kills + assists) / deaths;
  const duration = Number(j.gameDuration || 0);
  const isRemake = Boolean(p.gameEndedInEarlySurrender) || (duration > 0 && duration < 240);

  const items = [0, 1, 2, 3, 4, 5]
    .map((idx) => Number(p[`item${idx}`] || 0))
    .filter((id) => id > 0)
    .map((id) => ({ id, icon: champMap?.itemIconUrl?.(id) || null }));

  const trinketId = Number(p.item6 || 0);
  const trinket = trinketId > 0 ? { id: trinketId, icon: champMap?.itemIconUrl?.(trinketId) || null } : null;

  const qLabel = queueLabel(j.queueId) || j.gameMode || "LoL";
  const maxDamage = participants.reduce(
    (mx, x) => Math.max(mx, Number(x?.totalDamageDealtToChampions || 0)),
    1,
  );

  const normalizedPlayers = participants.map((pl) => {
    const pk = Number(pl?.kills || 0);
    const pd = Number(pl?.deaths || 0);
    const pa = Number(pl?.assists || 0);
    const dmg = Number(pl?.totalDamageDealtToChampions || 0);
    const rName = pl?.riotIdGameName || pl?.summonerName || "Unknown";
    const rTag = pl?.riotIdTagline || "";
    return {
      puuid: pl?.puuid || "",
      teamId: Number(pl?.teamId || 100),
      isTarget: pl?.puuid === targetPuuid,
      name: rName,
      tag: rTag,
      champion: champMap?.name?.(pl?.championId) || pl?.championName || "?",
      championIcon: champMap?.iconUrl?.(pl?.championId || pl?.championName) || null,
      kills: pk,
      deaths: pd,
      assists: pa,
      cs: Number(pl?.totalMinionsKilled || 0) + Number(pl?.neutralMinionsKilled || 0),
      damage: dmg,
      damagePct: Math.min(100, Math.round((dmg / maxDamage) * 100)),
      win: Boolean(pl?.win),
    };
  });

  const multiKill = Number(p.largestMultiKill || 0);
  const multiKillLabel =
    multiKill >= 5
      ? "PENTAKILL"
      : multiKill === 4
        ? "QUADRA"
        : multiKill === 3
          ? "TRIPLE"
          : null;

  return {
    matchId: entry?.metadata?.match_id || String(j.gameId || Math.random()),
    timestamp: Number(j.gameEndTimestamp || j.gameCreation || entry?.metadata?.timestamp || 0),
    duration,
    queueId: j.queueId || null,
    queueLabel: qLabel,
    queueCategory: classifyMatchQueue(j.queueId, qLabel, j.gameMode),
    gameMode: j.gameMode || null,
    win: Boolean(p.win),
    isRemake,
    championId: p.championId || null,
    champion: champMap?.name?.(p.championId) || p.championName || "?",
    championIcon: champMap?.iconUrl?.(p.championId || p.championName) || null,
    champLevel: Number(p.champLevel || 0),
    kills,
    deaths,
    assists,
    kdaRatio,
    cs: Number(p.totalMinionsKilled || 0) + Number(p.neutralMinionsKilled || 0),
    damage: Number(p.totalDamageDealtToChampions || 0),
    goldEarned: Number(p.goldEarned || 0),
    multiKillLabel,
    items,
    trinket,
    profileIcon: Number(p.profileIcon || 0) || null,
    summonerLevel: Number(p.summonerLevel || 0) || null,
    teamId: Number(p.teamId || 100),
    players: normalizedPlayers,
  };
}

export async function fetchMatchHistoryByPuuid({
  accessToken,
  entitlementsToken,
  pasToken,
  puuid,
  count = 15,
  champMap,
}) {
  if (!accessToken || !entitlementsToken || !puuid) {
    throw new Error("Thiếu phiên đăng nhập Riot để tải lịch sử đấu.");
  }
  const host = resolveSgpHost(pasToken);
  const url = `https://${host}/match-history-query/v1/products/lol/player/${encodeURIComponent(puuid)}/SUMMARY?count=${count}`;
  const res = await fetch(url, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "X-Riot-Entitlements-JWT": entitlementsToken,
      Accept: "application/json",
      "User-Agent": "LeagueOfLegendsClient/15.10",
    },
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    const err = new Error(`Không tải được lịch sử đấu (${res.status}): ${body.slice(0, 120)}`);
    err.status = res.status;
    throw err;
  }
  const data = await res.json();
  const rawGames = Array.isArray(data?.games) ? data.games : [];
  const matches = [];
  let profileIcon = null;
  let summonerLevel = null;

  for (const g of rawGames) {
    const m = normalizeMatchSummary(g, puuid, champMap);
    if (!m) continue;
    if (!profileIcon && m.profileIcon) profileIcon = m.profileIcon;
    if (!summonerLevel && m.summonerLevel) summonerLevel = m.summonerLevel;
    matches.push(m);
  }

  return { matches, profileIcon, summonerLevel };
}
