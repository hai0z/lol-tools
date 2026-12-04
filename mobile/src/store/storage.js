import AsyncStorage from "@react-native-async-storage/async-storage";

const KEYS = {
  WATCHLIST: "lol_mobile_watchlist_v1",
  NAMECACHE: "lol_mobile_namecache_v1",
  SETTINGS: "lol_mobile_settings_v1",
  SESSION: "lol_mobile_session_v1",
};

export const DEFAULT_SETTINGS = {
  themeId: "demacia",
  regionChamps: {},
  autoGuardOnPcPlay: true,
  hapticsEnabled: true,
};

export async function loadWatchlist() {
  try {
    const raw = await AsyncStorage.getItem(KEYS.WATCHLIST);
    const arr = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(arr) ? arr.map((x) => String(x).toLowerCase()) : []);
  } catch {
    return new Set();
  }
}

export async function saveWatchlist(set) {
  try {
    await AsyncStorage.setItem(KEYS.WATCHLIST, JSON.stringify([...set]));
  } catch {}
}

export async function loadNameCache() {
  try {
    const raw = await AsyncStorage.getItem(KEYS.NAMECACHE);
    const obj = raw ? JSON.parse(raw) : {};
    return new Map(Object.entries(obj || {}));
  } catch {
    return new Map();
  }
}

export async function saveNameCache(map) {
  try {
    await AsyncStorage.setItem(KEYS.NAMECACHE, JSON.stringify(Object.fromEntries(map)));
  } catch {}
}

export async function loadSettings() {
  try {
    const raw = await AsyncStorage.getItem(KEYS.SETTINGS);
    return { ...DEFAULT_SETTINGS, ...(raw ? JSON.parse(raw) : {}) };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export async function saveSettings(settings) {
  try {
    await AsyncStorage.setItem(KEYS.SETTINGS, JSON.stringify(settings));
  } catch {}
}

export async function loadSessionTokens() {
  try {
    const raw = await AsyncStorage.getItem(KEYS.SESSION);
    if (!raw) return null;
    const obj = JSON.parse(raw);
    if (!obj?.access_token) return null;
    return obj;
  } catch {
    return null;
  }
}

export async function saveSessionTokens(session) {
  try {
    if (!session?.access_token) return;
    await AsyncStorage.setItem(KEYS.SESSION, JSON.stringify(session));
  } catch {}
}

export async function clearSessionTokens() {
  try {
    await AsyncStorage.removeItem(KEYS.SESSION);
  } catch {}
}
