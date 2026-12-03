import fs from "node:fs/promises";
import path from "node:path";
import { findRiotClientLockfile, readLockfile, RiotClientApi } from "../lcu.js";
import { findLoLClientLockfile, readLoLLockfile, LeagueClient } from "./league-client.js";

// Cache file lives in active data directory (project root in dev, %APPDATA%\lol-tracker in .exe).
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
    if (!e || !e.gameName) return puuid.slice(0, 8) + "...";
    return e.tagLine ? `${e.gameName}#${e.tagLine}` : e.gameName;
  }

  async mergeEntries(entries = []) {
    const now = Date.now();
    let updated = 0;
    for (const item of entries) {
      if (!item?.puuid || !item?.gameName) continue;
      const prev = this.map.get(item.puuid);
      const nextIcon =
        Number.isFinite(Number(item.iconId)) && Number(item.iconId) > 0
          ? Number(item.iconId)
          : prev?.iconId ?? null;
      const nextTag = item.tagLine || prev?.tagLine || "";
      if (
        !prev ||
        prev.gameName !== item.gameName ||
        prev.tagLine !== nextTag ||
        prev.iconId !== nextIcon
      ) {
        this.map.set(item.puuid, {
          gameName: item.gameName,
          tagLine: nextTag,
          iconId: nextIcon,
          updatedAt: now,
        });
        updated++;
      }
    }
    if (updated > 0) {
      try { await this.save(); } catch {}
      this.logger.log(`[namecache] merged ${updated} entries (total=${this.map.size})`);
    }
    return updated;
  }

  setIcon(puuid, iconId) {
    const id = Number(iconId);
    if (!puuid || !Number.isFinite(id) || id <= 0) return false;
    const prev = this.map.get(puuid);
    if (!prev || prev.iconId === id) return false;
    prev.iconId = id;
    prev.updatedAt = Date.now();
    if (!this._saveTimer) {
      this._saveTimer = setTimeout(() => {
        this._saveTimer = null;
        this.save().catch(() => {});
      }, 4000);
    }
    return true;
  }

  async refreshFromRiotClient() {
    let anyOk = false;

    // 1. Try LoL Client (LCU) /lol-chat/v1/friends FIRST because it includes real Summoner `icon` IDs for all friends!
    try {
      const lolLock = await findLoLClientLockfile();
      if (lolLock) {
        const lock = await readLoLLockfile(lolLock);
        const lcu = new LeagueClient({ port: lock.port, password: lock.password, logger: this.logger });
        const friends = await lcu.get("/lol-chat/v1/friends");
        const normalized = (friends || [])
          .filter((f) => f?.puuid && (f?.gameName || f?.name))
          .map((f) => ({
            puuid: f.puuid,
            gameName: f.gameName || f.name,
            tagLine: f.gameTag || "",
            iconId: Number(f.icon) > 0 ? Number(f.icon) : null,
          }));
        // Also capture the logged-in user's own Summoner Name + Profile Icon
        try {
          const me = await lcu.get("/lol-chat/v1/me");
          if (me?.puuid && (me?.gameName || me?.name)) {
            normalized.push({
              puuid: me.puuid,
              gameName: me.gameName || me.name,
              tagLine: me.gameTag || "",
              iconId: Number(me.icon) > 0 ? Number(me.icon) : null,
            });
          }
        } catch {}
        if (normalized.length > 0) {
          await this.mergeEntries(normalized);
          this.logger.log(`[namecache] refreshed ${normalized.length} entries + avatars from LoL Client`);
          anyOk = true;
        }
      }
    } catch (err) {
      this.logger.warn(`[namecache] LCU refresh failed: ${err.message}`);
    }

    // 2. Also check Riot Client local chat API if LCU wasn't open
    if (!anyOk) {
      const lockfilePath = await findRiotClientLockfile();
      if (lockfilePath) {
        try {
          const lock = await readLockfile(lockfilePath);
          const api = new RiotClientApi({ port: lock.port, password: lock.password, logger: this.logger });
          const friends = await api.getFriends();
          const normalized = (friends || [])
            .filter((f) => f?.puuid && f?.game_name)
            .map((f) => ({
              puuid: f.puuid,
              gameName: f.game_name,
              tagLine: f.game_tag || "",
              iconId: Number(f.icon) > 0 ? Number(f.icon) : null,
            }));
          if (normalized.length > 0) {
            await this.mergeEntries(normalized);
            this.logger.log(`[namecache] refreshed ${normalized.length} entries from Riot Client`);
            anyOk = true;
          }
        } catch (err) {
          this.logger.warn(`[namecache] Riot Client refresh failed: ${err.message}`);
        }
      }
    }

    if (!anyOk) {
      this.logger.warn(`[namecache] local clients unavailable — using existing cache (${this.map.size} entries)`);
    }
    return anyOk;
  }
}
