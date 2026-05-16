// Map queueId -> human-friendly queue label.
// Source: Riot's queues.json + community wikis. Only common ones included.
export const QUEUE_LABELS = {
  400: "Normal Draft",
  420: "Ranked Solo/Duo",
  430: "Normal Blind",
  440: "Ranked Flex",
  450: "ARAM",
  490: "Quickplay",
  700: "Clash",
  720: "ARAM Clash",
  830: "Co-op vs AI Intro",
  840: "Co-op vs AI Beginner",
  850: "Co-op vs AI Intermediate",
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
  6000: "Brawl",
  6100: "TFT Set Revival",
};

const TIER_RANK = {
  IRON: 1, BRONZE: 2, SILVER: 3, GOLD: 4, PLATINUM: 5,
  EMERALD: 6, DIAMOND: 7, MASTER: 8, GRANDMASTER: 9, CHALLENGER: 10,
};

export function queueLabel(queueId) {
  const id = Number(queueId);
  return QUEUE_LABELS[id] || (queueId ? `Queue ${queueId}` : null);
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

// Returns a structured summary or null if not enough data.
export function summarizePresence(detail, championMap) {
  if (!detail) return null;
  const champion = championMap?.name(detail.championId) || null;
  const queue = queueLabel(detail.queueId || detail.gameQueueType);
  const rank = rankLabel(detail);
  const gameStatus = detail.gameStatus || null;
  return {
    champion,
    queue,
    rank,
    gameStatus,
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
