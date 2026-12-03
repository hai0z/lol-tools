export const QUEUE_LABELS = {
  400: "Đấu Thường",
  420: "Rank Đơn/Đôi",
  430: "Chọn Ẩn",
  440: "Rank Linh Hoạt",
  450: "ARAM",
  480: "Đấu Nhanh",
  490: "Đấu Nhanh",
  700: "Clash",
  720: "ARAM Clash",
  830: "Đấu Máy",
  840: "Đấu Máy",
  850: "Đấu Máy",
  870: "Đấu Máy",
  880: "Đấu Máy",
  890: "Đấu Máy",
  900: "URF",
  1020: "Một Cho Tất Cả",
  1090: "TFT Thường",
  1100: "TFT Rank",
  1130: "TFT Xúc Xắc",
  1160: "TFT Cặp Đôi",
  1300: "Đột Kích Nhà Chính",
  1400: "Sách Phép",
  1700: "Võ Đài",
  1810: "Hiểm Họa Đổ Bộ",
  1820: "Hiểm Họa Đổ Bộ",
  1830: "Hiểm Họa Đổ Bộ",
  1840: "Hiểm Họa Đổ Bộ",
  1900: "URF",
  2300: "ARAM Hỗn Loạn",
  2400: "ARAM Hỗn Loạn",
  3270: "ARAM Hỗn Loạn",
  6000: "Hỗn Chiến",
  6100: "TFT Tái Hiện",
};

const QUEUE_TYPE_LABELS = {
  RANKED_SOLO_5x5: "Rank Đơn/Đôi",
  RANKED_FLEX_SR: "Rank Linh Hoạt",
  NORMAL: "Đấu Thường",
  NORMAL_DRAFT: "Đấu Thường",
  QUICKPLAY: "Đấu Nhanh",
  SWIFTPLAY: "Đấu Nhanh",
  ARAM_UNRANKED_5x5: "ARAM",
  ARAM: "ARAM",
  KIWI: "ARAM Hỗn Loạn",
  CHERRY: "Võ Đài",
  ARENA: "Võ Đài",
  URF: "URF",
  TFT: "TFT",
  NORMAL_TFT: "TFT Thường",
  TFT_NORMAL: "TFT Thường",
  RANKED_TFT: "TFT Rank",
  TFT_RANKED: "TFT Rank",
  RANKED_TFT_TURBO: "TFT Xúc Xắc",
  RANKED_TFT_DOUBLE_UP: "TFT Cặp Đôi",
  CUSTOM: "Tùy Chọn",
  PRACTICETOOL: "Phòng Tập",
  CLASSIC: "Summoner's Rift",
  BRAWL: "Hỗn Chiến",
};

const GAME_STATUS_LABELS = {
  championSelect: "Đang chọn tướng",
  inQueue: "Đang tìm trận",
  inGame: "Đang trong trận",
  spectating: "Đang xem",
  outOfGame: null,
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
  return n < 1e12 ? n * 1000 : n;
}

export function rankLabel(detail) {
  if (!detail) return null;
  const tier = detail.rankedLeagueTier;
  const div = detail.rankedLeagueDivision;
  if (!tier || tier === "NONE" || tier === "") return null;
  const pretty = tier.charAt(0) + tier.slice(1).toLowerCase();
  if (["MASTER", "GRANDMASTER", "CHALLENGER"].includes(tier)) return pretty;
  return div ? `${pretty} ${div}` : pretty;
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

export function summarizePresence(detail, championMap) {
  if (!detail) return null;
  const gameStatus = detail.gameStatus || null;
  const isOutOfGame = gameStatus === "outOfGame";
  const isHosting = typeof gameStatus === "string" && gameStatus.startsWith("hosting_");
  const isQueueing = gameStatus === "inQueue";
  const isChampSel = gameStatus === "championSelect";

  const champion = !isOutOfGame && !isHosting && !isQueueing ? resolveChampion(detail, championMap) : null;
  const champLookup = detail.championId || detail.skinname || detail.championName || champion;
  const championIcon = champion ? championMap?.iconUrl?.(champLookup) || null : null;
  const championSplash = champion ? championMap?.splashUrl?.(champLookup) || null : null;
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
    queue = rawQueue ? `Chọn tướng · ${rawQueue}` : "Đang chọn tướng";
  } else {
    queue = rawQueue || GAME_STATUS_LABELS[gameStatus] || null;
  }

  const rank = rankLabel(detail);
  const startedAt = gameStatus === "inGame" || !gameStatus ? extractStartedAt(detail) : null;

  return {
    champion,
    championIcon,
    championSplash,
    queue,
    rank,
    gameStatus,
    startedAt,
    gameId: detail.gameId || null,
    level: detail.level ? Number(detail.level) : null,
  };
}

export function isInGame(detail) {
  return detail?.gameStatus === "inGame";
}

export function formatDuration(ms) {
  const totalMin = Math.max(0, Math.floor(ms / 60000));
  if (totalMin < 60) return `${totalMin}p`;
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return m ? `${h}h${m}` : `${h}h`;
}

export function summarizeIngameQueues(ingameFriends) {
  if (!ingameFriends.length) return "Chưa có ai trong trận";
  const counts = new Map();
  for (const f of ingameFriends) {
    let q = (f.summary?.queue || "").trim();
    if (!q) q = "Đang đánh";
    else if (/aram/i.test(q)) q = "ARAM";
    else if (/đơn|đôi|solo|duo/i.test(q)) q = "Rank";
    else if (/linh hoạt|flex/i.test(q)) q = "Flex";
    else if (/tft/i.test(q)) q = "TFT";
    else if (/võ đài|arena/i.test(q)) q = "Võ Đài";
    else if (/thường|nhanh|normal|swift/i.test(q)) q = "Thường";
    counts.set(q, (counts.get(q) || 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 2)
    .map(([name, n]) => `${n} ${name}`)
    .join(" · ");
}
