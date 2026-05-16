import fs from "node:fs/promises";
import path from "node:path";

const CACHE_PATH = path.resolve(process.cwd(), "items.json");
const CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

const VERSIONS_URL = "https://ddragon.leagueoflegends.com/api/versions.json";

const LOCALE = "vi_VN";

async function fetchLatestItems() {
  const v = await fetch(VERSIONS_URL).then((r) => r.json());
  const version = v[0];
  const url = `https://ddragon.leagueoflegends.com/cdn/${version}/data/${LOCALE}/item.json`;
  const data = await fetch(url).then((r) => r.json());
  const map = {};
  for (const [id, item] of Object.entries(data.data)) {
    map[Number(id)] = item.name;
  }
  return { version, map, locale: LOCALE, fetchedAt: Date.now() };
}

export class ItemMap {
  constructor(logger = console) {
    this.logger = logger;
    this.map = {};
    this.version = null;
  }

  async load() {
    let cached = null;
    try {
      const raw = await fs.readFile(CACHE_PATH, "utf8");
      cached = JSON.parse(raw);
    } catch (err) {
      if (err.code !== "ENOENT") this.logger.warn(`[items] cache read fail: ${err.message}`);
    }

    const isFresh = cached && Date.now() - (cached.fetchedAt || 0) < CACHE_TTL_MS;
    if (isFresh) {
      this.map = cached.map;
      this.version = cached.version;
      this.logger.log(`[items] loaded ${Object.keys(this.map).length} from cache (v${this.version})`);
      return;
    }

    try {
      const fresh = await fetchLatestItems();
      this.map = fresh.map;
      this.version = fresh.version;
      await fs.writeFile(CACHE_PATH, JSON.stringify(fresh, null, 2), "utf8");
      this.logger.log(`[items] fetched ${Object.keys(this.map).length} items (v${this.version})`);
    } catch (err) {
      this.logger.warn(`[items] fetch failed: ${err.message} — using stale cache`);
      if (cached) {
        this.map = cached.map;
        this.version = cached.version;
      }
    }
  }

  name(id) {
    if (!id) return null;
    return this.map[Number(id)] || `Item #${id}`;
  }
}
