import AsyncStorage from "@react-native-async-storage/async-storage";

const STORAGE_KEY = "lol_tracker_champions_v1";
const CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const VERSIONS_URL = "https://ddragon.leagueoflegends.com/api/versions.json";

export class ChampionMap {
  constructor() {
    this.map = {};
    this.byInternalId = {};
    this.internalById = {};
    this.version = "15.23.1";
  }

  _rebuildReverse() {
    this.internalById = {};
    for (const [internal, id] of Object.entries(this.byInternalId || {})) {
      this.internalById[Number(id)] = internal;
    }
  }

  async load() {
    let cached = null;
    try {
      const raw = await AsyncStorage.getItem(STORAGE_KEY);
      if (raw) cached = JSON.parse(raw);
    } catch {}

    if (cached && Date.now() - (cached.fetchedAt || 0) < CACHE_TTL_MS && cached.byInternalId) {
      this.map = cached.map || {};
      this.byInternalId = cached.byInternalId || {};
      this.version = cached.version || this.version;
      this._rebuildReverse();
      return;
    }

    try {
      const versions = await fetch(VERSIONS_URL).then((r) => r.json());
      const version = Array.isArray(versions) && versions[0] ? versions[0] : this.version;
      const url = `https://ddragon.leagueoflegends.com/cdn/${version}/data/en_US/champion.json`;
      const data = await fetch(url).then((r) => r.json());
      const map = {};
      const byInternalId = {};
      for (const c of Object.values(data?.data || {})) {
        map[Number(c.key)] = c.name;
        byInternalId[c.id] = Number(c.key);
      }
      this.map = map;
      this.byInternalId = byInternalId;
      this.version = version;
      this._rebuildReverse();
      await AsyncStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ version, map, byInternalId, fetchedAt: Date.now() }),
      ).catch(() => {});
    } catch {
      if (cached) {
        this.map = cached.map || {};
        this.byInternalId = cached.byInternalId || {};
        this.version = cached.version || this.version;
        this._rebuildReverse();
      }
    }
  }

  name(id) {
    if (!id) return null;
    return this.map[Number(id)] || null;
  }

  idByInternalName(internalName) {
    const resolved = this.resolveInternal(internalName);
    return resolved ? this.byInternalId[resolved] || null : null;
  }

  resolveInternal(idOrName) {
    if (!idOrName) return null;
    const asNum = Number(idOrName);
    if (Number.isFinite(asNum) && asNum > 0) {
      return this.internalById[asNum] || null;
    }
    if (typeof idOrName !== "string") return null;
    const raw = idOrName.trim().replace(/^game_character_displayname_/i, "");
    if (!raw) return null;
    if (this.byInternalId[raw]) return raw;
    const norm = raw.toLowerCase().replace(/[^a-z0-9]/g, "");
    for (const internal of Object.keys(this.byInternalId || {})) {
      if (internal.toLowerCase() === raw.toLowerCase() || internal.toLowerCase() === norm) {
        return internal;
      }
    }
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

  iconUrl(idOrName) {
    const internal = this.resolveInternal(idOrName);
    if (!internal || !this.version) return null;
    return `https://ddragon.leagueoflegends.com/cdn/${this.version}/img/champion/${internal}.png`;
  }

  splashUrl(idOrName) {
    const internal = this.resolveInternal(idOrName);
    if (!internal) return null;
    return `https://ddragon.leagueoflegends.com/cdn/img/champion/splash/${internal}_0.jpg`;
  }

  profileIconUrl(iconId) {
    const id = Number(iconId);
    if (!Number.isFinite(id) || id <= 0 || !this.version) return null;
    return `https://ddragon.leagueoflegends.com/cdn/${this.version}/img/profileicon/${id}.png`;
  }

  itemIconUrl(itemId) {
    const id = Number(itemId);
    if (!Number.isFinite(id) || id <= 0 || !this.version) return null;
    return `https://ddragon.leagueoflegends.com/cdn/${this.version}/img/item/${id}.png`;
  }

  spellIconUrl(spellId) {
    const SPELL_KEYS = {
      1: "SummonerBoost",
      3: "SummonerExhaust",
      4: "SummonerFlash",
      6: "SummonerHaste",
      7: "SummonerHeal",
      11: "SummonerSmite",
      12: "SummonerTeleport",
      14: "SummonerDot",
      21: "SummonerBarrier",
      32: "SummonerSnowball",
      39: "SummonerSnowURFSnowball_Mark",
      2201: "SummonerCherryHold",
      2202: "SummonerCherryFlash",
    };
    const key = SPELL_KEYS[Number(spellId)];
    if (!key || !this.version) return null;
    return `https://ddragon.leagueoflegends.com/cdn/${this.version}/img/spell/${key}.png`;
  }
}
