export const DEFAULT_WATCHLIST = [
  "daongoclin#7375",
  "Diệp Thiếu Dương#1005",
  "Lucna#Ying",
  "Minor in D#NTM02",
  "Mỳ Tôm 3 Miền#1111",
  "Nocturnal Animal#anima",
  "Shin Yuna#Mochi",
  "Vạn Sự Tùy Viên#4444",
];

const PLATFORM_TO_REGIONAL = {
  vn2: "asia",
  sg2: "asia",
  tw2: "asia",
  jp1: "asia",
  kr: "asia",
  na1: "americas",
  euw1: "europe",
  eun1: "europe",
};

const QUEUE_LABELS = {
  400: "Đấu Thường",
  420: "Rank Đơn/Đôi",
  430: "Chọn Ẩn",
  440: "Rank Linh Hoạt",
  450: "ARAM",
  480: "Đấu Nhanh",
  490: "Đấu Nhanh",
  700: "Clash",
  720: "ARAM Clash",
  900: "URF",
  1090: "TFT Thường",
  1100: "TFT Rank",
  1400: "Sách Phép",
  1700: "Võ Đài",
  1900: "URF",
  2300: "ARAM Hỗn Loạn",
  2400: "ARAM Hỗn Loạn",
  3270: "ARAM Hỗn Loạn",
};

let _champCache = null;

export function getRegionalHost(platform = "vn2") {
  return PLATFORM_TO_REGIONAL[String(platform || "vn2").toLowerCase()] || "asia";
}

export function queueLabel(queueId, fallbackMode = "LoL") {
  return QUEUE_LABELS[Number(queueId)] || fallbackMode || "LoL";
}

export function formatDuration(seconds) {
  const s = Number(seconds || 0);
  if (!Number.isFinite(s) || s <= 0) return "—";
  const m = Math.floor(s / 60);
  const rem = Math.floor(s % 60);
  return `${m}p${String(rem).padStart(2, "0")}`;
}

export async function getChampionMap() {
  if (_champCache && Date.now() - _champCache.ts < 6 * 3600_000) {
    return _champCache;
  }
  try {
    const versions = await fetch("https://ddragon.leagueoflegends.com/api/versions.json").then((r) =>
      r.json(),
    );
    const version = Array.isArray(versions) && versions[0] ? versions[0] : "15.23.1";
    const data = await fetch(
      `https://ddragon.leagueoflegends.com/cdn/${version}/data/en_US/champion.json`,
    ).then((r) => r.json());
    const byId = {};
    const internalById = {};
    for (const c of Object.values(data?.data || {})) {
      byId[Number(c.key)] = c.name;
      internalById[Number(c.key)] = c.id;
    }
    _champCache = {
      ts: Date.now(),
      version,
      name: (id) => byId[Number(id)] || `Tướng #${id}`,
      iconUrl: (id) => {
        const key = internalById[Number(id)];
        return key ? `https://ddragon.leagueoflegends.com/cdn/${version}/img/champion/${key}.png` : null;
      },
    };
    return _champCache;
  } catch {
    return {
      version: "15.23.1",
      name: (id) => `Tướng #${id}`,
      iconUrl: () => null,
    };
  }
}

export async function resolveEncryptedPuuid({ riotId, apiKey, platform = "vn2" }) {
  const hash = riotId.indexOf("#");
  if (hash <= 0 || hash === riotId.length - 1) return null;
  const gameName = riotId.slice(0, hash).trim();
  const tagLine = riotId.slice(hash + 1).trim();
  const regional = getRegionalHost(platform);
  const url = `https://${regional}.api.riotgames.com/riot/account/v1/accounts/by-riot-id/${encodeURIComponent(gameName)}/${encodeURIComponent(tagLine)}`;
  const res = await fetch(url, {
    headers: { "X-Riot-Token": apiKey, Accept: "application/json" },
  });
  if (res.status === 401 || res.status === 403) {
    const err = new Error(`Riot API Key expired or invalid (${res.status})`);
    err.status = res.status;
    throw err;
  }
  if (!res.ok) return null;
  const j = await res.json();
  return j?.puuid || null;
}

export async function fetchActiveGame({ puuid, apiKey, platform = "vn2" }) {
  const plat = String(platform || "vn2").toLowerCase();
  const url = `https://${plat}.api.riotgames.com/lol/spectator/v5/active-games/by-summoner/${encodeURIComponent(puuid)}`;
  const res = await fetch(url, {
    headers: { "X-Riot-Token": apiKey, Accept: "application/json" },
  });
  if (res.status === 404) return null;
  if (res.status === 401 || res.status === 403) {
    const err = new Error(`Riot API Key expired or invalid (${res.status})`);
    err.status = res.status;
    throw err;
  }
  if (!res.ok) return null;
  return res.json();
}

export async function fetchMatchResult({ gameId, puuid, apiKey, platform = "vn2" }) {
  if (!gameId || !puuid) return null;
  const plat = String(platform || "vn2").toUpperCase();
  const regional = getRegionalHost(platform);
  const matchId = `${plat}_${gameId}`;
  const url = `https://${regional}.api.riotgames.com/lol/match/v5/matches/${encodeURIComponent(matchId)}`;
  const res = await fetch(url, {
    headers: { "X-Riot-Token": apiKey, Accept: "application/json" },
  });
  if (!res.ok) return null;
  const data = await res.json();
  const info = data?.info;
  const p = Array.isArray(info?.participants)
    ? info.participants.find((x) => x.puuid === puuid)
    : null;
  if (!p) return null;
  const duration = Number(info.gameDuration || 0);
  const isRemake = Boolean(p.gameEndedInEarlySurrender) || (duration > 0 && duration < 240);
  return {
    matchId,
    win: Boolean(p.win),
    isRemake,
    kills: Number(p.kills || 0),
    deaths: Number(p.deaths || 0),
    assists: Number(p.assists || 0),
    championId: Number(p.championId || 0),
    championName: p.championName || "",
    duration,
    queueLabel: queueLabel(info.queueId, info.gameMode),
  };
}
