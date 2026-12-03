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
    this.internalById = {};
    this.version = null;
  }

  #rebuildReverse() {
    this.internalById = {};
    for (const [internal, id] of Object.entries(this.byInternalId || {})) {
      this.internalById[Number(id)] = internal;
    }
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
      this.#rebuildReverse();
      this.logger.log(`[champions] loaded ${Object.keys(this.map).length} from cache (v${this.version})`);
      return;
    }

    try {
      const fresh = await fetchLatestChampions();
      this.map = fresh.map;
      this.byInternalId = fresh.byInternalId;
      this.version = fresh.version;
      this.#rebuildReverse();
      await fs.writeFile(CACHE_PATH, JSON.stringify(fresh, null, 2), "utf8");
      this.logger.log(`[champions] fetched ${Object.keys(this.map).length} champions (v${this.version})`);
    } catch (err) {
      this.logger.warn(`[champions] fetch failed: ${err.message} — using stale cache`);
      if (cached) {
        this.map = cached.map;
        this.byInternalId = cached.byInternalId || {};
        this.version = cached.version;
        this.#rebuildReverse();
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
    const resolved = this.resolveInternal(internalName);
    return resolved ? this.byInternalId[resolved] || null : null;
  }

  // Resolve numeric id, rawChampionName ("game_character_displayname_MonkeyKing"),
  // internal key ("KaiSa"), or display name ("Wukong", "Lee Sin") -> DDragon internal key.
  resolveInternal(idOrName) {
    if (!idOrName) return null;
    const asNum = Number(idOrName);
    if (Number.isFinite(asNum) && asNum > 0) {
      return this.internalById[asNum] || null;
    }
    if (typeof idOrName !== "string") return null;
    let raw = idOrName.trim();
    if (!raw) return null;
    // Strip Live Client API prefix: "game_character_displayname_Vladimir" -> "Vladimir"
    raw = raw.replace(/^game_character_displayname_/i, "");
    if (this.byInternalId[raw]) return raw;

    // Case-insensitive & punctuation-stripped match against internal keys
    const norm = raw.toLowerCase().replace(/[^a-z0-9]/g, "");
    for (const internal of Object.keys(this.byInternalId || {})) {
      if (internal.toLowerCase() === raw.toLowerCase() || internal.toLowerCase() === norm) {
        return internal;
      }
    }
    // Match against English display names ("Wukong" -> "MonkeyKing", "K'Sante" -> "KSante")
    const targetLower = raw.toLowerCase();
    for (const [id, displayName] of Object.entries(this.map || {})) {
      if (
        displayName.toLowerCase() === targetLower ||
        displayName.toLowerCase().replace(/[^a-z0-9]/g, "") === norm
      ) {
        return this.internalById[Number(id)] || null;
      }
    }
    return null;
  }

  // Data Dragon square portrait URL for numeric championId or name
  iconUrl(idOrInternal) {
    if (!idOrInternal || !this.version) return null;
    const internal = this.resolveInternal(idOrInternal);
    if (!internal) return null;
    return `https://ddragon.leagueoflegends.com/cdn/${this.version}/img/champion/${internal}.png`;
  }

  // Data Dragon full-resolution Champion Splash Art URL (version-independent)
  splashUrl(idOrInternal) {
    if (!idOrInternal) return null;
    const internal = this.resolveInternal(idOrInternal);
    if (!internal) return null;
    return `https://ddragon.leagueoflegends.com/cdn/img/champion/splash/${internal}_0.jpg`;
  }

  // Data Dragon summoner profile icon URL
  profileIconUrl(iconId) {
    const id = Number(iconId);
    if (!Number.isFinite(id) || id < 0 || !this.version) return null;
    return `https://ddragon.leagueoflegends.com/cdn/${this.version}/img/profileicon/${id}.png`;
  }
}
