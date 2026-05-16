import fs from "node:fs/promises";
import path from "node:path";

const CACHE_PATH = path.resolve(process.cwd(), "champions.json");
const CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 1 week

const VERSIONS_URL = "https://ddragon.leagueoflegends.com/api/versions.json";

async function fetchLatestChampions() {
  const v = await fetch(VERSIONS_URL).then((r) => r.json());
  const version = v[0];
  const url = `https://ddragon.leagueoflegends.com/cdn/${version}/data/en_US/champion.json`;
  const data = await fetch(url).then((r) => r.json());
  const map = {};
  // also store the internal id ("Jhin") to numeric key map for reverse lookup
  const byInternalId = {};
  for (const c of Object.values(data.data)) {
    map[Number(c.key)] = c.name;
    byInternalId[c.id] = Number(c.key);
  }
  return { version, map, byInternalId, fetchedAt: Date.now() };
}

export class ChampionMap {
  constructor(logger = console) {
    this.logger = logger;
    this.map = {};
    this.byInternalId = {};
    this.version = null;
  }

  async load() {
    let cached = null;
    try {
      const raw = await fs.readFile(CACHE_PATH, "utf8");
      cached = JSON.parse(raw);
    } catch (err) {
      if (err.code !== "ENOENT") this.logger.warn(`[champions] cache read fail: ${err.message}`);
    }

    const isFresh = cached && Date.now() - (cached.fetchedAt || 0) < CACHE_TTL_MS && cached.byInternalId;
    if (isFresh) {
      this.map = cached.map;
      this.byInternalId = cached.byInternalId;
      this.version = cached.version;
      this.logger.log(`[champions] loaded ${Object.keys(this.map).length} from cache (v${this.version})`);
      return;
    }

    try {
      const fresh = await fetchLatestChampions();
      this.map = fresh.map;
      this.byInternalId = fresh.byInternalId;
      this.version = fresh.version;
      await fs.writeFile(CACHE_PATH, JSON.stringify(fresh, null, 2), "utf8");
      this.logger.log(`[champions] fetched ${Object.keys(this.map).length} champions (v${this.version})`);
    } catch (err) {
      this.logger.warn(`[champions] fetch failed: ${err.message} — using stale cache`);
      if (cached) {
        this.map = cached.map;
        this.byInternalId = cached.byInternalId || {};
        this.version = cached.version;
      }
    }
  }

  name(id) {
    if (!id) return null;
    return this.map[Number(id)] || `Champion #${id}`;
  }

  // Reverse: "Jhin" -> 202
  idByInternalName(internalName) {
    if (!internalName) return null;
    return this.byInternalId[internalName] || null;
  }
}
