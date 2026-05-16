// Renderer entry point. Wires UI to the IPC bridge exposed by preload.js.
// All tabs share the `state` object; each tab module renders its slice.

import { initDashboard, renderDashboard } from "./tabs/dashboard.js";
import { initFriends, renderFriends } from "./tabs/friends.js";
import { initMatches, renderMatches } from "./tabs/matches.js";
import { initTierList, renderTierList } from "./tabs/tierlist.js";
import { initSettings, renderSettings } from "./tabs/settings.js";
import { initNotifications, renderNotifications } from "./tabs/notifications.js";

const api = window.tracker;
const statusEl = document.getElementById("status");
const statusDot = document.getElementById("status-dot");
const logEl = document.getElementById("tool-log-last");

const state = {
  ready: false,
  config: {},
  friends: [],
  onlineFriends: [],
  recentMatches: [],
  tierList: [],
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
  else if (active === "tierlist") renderTierList(state);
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
  renderActiveTab();
}

document.querySelectorAll(".nav-item").forEach((tab) => {
  tab.addEventListener("click", () => switchTab(tab.dataset.tab));
});

// Default tab = dashboard
switchTab("dashboard");

async function refreshAllData() {
  try {
    const [state_, config, friends, tierList, notifications] = await Promise.all([
      api.getState(),
      api.getConfig(),
      api.getFriends(),
      api.getTierList(),
      api.getNotifications({ limit: 100 }),
    ]);
    state.ready = state_.ready;
    state.onlineFriends = state_.onlineFriends || [];
    state.recentMatches = state_.recentMatches || [];
    state.config = config;
    state.friends = friends || [];
    state.tierList = tierList || [];
    state.notifications = notifications || [];
    setStatus(state.ready ? "CONNECTED" : "CONNECTING…", state.ready ? "ok" : "muted");
    renderActiveTab();
  } catch (err) {
    setStatus(`Lỗi: ${err.message}`, "err");
  }
}

function pushEvent(text, kind = "info") {
  state.events.unshift({ text, kind, ts: Date.now() });
  if (state.events.length > 50) state.events.pop();
  renderActiveTab();
}

// Subscribe to events streamed from main.
api.on("evt:friend-online", ({ label, state: st, watched }) => {
  pushEvent(`🟢 ${label} vừa online (${st})${watched ? " ⭐" : ""}`, "online");
  refreshAllData();
});
api.on("evt:friend-offline", ({ label }) => {
  pushEvent(`⚫ ${label} vừa offline`, "offline");
  refreshAllData();
});
api.on("evt:game-start", ({ label, champion }) => {
  pushEvent(`⚔️ ${label} vào trận${champion ? " — " + champion : ""}`, "game");
  refreshAllData();
});
api.on("evt:game-end", ({ label, championName, win, kda }) => {
  pushEvent(`${win ? "🟢" : "🔴"} ${label} xong trận: ${championName} ${kda}`, "game");
  refreshAllData();
});
api.on("evt:state-changed", () => refreshAllData());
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
initTierList(state, api);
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

// Soft auto-refresh every 30s. Skips when window is hidden (tray) to save cycles.
setInterval(() => {
  if (document.hidden) return;
  refreshAllData();
}, 30_000);
