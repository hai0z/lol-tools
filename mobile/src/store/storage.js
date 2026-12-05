import AsyncStorage from "@react-native-async-storage/async-storage";

const KEYS = {
  WATCHLIST: "lol_mobile_watchlist_v1",
  NAMECACHE: "lol_mobile_namecache_v1",
  SETTINGS: "lol_mobile_settings_v1",
  SESSION: "lol_mobile_session_v1",
  CHATS: "lol_mobile_chats_v1",
};

export const DEFAULT_WATCHLIST = [
  "daongoclin#7375",
  "diệp thiếu dương#1005",
  "lucna#ying",
  "minor in d#ntm02",
  "mỳ tôm 3 miền#1111",
  "nocturnal animal#anima",
  "shin yuna#mochi",
  "vạn sự tùy viên#4444",
];

export const DEFAULT_SETTINGS = {
  themeId: "demacia",
  regionChamps: {},
  autoGuardOnPcPlay: true,
  hapticsEnabled: true,
  riotApiKey: "",
  riotPlatform: "vn2",
  notifyWorkerUrl: "",
  notifyWorkerSecret: "",
};

export async function loadWatchlist() {
  try {
    const raw = await AsyncStorage.getItem(KEYS.WATCHLIST);
    if (raw === null) {
      const seeded = new Set(DEFAULT_WATCHLIST);
      saveWatchlist(seeded);
      return seeded;
    }
    const arr = JSON.parse(raw);
    return new Set(Array.isArray(arr) ? arr.map((x) => String(x).toLowerCase()) : []);
  } catch {
    return new Set(DEFAULT_WATCHLIST);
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

export async function loadChatHistory() {
  try {
    const raw = await AsyncStorage.getItem(KEYS.CHATS);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

export async function saveChatHistory(threads) {
  try {
    if (!threads || typeof threads !== "object") return;
    // Keep 40 most recent conversations, up to 80 messages per thread
    const entries = Object.entries(threads)
      .filter(([, arr]) => Array.isArray(arr) && arr.length > 0)
      .map(([puuid, arr]) => [puuid, arr.slice(-80)])
      .sort((a, b) => (b[1][b[1].length - 1]?.ts || 0) - (a[1][a[1].length - 1]?.ts || 0))
      .slice(0, 40);
    await AsyncStorage.setItem(KEYS.CHATS, JSON.stringify(Object.fromEntries(entries)));
  } catch {}
}
