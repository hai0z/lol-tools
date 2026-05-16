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
  getTierList: () => ipcRenderer.invoke("app:get-tier-list"),
  getNotifications: (opts) => ipcRenderer.invoke("app:get-notifications", opts),
  clearNotifications: () => ipcRenderer.invoke("app:clear-notifications"),
  testOverlay: () => ipcRenderer.invoke("app:test-overlay"),
  hideOverlay: () => ipcRenderer.invoke("app:hide-overlay"),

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
      "evt:tool-log",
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
