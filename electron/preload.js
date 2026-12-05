const { contextBridge, ipcRenderer } = require("electron");

// Expose a narrow, safe API to the renderer. The renderer cannot use
// nodeIntegration directly — must go through this bridge.
contextBridge.exposeInMainWorld("tracker", {
  ping: () => ipcRenderer.invoke("app:ping"),

  // One-shot fetches
  getState: () => ipcRenderer.invoke("app:get-state"),
  getConfig: () => ipcRenderer.invoke("app:get-config"),
  updateConfig: (patch) => ipcRenderer.invoke("app:update-config", patch),
  getFriends: () => ipcRenderer.invoke("app:get-friends"),
  updateWatchlist: (entries) => ipcRenderer.invoke("app:update-watchlist", entries),
  getMatchHistory: (opts) => ipcRenderer.invoke("app:get-match-history", opts),
  getNotifications: (opts) => ipcRenderer.invoke("app:get-notifications", opts),
  clearNotifications: () => ipcRenderer.invoke("app:clear-notifications"),
  getRivals: () => ipcRenderer.invoke("app:get-rivals"),
  updateRival: (payload) => ipcRenderer.invoke("app:update-rival", payload),
  deleteRival: (key) => ipcRenderer.invoke("app:delete-rival", key),
  syncRivals: (count) => ipcRenderer.invoke("app:sync-rivals", count),
  getSelfTodayStats: (opts) => ipcRenderer.invoke("app:get-self-today-stats", opts),
  getDeceiveStatus: () => ipcRenderer.invoke("app:deceive-status"),
  launchDeceive: (opts) => ipcRenderer.invoke("app:deceive-launch", opts),
  setDeceiveMode: (mode) => ipcRenderer.invoke("app:deceive-set-mode", mode),
  stopDeceive: () => ipcRenderer.invoke("app:deceive-stop"),
  setLcuChatStatus: (opts) => ipcRenderer.invoke("app:deceive-lcu-status", opts),
  getLiveScout: () => ipcRenderer.invoke("app:get-scout"),
  runLiveScout: (opts) => ipcRenderer.invoke("app:run-scout", opts),
  scoutFriendLive: (opts) => ipcRenderer.invoke("app:scout-friend-live", opts),
  launchGame: () => ipcRenderer.invoke("app:launch-game"),
  loginRiot: () => ipcRenderer.invoke("app:riot-login"),
  logoutRiot: () => ipcRenderer.invoke("app:riot-logout"),
  windowMinimize: () => ipcRenderer.invoke("win:minimize"),
  windowToggleMaximize: () => ipcRenderer.invoke("win:toggle-maximize"),
  windowClose: () => ipcRenderer.invoke("win:close"),

  // Streamed events from main → renderer. Returns an unsubscribe function.
  on: (channel, callback) => {
    const allowed = new Set([
      "evt:friend-online",
      "evt:friend-offline",
      "evt:game-start",
      "evt:game-end",
      "evt:champ-select",
      "evt:notification",
      "evt:state-changed",
      "evt:deceive-changed",
      "evt:scout-updated",
      "evt:tool-log",
      "evt:window-maximized",
    ]);
    if (!allowed.has(channel)) {
      console.warn(`[preload] subscribe rejected: ${channel}`);
      return () => { };
    }
    const handler = (_e, payload) => callback(payload);
    ipcRenderer.on(channel, handler);
    return () => ipcRenderer.off(channel, handler);
  },
});
