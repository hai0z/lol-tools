import fs from "node:fs/promises";
import path from "node:path";

const CACHE_PATH = path.resolve(process.cwd(), "champion-tier.json");
const CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 1 day (champion meta changes more often than item data)
const API_URL = "https://data.v2.iesdev.com/api/v1/query_objects/prod/lol/aram_mayhem_champions";

// Blitz tier scale: 1 = S (best), 2 = A, 3 = B, 4 = C, 5 = D (worst)
const TIER_LABEL = { 1: "S", 2: "A", 3: "B", 4: "C", 5: "D" };
const TIER_EMOJI = { 1: "🟢", 2: "🟡", 3: "🟠", 4: "🟤", 5: "🔴" };

export class ChampionTierList {
  constructor(logger = console) {
    this.logger = logger;
    this.byChampId = new Map(); // numericId -> { tier, winRate, pickRate, games }
  }

  async load() {
    let cached = null;
    try {
      const raw = await fs.readFile(CACHE_PATH, "utf8");
      cached = JSON.parse(raw);
    } catch (err) {
      if (err.code !== "ENOENT") this.logger.warn(`[tierlist] cache read fail: ${err.message}`);
    }

    const isFresh = cached && Date.now() - (cached.fetchedAt || 0) < CACHE_TTL_MS;
    if (isFresh) {
      for (const [id, v] of Object.entries(cached.data)) this.byChampId.set(Number(id), v);
      this.logger.log(`[tierlist] loaded ${this.byChampId.size} from cache`);
      return;
    }

    try {
      const res = await fetch(API_URL);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const j = await res.json();
      const data = {};
      for (const c of j.data) {
        data[c.champion_id] = {
          tier: c.stats.tier,
          winRate: c.stats.win_rate,
          pickRate: c.stats.pick_rate,
          games: c.stats.num_games,
        };
        this.byChampId.set(Number(c.champion_id), data[c.champion_id]);
      }
      await fs.writeFile(CACHE_PATH, JSON.stringify({ fetchedAt: Date.now(), data }, null, 2), "utf8");
      this.logger.log(`[tierlist] fetched ${this.byChampId.size} champions`);
    } catch (err) {
      this.logger.warn(`[tierlist] fetch failed: ${err.message} — using stale cache`);
      if (cached) for (const [id, v] of Object.entries(cached.data)) this.byChampId.set(Number(id), v);
    }
  }

  get(champId) {
    return this.byChampId.get(Number(champId)) || null;
  }

  tierLabel(tier) {
    return TIER_LABEL[tier] || "?";
  }

  tierEmoji(tier) {
    return TIER_EMOJI[tier] || "⚪";
  }

  // Format a list of champion ids ranked by tier (best first)
  // Returns array of { id, name, tier, tierLabel, winRate }, sorted.
  rank(champIds, championMap) {
    const arr = champIds
      .map((id) => {
        const stats = this.get(id);
        return {
          id,
          name: championMap.name(id) || `Champion ${id}`,
          tier: stats?.tier || 99,
          tierLabel: stats ? this.tierLabel(stats.tier) : "?",
          tierEmoji: stats ? this.tierEmoji(stats.tier) : "⚪",
          winRate: stats?.winRate || 0,
          games: stats?.games || 0,
        };
      })
      .sort((a, b) => {
        // tier ascending (1 = best); within same tier, winRate descending
        if (a.tier !== b.tier) return a.tier - b.tier;
        return b.winRate - a.winRate;
      });
    return arr;
  }
}
