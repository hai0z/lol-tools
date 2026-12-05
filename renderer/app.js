// Renderer entry point. Wires UI to the IPC bridge exposed by preload.js.
// All tabs share the `state` object; each tab module renders its slice.

import { initDashboard, renderDashboard } from "./tabs/dashboard.js";
import { initFriends, renderFriends } from "./tabs/friends.js";
import { initMatches, renderMatches } from "./tabs/matches.js";
import { initRivals, renderRivals } from "./tabs/rivals.js";
import { initScout, renderScout } from "./tabs/scout.js";
import { initDeceive, renderDeceive } from "./tabs/deceive.js";
import { initSettings, renderSettings } from "./tabs/settings.js";
import { initNotifications, renderNotifications } from "./tabs/notifications.js";
import { applyChampionDynamicTheme, clearChampionDynamicTheme } from "./champ-theme.js";

const api = window.tracker;
const statusEl = document.getElementById("status");
const statusDot = document.getElementById("status-dot");
const logEl = document.getElementById("tool-log-last");
const headerLoginBtn = document.getElementById("header-riot-login");
const authBanner = document.getElementById("auth-banner");
const authBannerText = document.getElementById("auth-banner-text");
const bannerLoginBtn = document.getElementById("banner-riot-login");
const pageTitleEl = document.getElementById("page-title");
const pageSubtitleEl = document.getElementById("page-subtitle");
const sidebarOnlineBadge = document.getElementById("sidebar-online-badge");
const sidebarScoutBadge = document.getElementById("sidebar-scout-badge");
const sidebarRivalsBadge = document.getElementById("sidebar-rivals-badge");
const sidebarDeceiveBadge = document.getElementById("sidebar-deceive-badge");
const sidebarAccountName = document.getElementById("sidebar-account-name");
const sidebarAccountSub = document.getElementById("sidebar-account-sub");
const topbarDeceivePill = document.getElementById("topbar-deceive-pill");
const topbarDeceiveText = document.getElementById("topbar-deceive-text");
const topbarTeamSide = document.getElementById("topbar-team-side");
const topbarTeamSideText = document.getElementById("topbar-team-side-text");
const topbarThemeBtn = document.getElementById("topbar-theme-btn");
const topbarThemeLabel = document.getElementById("topbar-theme-label");
const topbarLaunchGameBtn = document.getElementById("topbar-launch-game");
const topbarLaunchGameText = document.getElementById("topbar-launch-game-text");
const brandThemeSub = document.getElementById("brand-theme-sub");

export function champSplashUrl(key) {
  return `https://ddragon.leagueoflegends.com/cdn/img/champion/splash/${key}_0.jpg`;
}

export function champLoadingUrl(key) {
  return `https://ddragon.leagueoflegends.com/cdn/img/champion/loading/${key}_0.jpg`;
}

export const THEMES = [
  {
    id: "demacia",
    name: "Demacia",
    subtitle: "Xanh Lam Hoàng Gia · Vàng Vương Miện",
    swatches: ["#0d193d", "#3d82ff", "#f2cf5b"],
    splash: champSplashUrl("Lux"),
    champions: [
      { key: "Lux", name: "Lux" },
      { key: "Garen", name: "Garen" },
      { key: "JarvanIV", name: "Jarvan IV" },
      { key: "Sylas", name: "Sylas" },
      { key: "Vayne", name: "Vayne" },
      { key: "Fiora", name: "Fiora" },
      { key: "Galio", name: "Galio" },
      { key: "Kayle", name: "Kayle" },
      { key: "Morgana", name: "Morgana" },
      { key: "Lucian", name: "Lucian" },
    ],
  },
  {
    id: "freljord",
    name: "Freljord",
    subtitle: "Băng Chân Chính · Bạch Tuyết",
    swatches: ["#0f1d28", "#65d7f5", "#e8f6ff"],
    splash: champSplashUrl("Ashe"),
    champions: [
      { key: "Ashe", name: "Ashe" },
      { key: "Sejuani", name: "Sejuani" },
      { key: "Lissandra", name: "Lissandra" },
      { key: "Braum", name: "Braum" },
      { key: "Volibear", name: "Volibear" },
      { key: "Ornn", name: "Ornn" },
      { key: "Tryndamere", name: "Tryndamere" },
      { key: "Olaf", name: "Olaf" },
      { key: "Anivia", name: "Anivia" },
      { key: "Aurora", name: "Aurora" },
    ],
  },
  {
    id: "shurima",
    name: "Shurima",
    subtitle: "Vàng Mặt Trời · Đất Nung Sa Mạc",
    swatches: ["#1c1409", "#f7c131", "#e06834"],
    splash: champSplashUrl("Azir"),
    champions: [
      { key: "Azir", name: "Azir" },
      { key: "Nasus", name: "Nasus" },
      { key: "Renekton", name: "Renekton" },
      { key: "Sivir", name: "Sivir" },
      { key: "Taliyah", name: "Taliyah" },
      { key: "Xerath", name: "Xerath" },
      { key: "Akshan", name: "Akshan" },
      { key: "KSante", name: "K'Sante" },
      { key: "Rammus", name: "Rammus" },
    ],
  },
  {
    id: "noxus",
    name: "Noxus",
    subtitle: "Đỏ Huyết Thiết · Thép Bạc Đen",
    swatches: ["#12090a", "#ef233c", "#a3aeb8"],
    splash: champSplashUrl("Swain"),
    champions: [
      { key: "Swain", name: "Swain" },
      { key: "Darius", name: "Darius" },
      { key: "Katarina", name: "Katarina" },
      { key: "Draven", name: "Draven" },
      { key: "Mordekaiser", name: "Mordekaiser" },
      { key: "Samira", name: "Samira" },
      { key: "Vladimir", name: "Vladimir" },
      { key: "Leblanc", name: "LeBlanc" },
      { key: "Ambessa", name: "Ambessa" },
      { key: "Riven", name: "Riven" },
    ],
  },
  {
    id: "ionia",
    name: "Ionia",
    subtitle: "Hồng Anh Đào · Ngọc Bích Đền Cổ",
    swatches: ["#1c0f15", "#ff7db8", "#76e0c2"],
    splash: champSplashUrl("Ahri"),
    champions: [
      { key: "Ahri", name: "Ahri" },
      { key: "Yasuo", name: "Yasuo" },
      { key: "Yone", name: "Yone" },
      { key: "Zed", name: "Zed" },
      { key: "Irelia", name: "Irelia" },
      { key: "Akali", name: "Akali" },
      { key: "LeeSin", name: "Lee Sin" },
      { key: "Jhin", name: "Jhin" },
      { key: "Sett", name: "Sett" },
      { key: "Shen", name: "Shen" },
    ],
  },
  {
    id: "zaun",
    name: "Piltover & Zaun",
    subtitle: "Xanh Chanh Hóa Kỹ · Đồng Hextech",
    swatches: ["#0d110a", "#b8f229", "#d6a449"],
    splash: champSplashUrl("Jinx"),
    champions: [
      { key: "Jinx", name: "Jinx" },
      { key: "Ekko", name: "Ekko" },
      { key: "Vi", name: "Vi" },
      { key: "Caitlyn", name: "Caitlyn" },
      { key: "Jayce", name: "Jayce" },
      { key: "Viktor", name: "Viktor" },
      { key: "Warwick", name: "Warwick" },
      { key: "Blitzcrank", name: "Blitzcrank" },
      { key: "Zeri", name: "Zeri" },
      { key: "Camille", name: "Camille" },
    ],
  },
  {
    id: "shadowisles",
    name: "Shadow Isles",
    subtitle: "Màn Sương Đen · Ngọc Lam Ma Quái",
    swatches: ["#050d0e", "#2ae5cc", "#8ea1ab"],
    splash: champSplashUrl("Viego"),
    champions: [
      { key: "Viego", name: "Viego" },
      { key: "Thresh", name: "Thresh" },
      { key: "Karthus", name: "Karthus" },
      { key: "Hecarim", name: "Hecarim" },
      { key: "Gwen", name: "Gwen" },
      { key: "Kalista", name: "Kalista" },
      { key: "Vex", name: "Vex" },
      { key: "Yorick", name: "Yorick" },
      { key: "Senna", name: "Senna" },
      { key: "Elise", name: "Elise" },
    ],
  },
  {
    id: "targon",
    name: "Đỉnh Targon",
    subtitle: "Chàm Tinh Tú · Vàng Mặt Trời",
    swatches: ["#110d2e", "#9478ff", "#f5cb52"],
    splash: champSplashUrl("AurelionSol"),
    champions: [
      { key: "AurelionSol", name: "Aurelion Sol" },
      { key: "Leona", name: "Leona" },
      { key: "Diana", name: "Diana" },
      { key: "Pantheon", name: "Pantheon" },
      { key: "Aphelios", name: "Aphelios" },
      { key: "Zoe", name: "Zoe" },
      { key: "Soraka", name: "Soraka" },
      { key: "Taric", name: "Taric" },
    ],
  },
  {
    id: "bilgewater",
    name: "Bilgewater",
    subtitle: "Cam Đồng Cháy · Gỗ Tàu Hải Tặc",
    swatches: ["#191009", "#f27829", "#429fa8"],
    splash: champSplashUrl("Graves"),
    champions: [
      { key: "Graves", name: "Graves" },
      { key: "MissFortune", name: "Miss Fortune" },
      { key: "Pyke", name: "Pyke" },
      { key: "Gangplank", name: "Gangplank" },
      { key: "TwistedFate", name: "Twisted Fate" },
      { key: "Nautilus", name: "Nautilus" },
      { key: "TahmKench", name: "Tahm Kench" },
      { key: "Illaoi", name: "Illaoi" },
      { key: "Nilah", name: "Nilah" },
      { key: "Fizz", name: "Fizz" },
    ],
  },
  {
    id: "ixtal",
    name: "Ixtal",
    subtitle: "Lục Bảo Rừng Sâu · Nắng Cẩm Thạch",
    swatches: ["#081b10", "#1ed16d", "#e3d459"],
    splash: champSplashUrl("Qiyana"),
    champions: [
      { key: "Qiyana", name: "Qiyana" },
      { key: "Rengar", name: "Rengar" },
      { key: "Nidalee", name: "Nidalee" },
      { key: "Neeko", name: "Neeko" },
      { key: "Zyra", name: "Zyra" },
      { key: "Malphite", name: "Malphite" },
      { key: "Milio", name: "Milio" },
      { key: "Skarner", name: "Skarner" },
    ],
  },
  {
    id: "bandle",
    name: "Bandle City",
    subtitle: "Đào San Hô · Mật Ong Phép Thuật",
    swatches: ["#15163a", "#ff9472", "#ffe36e"],
    splash: champSplashUrl("Teemo"),
    champions: [
      { key: "Teemo", name: "Teemo" },
      { key: "Tristana", name: "Tristana" },
      { key: "Veigar", name: "Veigar" },
      { key: "Lulu", name: "Lulu" },
      { key: "Rumble", name: "Rumble" },
      { key: "Yuumi", name: "Yuumi" },
      { key: "Corki", name: "Corki" },
      { key: "Poppy", name: "Poppy" },
      { key: "Gnar", name: "Gnar" },
      { key: "Ziggs", name: "Ziggs" },
    ],
  },
  {
    id: "void",
    name: "Hư Không",
    subtitle: "Hố Đen Tuyệt Đối · Tím Rift Neon",
    swatches: ["#0c0512", "#d638ff", "#ff47bd"],
    splash: champSplashUrl("Kaisa"),
    champions: [
      { key: "Kaisa", name: "Kai'Sa" },
      { key: "Khazix", name: "Kha'Zix" },
      { key: "Belveth", name: "Bel'Veth" },
      { key: "Velkoz", name: "Vel'Koz" },
      { key: "Chogath", name: "Cho'Gath" },
      { key: "Kassadin", name: "Kassadin" },
      { key: "Malzahar", name: "Malzahar" },
      { key: "RekSai", name: "Rek'Sai" },
      { key: "KogMaw", name: "Kog'Maw" },
    ],
  },
];

const LEGACY_THEME_MAP = {
  hextech26: "demacia",
  noxus26: "noxus",
  project26: "ionia",
  void26: "zaun",
  prestige26: "shurima",
};

function resolveTheme(themeId) {
  const mapped = LEGACY_THEME_MAP[themeId] || themeId;
  return THEMES.find((t) => t.id === mapped) || THEMES[0];
}

function formatVersionTag(ver) {
  return ver === "v2" ? "V2 CINEMA" : "PRO";
}

function applyUiVersion(ver, persist = false) {
  const validVer = ver === "v2" || ver === "v3" ? "v2" : "v1";
  document.documentElement.setAttribute("data-ui-version", validVer);
  try { localStorage.setItem("lol-tracker-ui-version", validVer); } catch {}
  state.config.uiVersion = validVer;
  document.querySelectorAll("[data-ui-ver]").forEach((el) => {
    el.classList.toggle("active", el.dataset.uiVer === validVer);
  });
  const validTheme = resolveTheme(document.documentElement.getAttribute("data-theme"));
  if (brandThemeSub) {
    brandThemeSub.textContent = `${validTheme.name.toUpperCase()} // ${formatVersionTag(validVer)}`;
  }
  if (persist) {
    api.updateConfig({ uiVersion: validVer }).catch(() => {});
  }
}

window.appApplyUiVersion = applyUiVersion;

document.querySelectorAll("[data-ui-ver]").forEach((btn) => {
  btn.addEventListener("click", () => {
    applyUiVersion(btn.dataset.uiVer, true);
  });
});

function readSavedRegionChamps() {
  const fromConfig = state.config?.regionChamps;
  if (fromConfig && typeof fromConfig === "object") return fromConfig;
  try {
    const raw = localStorage.getItem("lol-tracker-region-champs");
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function getSelectedRegionChamp(themeObj) {
  const valid = typeof themeObj === "string" ? resolveTheme(themeObj) : (themeObj || THEMES[0]);
  const roster = valid.champions || [];
  if (roster.length === 0) return { key: "Lux", name: "Lux", splash: valid.splash };
  const map = readSavedRegionChamps();
  const savedKey = map[valid.id];
  const found = roster.find((c) => c.key === savedKey) || roster[0];
  return { ...found, splash: champSplashUrl(found.key), loading: champLoadingUrl(found.key) };
}

function syncRegionSplash(themeObj) {
  const champ = getSelectedRegionChamp(themeObj);
  if (champ?.splash) {
    document.documentElement.style.setProperty("--v2-splash", `url("${champ.splash}")`);
  }
  if (champ?.loading) {
    document.documentElement.style.setProperty("--v2-loading", `url("${champ.loading}")`);
  }
}

function setRegionChamp(themeId, champKey, persist = true) {
  const valid = resolveTheme(themeId);
  const roster = valid.champions || [];
  const chosen = roster.find((c) => c.key === champKey) || roster[0];
  if (!chosen) return;
  const nextMap = { ...readSavedRegionChamps(), [valid.id]: chosen.key };
  state.config.regionChamps = nextMap;
  try {
    localStorage.setItem("lol-tracker-region-champs", JSON.stringify(nextMap));
  } catch {}
  // If user is currently viewing this region (and not overridden by live match), apply splash immediately
  const activeTheme = resolveTheme(state.config.theme || document.documentElement.getAttribute("data-theme"));
  if (activeTheme.id === valid.id) {
    const inMatch = !!(state.selfLiveGame || state.selfChampSelect);
    if (!inMatch) {
      document.documentElement.style.setProperty("--v2-splash", `url("${champSplashUrl(chosen.key)}")`);
      document.documentElement.style.setProperty("--v2-loading", `url("${champLoadingUrl(chosen.key)}")`);
    }
  }
  if (persist) {
    api.updateConfig({ regionChamps: nextMap }).catch(() => {});
  }
  renderActiveTab();
}

function cycleRegionChamp() {
  const valid = resolveTheme(state.config.theme || document.documentElement.getAttribute("data-theme"));
  const roster = valid.champions || [];
  if (roster.length <= 1) return;
  const cur = getSelectedRegionChamp(valid);
  const idx = roster.findIndex((c) => c.key === cur.key);
  const next = roster[(idx + 1) % roster.length];
  setRegionChamp(valid.id, next.key, true);
  return next;
}

window.appChampSplashUrl = champSplashUrl;
window.appGetRegionChamp = getSelectedRegionChamp;
window.appSetRegionChamp = setRegionChamp;
window.appCycleRegionChamp = cycleRegionChamp;

function syncDynamicChampionTheme() {
  const validTheme = resolveTheme(state.config.theme || document.documentElement.getAttribute("data-theme"));
  const regionSplash = getSelectedRegionChamp(validTheme).splash;
  const active =
    state.selfLiveGame ||
    state.selfChampSelect ||
    (state.currentMatchSide?.championSplash ? state.currentMatchSide : null);

  if (active?.championSplash) {
    applyChampionDynamicTheme(active.championSplash).catch(() => {});
    if (topbarThemeLabel) {
      topbarThemeLabel.textContent = active.championName || validTheme.name;
    }
    if (topbarThemeBtn) {
      topbarThemeBtn.title = `Đang tự đổi màu theo tướng ${active.championName || ""} · Hết trận tự quay về ${validTheme.name}`;
      topbarThemeBtn.classList.add("champ-dynamic-active");
    }
  } else {
    clearChampionDynamicTheme(regionSplash);
    syncRegionSplash(validTheme);
    if (topbarThemeLabel) topbarThemeLabel.textContent = validTheme.name;
    if (topbarThemeBtn) {
      topbarThemeBtn.title = "Đổi vùng đất Runeterra (click để chuyển nhanh)";
      topbarThemeBtn.classList.remove("champ-dynamic-active");
    }
  }
}

function applyTheme(themeId, persist = false) {
  const valid = resolveTheme(themeId);
  document.documentElement.setAttribute("data-theme", valid.id);
  syncRegionSplash(valid);
  try { localStorage.setItem("lol-tracker-theme", valid.id); } catch {}
  if (topbarThemeLabel) topbarThemeLabel.textContent = valid.name;
  const curVer = document.documentElement.getAttribute("data-ui-version") || "v1";
  if (brandThemeSub) {
    brandThemeSub.textContent = `${valid.name.toUpperCase()} // ${formatVersionTag(curVer)}`;
  }
  state.config.theme = valid.id;
  if (persist) {
    // When the user explicitly clicks a region theme, clear any live override temporarily so they see their choice
    clearChampionDynamicTheme(getSelectedRegionChamp(valid).splash);
    if (topbarThemeBtn) topbarThemeBtn.classList.remove("champ-dynamic-active");
    api.updateConfig({ theme: valid.id }).catch(() => {});
  }
  renderActiveTab();
}

window.appApplyTheme = applyTheme;
window.appThemes = THEMES;

if (topbarThemeBtn) {
  topbarThemeBtn.addEventListener("click", () => {
    const cur = resolveTheme(document.documentElement.getAttribute("data-theme")).id;
    const idx = THEMES.findIndex((t) => t.id === cur);
    const next = THEMES[(idx + 1) % THEMES.length];
    applyTheme(next.id, true);
  });
}

const TAB_META = {
  dashboard: {
    title: "Tổng quan",
    subtitle: "Theo dõi bạn bè online, phong độ hôm nay, phe Xanh/Đỏ ARAM và nhật ký trực tiếp",
  },
  scout: {
    title: "Soi Trận 5v5",
    subtitle: "Quét 10 người chơi ngay khi vào trận — Người cũ, chuỗi thắng/Tilt, Carry và nhóm Premade/Duo",
  },
  notifications: {
    title: "Thông báo",
    subtitle: "Lịch sử sự kiện chọn tướng ARAM, người cũ, soi trận, vào trận và KDA sau trận",
  },
  friends: {
    title: "Danh sách bạn bè",
    subtitle: "Chọn người bạn muốn nhận thông báo chi tiết trên Windows & Telegram",
  },
  matches: {
    title: "Lịch sử đấu",
    subtitle: "10 trận gần nhất của bạn bè trong watchlist cùng chi tiết trang bị",
  },
  rivals: {
    title: "Sổ người cũ",
    subtitle: "Theo dõi đồng đội & đối thủ từng gặp, gắn tag/ghi chú để tự cảnh báo khi gặp lại",
  },
  deceive: {
    title: "Chế độ Ẩn danh",
    subtitle: "Full Deceive — ẩn online hoàn toàn kể cả khi đang trong trận ARAM/Rank và đổi status trực tiếp",
  },
  settings: {
    title: "Cài đặt",
    subtitle: "Chọn vùng đất Runeterra, quản lý phiên Riot, Telegram Bot và tự động hóa",
  },
};

const state = {
  ready: false,
  authState: "connecting",
  authSource: null,
  authError: null,
  selfAccount: null,
  selfPuuid: null,
  selfProfile: null,
  lolRunning: false,
  tokenExpiresAt: null,
  currentMatchSide: null,
  selfChampSelect: null,
  selfLiveGame: null,
  selfTodayStats: null,
  deceive: null,
  scout: null,
  config: {},
  friends: [],
  rivals: [],
  onlineFriends: [],
  recentMatches: [],
  events: [], // rolling activity feed
  notifications: [], // rich notification history
  unreadCount: 0, // unread count for badge
};

function setStatus(text, kind = "muted") {
  statusEl.textContent = text;
  statusDot.classList.remove("bg-success", "bg-error", "bg-warning", "animate-pulse");
  if (kind === "ok") statusDot.classList.add("bg-success");
  else if (kind === "err") statusDot.classList.add("bg-error");
  else statusDot.classList.add("bg-warning", "animate-pulse");
}

function updateAuthChrome() {
  const needsLogin = state.authState === "needs_login";
  if (headerLoginBtn) headerLoginBtn.hidden = !needsLogin;
  if (authBanner) authBanner.hidden = !needsLogin;
  if (authBannerText && needsLogin) {
    authBannerText.textContent =
      'Chưa đăng nhập Riot hoặc phiên đã hết hạn. Bấm "Đăng nhập Riot" (tích Stay signed in) để app tự theo dõi bạn bè và gửi Telegram kể cả khi tắt Riot Client.';
  }
  if (state.authState === "connected" || state.ready) {
    setStatus("CONNECTED", "ok");
  } else if (needsLogin) {
    setStatus("CẦN ĐĂNG NHẬP", "err");
  } else if (state.authState === "error") {
    setStatus("LỖI KẾT NỐI", "err");
  } else {
    setStatus("CONNECTING…", "muted");
  }

  if (sidebarOnlineBadge) {
    const count = state.onlineFriends.length;
    sidebarOnlineBadge.textContent = String(count);
    sidebarOnlineBadge.hidden = count === 0;
  }

  if (sidebarAccountName && sidebarAccountSub) {
    if (state.authState === "connected" || state.ready) {
      sidebarAccountName.textContent = state.selfAccount || "Riot đã kết nối";
      if (state.authSource === "lcu-safe") {
        sidebarAccountSub.textContent = "LCU nội bộ · An toàn Vanguard";
      } else if (state.authSource === "vanguard-standby") {
        sidebarAccountSub.textContent = "Trong trận · An toàn Vanguard";
      } else {
        sidebarAccountSub.textContent = state.config.telegramEnabled ? "XMPP · Telegram bật" : "XMPP đang chạy";
      }
    } else if (needsLogin) {
      sidebarAccountName.textContent = "Chưa đăng nhập Riot";
      sidebarAccountSub.textContent = "Bấm Đăng nhập để chạy";
    } else {
      sidebarAccountName.textContent = "Đang kết nối…";
      sidebarAccountSub.textContent = "XMPP · LCU · Telegram";
    }
  }

  if (topbarTeamSide && topbarTeamSideText) {
    const ms = state.currentMatchSide;
    if (ms && (ms.side === "blue" || ms.side === "red")) {
      topbarTeamSide.hidden = false;
      topbarTeamSide.className = `team-side-pill ${ms.side}`;
      const corner = ms.side === "blue" ? "Dưới-Trái" : "Trên-Phải";
      topbarTeamSideText.textContent = ms.side === "blue" ? `PHE XANH · ${corner}` : `PHE ĐỎ · ${corner}`;
    } else {
      topbarTeamSide.hidden = true;
    }
  }

  updateDeceiveChrome();
  updateScoutChrome();
}

function updateScoutChrome() {
  if (!sidebarScoutBadge) return;
  const s = state.scout;
  if (s?.scanning) {
    sidebarScoutBadge.hidden = false;
    sidebarScoutBadge.textContent = "…";
    sidebarScoutBadge.className = "badge badge-warning badge-soft badge-xs font-display uppercase";
  } else if (s?.active && s.source === "live") {
    sidebarScoutBadge.hidden = false;
    sidebarScoutBadge.textContent = "LIVE";
    sidebarScoutBadge.className = "badge badge-success badge-soft badge-xs font-display uppercase";
  } else {
    sidebarScoutBadge.hidden = true;
  }
}

window.appUpdateScoutChrome = updateScoutChrome;

function updateLaunchGameChrome() {
  if (!topbarLaunchGameBtn || !topbarLaunchGameText) return;
  if (topbarLaunchGameBtn.dataset.launching === "1") return;
  const running = !!state.lolRunning;
  topbarLaunchGameBtn.classList.toggle("is-running", running);
  topbarLaunchGameText.textContent = running ? "Hiện LoL" : "Mở Game";
  topbarLaunchGameBtn.title = running
    ? "LoL Client đang mở sẵn — bấm để đưa cửa sổ game lên màn hình"
    : "Khởi chạy trực tiếp League of Legends (bỏ qua màn hình Riot Client)";
}

if (topbarLaunchGameBtn) {
  topbarLaunchGameBtn.addEventListener("click", async () => {
    if (topbarLaunchGameBtn.dataset.launching === "1") return;
    topbarLaunchGameBtn.dataset.launching = "1";
    topbarLaunchGameBtn.disabled = true;
    const prevText = topbarLaunchGameText?.textContent || "Mở Game";
    if (topbarLaunchGameText) topbarLaunchGameText.textContent = state.lolRunning ? "Đang hiện…" : "Đang mở…";
    try {
      const res = await api.launchGame();
      if (topbarLaunchGameText) {
        topbarLaunchGameText.textContent = res?.focused ? "Đã hiện LoL!" : "Đang vào LoL…";
      }
      if (logEl && res?.message) logEl.textContent = res.message;
      setTimeout(() => {
        delete topbarLaunchGameBtn.dataset.launching;
        topbarLaunchGameBtn.disabled = false;
        updateLaunchGameChrome();
      }, 2600);
    } catch (err) {
      if (topbarLaunchGameText) topbarLaunchGameText.textContent = "Lỗi mở game";
      if (logEl) logEl.textContent = `Lỗi mở game: ${err.message}`;
      topbarLaunchGameBtn.title = err.message;
      setTimeout(() => {
        delete topbarLaunchGameBtn.dataset.launching;
        topbarLaunchGameBtn.disabled = false;
        if (topbarLaunchGameText) topbarLaunchGameText.textContent = prevText;
        updateLaunchGameChrome();
      }, 3200);
    }
  });
}

function updateDeceiveChrome() {
  const d = state.deceive || {};
  const running = !!d.proxyRunning;
  const active = Number(d.activeConnections || 0) > 0;
  const mode = d.mode || state.config?.deceiveMode || "offline";

  if (sidebarDeceiveBadge) {
    if (running) {
      sidebarDeceiveBadge.hidden = false;
      sidebarDeceiveBadge.textContent = active ? (mode === "chat" ? "LIVE" : "ẨN") : "WAIT";
      sidebarDeceiveBadge.className =
        active && mode !== "chat"
          ? "badge badge-success badge-soft badge-xs font-display uppercase"
          : active
            ? "badge badge-info badge-soft badge-xs font-display uppercase"
            : "badge badge-warning badge-soft badge-xs font-display uppercase";
    } else {
      sidebarDeceiveBadge.hidden = true;
    }
  }

  if (topbarDeceivePill && topbarDeceiveText) {
    if (running) {
      topbarDeceivePill.hidden = false;
      topbarDeceivePill.className = `deceive-topbar-pill ${mode}`;
      topbarDeceiveText.textContent =
        mode === "offline"
          ? active ? "ẨN OFFLINE" : "ẨN · CHỜ LOL"
          : mode === "mobile"
            ? active ? "MOBILE" : "MOBILE · CHỜ"
            : "HIỆN ONLINE";
    } else {
      topbarDeceivePill.hidden = true;
    }
  }
}

window.appUpdateDeceiveChrome = updateDeceiveChrome;

if (topbarDeceivePill) {
  topbarDeceivePill.addEventListener("click", async () => {
    const order = ["offline", "mobile", "chat"];
    const cur = state.deceive?.mode || state.config?.deceiveMode || "offline";
    const next = order[(order.indexOf(cur) + 1) % order.length];
    try {
      await api.setDeceiveMode(next);
      state.deceive = { ...(state.deceive || {}), mode: next };
      state.config.deceiveMode = next;
      updateDeceiveChrome();
      renderActiveTab();
    } catch {}
  });
}

async function triggerRiotLogin(btn) {
  if (btn) btn.disabled = true;
  try {
    await api.loginRiot();
    await refreshAllData();
  } finally {
    if (btn) btn.disabled = false;
  }
}

if (headerLoginBtn) {
  headerLoginBtn.addEventListener("click", () => triggerRiotLogin(headerLoginBtn));
}
if (bannerLoginBtn) {
  bannerLoginBtn.addEventListener("click", () => triggerRiotLogin(bannerLoginBtn));
}

// Custom frameless window controls
const winMinBtn = document.getElementById("win-min");
const winMaxBtn = document.getElementById("win-max");
const winCloseBtn = document.getElementById("win-close");
if (winMinBtn) winMinBtn.addEventListener("click", () => api.windowMinimize());
if (winMaxBtn) winMaxBtn.addEventListener("click", () => api.windowToggleMaximize());
if (winCloseBtn) winCloseBtn.addEventListener("click", () => api.windowClose());
api.on("evt:window-maximized", (isMax) => {
  document.body.classList.toggle("is-maximized", !!isMax);
  if (winMaxBtn) {
    winMaxBtn.title = isMax ? "Khôi phục kích thước" : "Phóng to";
  }
});

function renderActiveTab() {
  const active = document.querySelector(".nav-item.menu-active")?.dataset.tab;
  if (active === "dashboard") renderDashboard(state);
  else if (active === "notifications") {
    renderNotifications(state);
    // Mark as read when opening this tab
    state.unreadCount = 0;
    updateBadge();
  }
  else if (active === "friends") renderFriends(state);
  else if (active === "matches") renderMatches(state);
  else if (active === "rivals") renderRivals(state);
  else if (active === "scout") renderScout(state);
  else if (active === "deceive") renderDeceive(state);
  else if (active === "settings") renderSettings(state);
}

function updateBadge() {
  const badge = document.getElementById("noti-badge");
  if (!badge) return;
  if (state.unreadCount > 0) {
    badge.textContent = state.unreadCount > 99 ? "99+" : String(state.unreadCount);
    badge.hidden = false;
  } else {
    badge.hidden = true;
  }
}

function switchTab(name) {
  document.querySelectorAll(".nav-item").forEach((t) =>
    t.classList.toggle("menu-active", t.dataset.tab === name),
  );
  document.querySelectorAll(".page").forEach((p) =>
    p.classList.toggle("active", p.dataset.tab === name),
  );
  const meta = TAB_META[name];
  if (meta) {
    if (pageTitleEl) pageTitleEl.textContent = meta.title;
    if (pageSubtitleEl) pageSubtitleEl.textContent = meta.subtitle;
  }
  renderActiveTab();
  if (name === "deceive" && window.appRefreshDeceive) {
    window.appRefreshDeceive();
  }
}

document.querySelectorAll(".nav-item").forEach((tab) => {
  tab.addEventListener("click", () => switchTab(tab.dataset.tab));
});
window.appSwitchTab = switchTab;

// Default tab = dashboard
switchTab("dashboard");

async function refreshAllData() {
  try {
    const [state_, config, friends, rivals, notifications, selfTodayStats, deceiveStatus, scoutData] = await Promise.all([
      api.getState(),
      api.getConfig(),
      api.getFriends(),
      api.getRivals(),
      api.getNotifications({ limit: 100 }),
      api.getSelfTodayStats().catch(() => null),
      api.getDeceiveStatus().catch(() => null),
      api.getLiveScout().catch(() => null),
    ]);
    state.ready = state_.ready;
    state.authState = state_.authState || (state_.ready ? "connected" : "connecting");
    state.authSource = state_.authSource || null;
    state.authError = state_.authError || null;
    state.selfAccount = state_.selfAccount || null;
    state.selfPuuid = state_.selfPuuid || null;
    state.selfProfile = state_.selfProfile || null;
    state.lolRunning = !!state_.lolRunning;
    state.tokenExpiresAt = state_.tokenExpiresAt || null;
    state.currentMatchSide = state_.currentMatchSide || null;
    state.selfChampSelect = state_.selfChampSelect || null;
    state.selfLiveGame = state_.selfLiveGame || null;
    state.onlineFriends = state_.onlineFriends || [];
    state.recentMatches = state_.recentMatches || [];
    state.config = config;
    if (config?.regionChamps && typeof config.regionChamps === "object") {
      try { localStorage.setItem("lol-tracker-region-champs", JSON.stringify(config.regionChamps)); } catch {}
    }
    const validTheme = resolveTheme(config?.theme);
    document.documentElement.setAttribute("data-theme", validTheme.id);
    try { localStorage.setItem("lol-tracker-theme", validTheme.id); } catch {}
    state.config.theme = validTheme.id;
    syncDynamicChampionTheme();
    applyUiVersion(config?.uiVersion || localStorage.getItem("lol-tracker-ui-version") || "v1", false);
    if (window.appApplyHeroStyle) {
      window.appApplyHeroStyle(config?.heroStyle || localStorage.getItem("lol-tracker-hero-style") || "spotlight", false);
    }
    state.friends = friends || [];
    state.rivals = rivals || [];
    state.notifications = notifications || [];
    if (selfTodayStats) state.selfTodayStats = selfTodayStats;
    if (deceiveStatus) state.deceive = deceiveStatus;
    else if (state_.deceive) state.deceive = { ...(state.deceive || {}), ...state_.deceive };
    if (scoutData) state.scout = scoutData;
    if (sidebarRivalsBadge) {
      sidebarRivalsBadge.textContent = String(state.rivals.length);
      sidebarRivalsBadge.hidden = state.rivals.length === 0;
    }
    updateAuthChrome();
    updateLaunchGameChrome();
    renderActiveTab();
  } catch (err) {
    setStatus(`Lỗi: ${err.message}`, "err");
  }
}

function splitRiotId(label) {
  const [name, tag] = String(label || "?").split("#");
  return { name: name || "?", tag: tag || "" };
}

function pushEvent(ev) {
  state.events.unshift({ ...ev, ts: Date.now() });
  if (state.events.length > 50) state.events.pop();
  renderActiveTab();
}

// Subscribe to events streamed from main.
api.on("evt:friend-online", ({ label, state: st, watched }) => {
  const { name, tag } = splitRiotId(label);
  const dot = st === "dnd" ? "game" : st === "away" ? "away" : "online";
  const action = st === "dnd" ? "Đang trong trận" : st === "away" ? "Đang AFK" : "Vừa online";
  pushEvent({ name, tag, dot, action, detail: "", watched: !!watched });
  refreshAllData();
});
api.on("evt:friend-offline", ({ label }) => {
  const { name, tag } = splitRiotId(label);
  pushEvent({ name, tag, dot: "offline", action: "Đã offline", detail: "", watched: false });
  refreshAllData();
});
api.on("evt:game-start", ({ label, summary, champion }) => {
  const { name, tag } = splitRiotId(label);
  const champ = summary?.champion || champion || "";
  const queue = summary?.queue || "";
  const detail = [champ, queue].filter(Boolean).join(" · ");
  pushEvent({ name, tag, dot: "game", action: "Vừa vào trận", detail, watched: true });
  refreshAllData();
});
api.on("evt:game-end", ({ label, championName, win, kda }) => {
  const { name, tag } = splitRiotId(label);
  pushEvent({
    name,
    tag,
    dot: win ? "win" : "loss",
    action: win ? "Thắng trận" : "Thua trận",
    detail: [championName, kda].filter(Boolean).join(" · "),
    watched: true,
  });
  refreshAllData();
});
api.on("evt:state-changed", () => refreshAllData());
api.on("evt:deceive-changed", (snap) => {
  if (snap) {
    const shouldOpen = !!snap.openTab;
    const { openTab: _ignored, ...rest } = snap;
    state.deceive = { ...(state.deceive || {}), ...rest };
    updateDeceiveChrome();
    if (shouldOpen) {
      switchTab("deceive");
    } else {
      renderActiveTab();
    }
  }
});
api.on("evt:scout-updated", (report) => {
  if (report) {
    state.scout = report;
    updateScoutChrome();
    renderActiveTab();
  }
});
api.on("evt:tool-log", ({ line }) => {
  logEl.textContent = line.slice(0, 200);
});
api.on("evt:notification", (entry) => {
  // Prepend live; truncate to 100
  state.notifications.unshift(entry);
  if (state.notifications.length > 100) state.notifications.pop();
  // Bump unread unless user is currently viewing the notifications tab
  const onNotiTab = document.querySelector(".nav-item.menu-active")?.dataset.tab === "notifications";
  if (!onNotiTab) {
    state.unreadCount++;
    updateBadge();
  }
  renderActiveTab();
});

// Expose hooks for tab modules to refresh after they mutate state.
window.appRefresh = refreshAllData;
window.appState = state;
window.appApi = api;

// Init all tabs (event handlers, one-time wiring).
initDashboard(state, api);
initNotifications(state, api);
initFriends(state, api);
initMatches(state, api);
initRivals(state, api);
initScout(state, api);
initDeceive(state, api);
initSettings(state, api);

(async () => {
  try {
    await api.ping();
  } catch (err) {
    setStatus(`IPC fail: ${err.message}`, "err");
    return;
  }
  await refreshAllData();
})();

// Immediate refresh when returning from System Tray or refocusing the window
let lastResumeRefreshAt = 0;
function triggerResumeRefresh() {
  const now = Date.now();
  if (now - lastResumeRefreshAt < 2500) return;
  lastResumeRefreshAt = now;
  refreshAllData();
}
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) triggerResumeRefresh();
});
window.addEventListener("focus", () => {
  if (!document.hidden) triggerResumeRefresh();
});

// Soft auto-refresh every 30s. Skips when window is hidden (tray) to save cycles.
setInterval(() => {
  if (document.hidden) return;
  refreshAllData();
}, 30_000);
