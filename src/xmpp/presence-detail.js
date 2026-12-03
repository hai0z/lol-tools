// Map queueId -> human-friendly queue label.
// Source: Riot's queues.json + community wikis. Only common ones included.
export const QUEUE_LABELS = {
  400: "Normal Draft",
  420: "Ranked Solo/Duo",
  430: "Normal Blind",
  440: "Ranked Flex",
  450: "ARAM",
  480: "Swiftplay",
  490: "Quickplay",
  700: "Clash",
  720: "ARAM Clash",
  830: "Co-op vs AI Intro",
  840: "Co-op vs AI Beginner",
  850: "Co-op vs AI Intermediate",
  870: "Co-op vs AI Intro",
  880: "Co-op vs AI Beginner",
  890: "Co-op vs AI Intermediate",
  900: "URF",
  1020: "One for All",
  1090: "TFT Normal",
  1100: "TFT Ranked",
  1110: "TFT Tutorial",
  1130: "TFT Hyper Roll",
  1160: "TFT Double Up",
  1300: "Nexus Blitz",
  1400: "Ultimate Spellbook",
  1700: "Arena",
  1810: "Swarm 1p",
  1820: "Swarm 2p",
  1830: "Swarm 3p",
  1840: "Swarm 4p",
  1900: "URF",
  2300: "ARAM Hỗn Loạn",
  2400: "ARAM Hỗn Loạn",
  3270: "ARAM Hỗn Loạn",
  6000: "Brawl",
  6100: "TFT Set Revival",
};

const QUEUE_TYPE_LABELS = {
  RANKED_SOLO_5x5: "Ranked Solo/Duo",
  RANKED_FLEX_SR: "Ranked Flex",
  NORMAL: "Normal",
  NORMAL_DRAFT: "Normal Draft",
  QUICKPLAY: "Quickplay",
  SWIFTPLAY: "Swiftplay",
  ARAM_UNRANKED_5x5: "ARAM",
  ARAM: "ARAM",
  KIWI: "ARAM Hỗn Loạn",
  CHERRY: "Arena",
  ARENA: "Arena",
  URF: "URF",
  TFT: "TFT",
  NORMAL_TFT: "TFT Normal",
  TFT_NORMAL: "TFT Normal",
  RANKED_TFT: "TFT Ranked",
  TFT_RANKED: "TFT Ranked",
  RANKED_TFT_TURBO: "TFT Hyper Roll",
  RANKED_TFT_DOUBLE_UP: "TFT Double Up",
  CUSTOM: "Custom",
  PRACTICETOOL: "Phòng tập",
  CLASSIC: "Summoner's Rift",
  BRAWL: "Brawl",
};

const GAME_STATUS_LABELS = {
  championSelect: "Chọn tướng",
  inQueue: "Đang tìm trận",
  inGame: "Trong trận",
  spectating: "Đang xem",
  outOfGame: null,
};

const TIER_RANK = {
  IRON: 1, BRONZE: 2, SILVER: 3, GOLD: 4, PLATINUM: 5,
  EMERALD: 6, DIAMOND: 7, MASTER: 8, GRANDMASTER: 9, CHALLENGER: 10,
};

export function queueLabel(queueIdOrType) {
  if (queueIdOrType == null || queueIdOrType === "") return null;
  const id = Number(queueIdOrType);
  if (Number.isFinite(id) && id > 0) {
    return QUEUE_LABELS[id] || `Queue ${id}`;
  }
  const key = String(queueIdOrType).trim();
  if (!key) return null;
  return QUEUE_TYPE_LABELS[key] || QUEUE_TYPE_LABELS[key.toUpperCase()] || key;
}

function parsePartyQueueId(pty) {
  if (!pty) return null;
  if (typeof pty === "object") return pty.queueId || null;
  if (typeof pty === "string" && pty.trim().startsWith("{")) {
    try {
      const parsed = JSON.parse(pty);
      return parsed?.queueId || null;
    } catch {
      return null;
    }
  }
  return null;
}

export function extractStartedAt(detail) {
  if (!detail) return null;
  const raw = detail.timeStamp ?? detail.timestamp ?? detail.gameStartTime ?? detail.startTime;
  if (raw == null || raw === "") return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return null;
  // Convert epoch seconds to ms if needed
  return n < 1e12 ? n * 1000 : n;
}

export function rankLabel(detail) {
  if (!detail) return null;
  const tier = detail.rankedLeagueTier;
  const div = detail.rankedLeagueDivision;
  if (!tier || tier === "NONE" || tier === "") return null;
  // Master/Grandmaster/Challenger don't have divisions.
  if (["MASTER", "GRANDMASTER", "CHALLENGER"].includes(tier)) {
    return tier.charAt(0) + tier.slice(1).toLowerCase();
  }
  const tierPretty = tier.charAt(0) + tier.slice(1).toLowerCase();
  return div ? `${tierPretty} ${div}` : tierPretty;
}

function resolveChampion(detail, championMap) {
  if (!detail) return null;
  const byId = championMap?.name(detail.championId);
  if (byId) return byId;
  const internal = detail.skinname || detail.championName || detail.champion;
  if (internal && typeof internal === "string") {
    const mappedId = championMap?.idByInternalName?.(internal);
    if (mappedId) return championMap.name(mappedId);
    return internal;
  }
  return null;
}

// Returns a structured summary or null if not enough data.
export function summarizePresence(detail, championMap) {
  if (!detail) return null;
  const gameStatus = detail.gameStatus || null;
  const isOutOfGame = gameStatus === "outOfGame";
  const isHosting = typeof gameStatus === "string" && gameStatus.startsWith("hosting_");
  const isQueueing = gameStatus === "inQueue";
  const isChampSel = gameStatus === "championSelect";

  const champion = !isOutOfGame && !isHosting && !isQueueing ? resolveChampion(detail, championMap) : null;
  const championIcon = champion
    ? championMap?.iconUrl?.(detail.championId || detail.skinname || detail.championName || champion) || null
    : null;
  const ptyQueueId = parsePartyQueueId(detail.pty);
  const rawQueue =
    queueLabel(detail.queueId) ||
    queueLabel(ptyQueueId) ||
    queueLabel(detail.gameQueueType) ||
    queueLabel(detail.gameMode) ||
    null;

  let queue = null;
  if (isOutOfGame) {
    queue = null;
  } else if (isHosting) {
    queue = rawQueue ? `Phòng chờ · ${rawQueue}` : "Đang tạo phòng";
  } else if (isQueueing) {
    queue = rawQueue ? `Tìm trận · ${rawQueue}` : "Đang tìm trận";
  } else if (isChampSel) {
    queue = rawQueue ? `Chọn tướng · ${rawQueue}` : "Chọn tướng";
  } else {
    queue = rawQueue || GAME_STATUS_LABELS[gameStatus] || null;
  }

  const rank = rankLabel(detail);
  const startedAt = gameStatus === "inGame" || !gameStatus ? extractStartedAt(detail) : null;
  return {
    champion,
    championIcon,
    queue,
    rank,
    gameStatus,
    startedAt,
    gameId: detail.gameId || null,
    level: detail.level ? Number(detail.level) : null,
  };
}

// Returns true if the presence indicates "in an actual game" (not lobby/menu).
export function isInGame(detail) {
  if (!detail) return false;
  const status = detail.gameStatus;
  return status === "inGame";
}
