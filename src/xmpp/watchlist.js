import fs from "node:fs/promises";
import path from "node:path";

const WATCHLIST_PATH = path.resolve(process.cwd(), "watchlist.json");

// Returns a Set of normalised "name#tag" strings (lowercase, trimmed).
export async function loadWatchlist(logger = console) {
  try {
    const raw = await fs.readFile(WATCHLIST_PATH, "utf8");
    const obj = JSON.parse(raw);
    const list = Array.isArray(obj) ? obj : obj.watchlist || [];
    const set = new Set();
    for (const entry of list) {
      if (typeof entry !== "string") continue;
      const trimmed = entry.trim();
      if (!trimmed || trimmed.startsWith("_")) continue;
      set.add(trimmed.toLowerCase());
    }
    logger.log(`[watchlist] loaded ${set.size} entries`);
    return set;
  } catch (err) {
    if (err.code === "ENOENT") {
      logger.log(`[watchlist] no watchlist.json — detail noti disabled`);
    } else {
      logger.warn(`[watchlist] load failed: ${err.message}`);
    }
    return new Set();
  }
}

// Resolve a puuid -> "name#tag" via name cache, then check membership.
export function isWatched(puuid, nameCache, watchlistSet) {
  if (watchlistSet.size === 0) return false;
  const entry = nameCache.get(puuid);
  if (!entry) return false;
  const key = `${entry.gameName}#${entry.tagLine}`.toLowerCase();
  return watchlistSet.has(key);
}
