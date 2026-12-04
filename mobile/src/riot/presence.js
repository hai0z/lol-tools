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

const VALID_ACTIVE_STATES = new Set(["chat", "away", "dnd", "mobile"]);

// Resolves ANY Riot XMPP presence stanza (LoL PC, TFT Mobile, Valorant, Wild Rift, LoR,
// Riot Client, Riot Mobile) into a unified activity object with priority so LoL always
// wins when a friend is logged into multiple Riot clients simultaneously.
export function resolvePresenceActivity(p, championMap) {
  if (!p || p.type === "unavailable") {
    return { online: false, priority: 0, product: null, state: null, detail: null, summary: null };
  }

  const games = p.games || (p.lol ? { league_of_legends: p.lol } : {});
  const fallbackShow = VALID_ACTIVE_STATES.has(p.show) ? p.show : null;

  // 1. League of Legends PC / TFT (inside <league_of_legends> or <tft>)
  const lol = games.league_of_legends || games.tft || null;
  if (lol) {
    const rawSt = lol.state || fallbackShow || "chat";
    if (rawSt !== "offline" && VALID_ACTIVE_STATES.has(rawSt)) {
      const detail = lol.detail || null;
      const summary = summarizePresence(detail, championMap);
      const isTftMobile =
        Boolean(games.tft && !games.league_of_legends) ||
        rawSt === "mobile" ||
        String(detail?.product || "").toLowerCase() === "tft";
      const inMatch = rawSt === "dnd" || isInGame(detail);
      const effectiveState = inMatch ? "dnd" : rawSt === "mobile" ? "mobile" : rawSt;

      const finalSummary = summary
        ? {
            ...summary,
            queue:
              summary.queue ||
              (isTftMobile ? (inMatch ? "TFT Mobile" : "TFT Mobile · Đang online") : null),
          }
        : isTftMobile
          ? { queue: "TFT Mobile", gameStatus: inMatch ? "inGame" : "outOfGame" }
          : null;

      return {
        online: true,
        priority: inMatch ? 6 : isTftMobile ? 4 : 5,
        product: isTftMobile ? "tft_mobile" : "lol",
        productLabel: isTftMobile ? "TFT Mobile" : "League of Legends",
        state: effectiveState,
        detail,
        summary: finalSummary,
      };
    }
  }

  // 2. Other Riot Games (Valorant, Wild Rift / Tốc Chiến, Legends of Runeterra)
  const otherGames = [
    { tag: "valorant", product: "valorant", label: "Valorant" },
    { tag: "wild_rift", product: "wild_rift", label: "Tốc Chiến" },
    { tag: "bacon", product: "lor", label: "Runeterra" },
  ];
  for (const g of otherGames) {
    const entry = games[g.tag];
    if (!entry) continue;
    const rawSt = entry.state || fallbackShow || "chat";
    if (rawSt === "offline") continue;
    const state = VALID_ACTIVE_STATES.has(rawSt) ? rawSt : "chat";
    const inMatch = state === "dnd";
    return {
      online: true,
      priority: inMatch ? 4.5 : 3.5,
      product: g.product,
      productLabel: g.label,
      state,
      detail: entry.detail || null,
      summary: {
        champion: null,
        championIcon: null,
        championSplash: null,
        queue: inMatch ? `Đang chơi · ${g.label}` : `${g.label} · Ngoài sảnh`,
        rank: null,
        gameStatus: inMatch ? "inGame" : "outOfGame",
        startedAt: extractStartedAt(entry.detail),
        gameId: null,
        level: null,
      },
    };
  }

  // 3. Riot Client (PC Launcher: <keystone>)
  if (games.keystone) {
    const rawSt = games.keystone.state || fallbackShow || "chat";
    if (rawSt !== "offline") {
      const state = rawSt === "away" ? "away" : "chat";
      return {
        online: true,
        priority: 2,
        product: "riot_client",
        productLabel: "Riot Client",
        state,
        detail: games.keystone.detail || null,
        summary: {
          champion: null,
          championIcon: null,
          championSplash: null,
          queue: state === "away" ? "Riot Client · AFK" : "Đang mở Riot Client",
          rank: null,
          gameStatus: "outOfGame",
          startedAt: null,
          gameId: null,
          level: null,
        },
      };
    }
  }

  // 4. Riot Mobile (<riot_mobile> or bare <show>mobile</show>)
  if (games.riot_mobile || fallbackShow === "mobile") {
    const rawSt = games.riot_mobile?.state || fallbackShow || "mobile";
    if (rawSt !== "offline") {
      return {
        online: true,
        priority: 1,
        product: "riot_mobile",
        productLabel: "Riot Mobile",
        state: "mobile",
        detail: games.riot_mobile?.detail || null,
        summary: {
          champion: null,
          championIcon: null,
          championSplash: null,
          queue: "Đang online · Riot Mobile",
          rank: null,
          gameStatus: "outOfGame",
          startedAt: null,
          gameId: null,
          level: null,
        },
      };
    }
  }

  // 5. Fallback bare XMPP available presence with <show>chat/away/dnd</show>
  if (fallbackShow) {
    return {
      online: true,
      priority: 1,
      product: "riot_client",
      productLabel: "Riot Client",
      state: fallbackShow,
      detail: null,
      summary: {
        champion: null,
        championIcon: null,
        championSplash: null,
        queue: "Đang mở Riot Client",
        rank: null,
        gameStatus: "outOfGame",
        startedAt: null,
        gameId: null,
        level: null,
      },
    };
  }

  return { online: false, priority: 0, product: null, state: null, detail: null, summary: null };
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
    else if (/valorant/i.test(q)) q = "Valorant";
    else if (/tốc chiến/i.test(q)) q = "Tốc Chiến";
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
