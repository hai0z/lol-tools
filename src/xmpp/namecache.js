import fs from "node:fs/promises";
import path from "node:path";
import { findRiotClientLockfile, readLockfile, RiotClientApi } from "../lcu.js";

// Cache file lives in project root.
const CACHE_PATH = path.resolve(process.cwd(), "namecache.json");

export class NameCache {
  constructor(logger = console) {
    this.logger = logger;
    this.map = new Map(); // puuid -> { gameName, tagLine, updatedAt }
  }

  async load() {
    try {
      const raw = await fs.readFile(CACHE_PATH, "utf8");
      const obj = JSON.parse(raw);
      for (const [k, v] of Object.entries(obj)) this.map.set(k, v);
      this.logger.log(`[namecache] loaded ${this.map.size} names from disk`);
    } catch (err) {
      if (err.code !== "ENOENT") this.logger.warn(`[namecache] load failed: ${err.message}`);
    }
  }

  async save() {
    const obj = Object.fromEntries(this.map);
    const tmp = CACHE_PATH + ".tmp";
    await fs.writeFile(tmp, JSON.stringify(obj, null, 2), "utf8");
    await fs.rename(tmp, CACHE_PATH);
  }

  get(puuid) {
    return this.map.get(puuid) || null;
  }

  label(puuid) {
    const e = this.get(puuid);
    if (!e) return puuid.slice(0, 8) + "...";
    return e.tagLine ? `${e.gameName}#${e.tagLine}` : e.gameName;
  }

  async refreshFromRiotClient() {
    const lockfilePath = await findRiotClientLockfile();
    if (!lockfilePath) {
      this.logger.warn(`[namecache] Riot Client not running — using existing cache (${this.map.size} entries)`);
      return false;
    }
    try {
      const lock = await readLockfile(lockfilePath);
      const api = new RiotClientApi({ port: lock.port, password: lock.password, logger: this.logger });
      const friends = await api.getFriends();
      const now = Date.now();
      let added = 0;
      for (const f of friends) {
        if (!f.puuid) continue;
        this.map.set(f.puuid, { gameName: f.game_name, tagLine: f.game_tag, updatedAt: now });
        added++;
      }
      await this.save();
      this.logger.log(`[namecache] refreshed ${added} entries from Riot Client`);
      return true;
    } catch (err) {
      this.logger.warn(`[namecache] refresh failed: ${err.message}`);
      return false;
    }
  }
}
