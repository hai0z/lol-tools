import fs from "node:fs/promises";
import path from "node:path";

const CACHE_PATH = path.resolve(process.cwd(), "augments.json");
const CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const CHERRY_URL =
  "https://raw.communitydragon.org/latest/plugins/rcp-be-lol-game-data/global/vi_vn/v1/cherry-augments.json";

const RARITY_LABEL = {
  kBronze: "🟫 Bronze",
  kSilver: "⚪ Silver",
  kGold: "🟡 Gold",
  kPrismatic: "🟣 Prismatic",
  kEventChoice: "🎁 Event",
};

async function fetchCherryAugments() {
  const res = await fetch(CHERRY_URL);
  if (!res.ok) throw new Error(`cherry-augments fetch ${res.status}`);
  const arr = await res.json();
  return arr;
}

export class AugmentDb {
  constructor(logger = console) {
    this.logger = logger;
    this.byId = new Map();
  }

  async load() {
    let cached = null;
    try {
      const raw = await fs.readFile(CACHE_PATH, "utf8");
      cached = JSON.parse(raw);
    } catch (err) {
      if (err.code !== "ENOENT") this.logger.warn(`[augments] cache read fail: ${err.message}`);
    }

    const isFresh = cached && Date.now() - (cached.fetchedAt || 0) < CACHE_TTL_MS;
    if (isFresh) {
      for (const a of cached.data) this.byId.set(a.id, a);
      this.logger.log(`[augments] loaded ${this.byId.size} from cache`);
      return;
    }

    try {
      const arr = await fetchCherryAugments();
      for (const a of arr) this.byId.set(a.id, a);
      const payload = { fetchedAt: Date.now(), data: arr };
      await fs.writeFile(CACHE_PATH, JSON.stringify(payload, null, 2), "utf8");
      this.logger.log(`[augments] fetched ${this.byId.size} augments (vi_vn)`);
    } catch (err) {
      this.logger.warn(`[augments] fetch failed: ${err.message} — using stale cache`);
      if (cached) for (const a of cached.data) this.byId.set(a.id, a);
    }
  }

  get(id) {
    return this.byId.get(Number(id)) || null;
  }

  name(id) {
    return this.get(id)?.nameTRA || `Augment #${id}`;
  }

  rarityLabel(id) {
    const a = this.get(id);
    return a ? (RARITY_LABEL[a.rarity] || a.rarity) : "?";
  }
}

// Fetch per-champion augment stats from Blitz (community-maintained, anonymous).
// Returns top N augments sorted by win rate, with min_games filter.
export async function fetchChampionAugmentStats(championId, { topN = 10, minGames = 100 } = {}) {
  const url = `https://data.v2.iesdev.com/api/v1/query_objects/prod/lol/aram_mayhem_champion?champion_id=${championId}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`champion augments fetch ${res.status}`);
  const json = await res.json();
  const champData = json.data?.[0]?.data;
  if (!champData) return [];
  const augs = champData.augments || {};
  const arr = Object.entries(augs)
    .filter(([_, s]) => s.num_games >= minGames)
    .map(([id, s]) => ({
      id: Number(id),
      winRate: s.win_rate,
      pickRate: s.pick_rate,
      tier: s.tier,
      games: s.num_games,
    }))
    .sort((a, b) => b.winRate - a.winRate)
    .slice(0, topN);
  return arr;
}
