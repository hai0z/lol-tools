require("dotenv/config");
const { app, BrowserWindow, ipcMain, Tray, Menu, Notification, nativeImage } = require("electron");
const path = require("node:path");
const fs = require("node:fs");

// Single-instance lock: if a second copy starts (re-running shortcut while
// the tray icon is alive), bail out and surface the existing window instead.
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
  process.exit(0);
}

let mainWindow = null;
let overlayWindow = null;
let tray = null;
let controller = null;
let isQuitting = false;

// Resolve icon — works in dev (electron/ + ../assets) AND packaged build
// (resources/app.asar.unpacked/assets OR resources/assets).
function resolveIconPath() {
  const candidates = [
    path.join(__dirname, "..", "assets", "icon.png"),
    path.join(process.resourcesPath || "", "assets", "icon.png"),
    path.join(process.resourcesPath || "", "app.asar.unpacked", "assets", "icon.png"),
    path.join(app.getAppPath(), "assets", "icon.png"),
  ];
  for (const p of candidates) {
    try { if (p && fs.existsSync(p)) return p; } catch {}
  }
  return null;
}
const ICON_PATH = resolveIconPath();

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1100,
    height: 720,
    minWidth: 800,
    minHeight: 500,
    title: "LoL Tracker",
    backgroundColor: "#0e0f15",
    ...(ICON_PATH ? { icon: ICON_PATH } : {}),
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  mainWindow.setMenuBarVisibility(false);
  mainWindow.loadFile(path.join(__dirname, "..", "renderer", "index.html"));

  mainWindow.on("close", (e) => {
    if (!isQuitting) {
      e.preventDefault();
      mainWindow.hide();
    }
  });
}

function createOverlay() {
  if (overlayWindow && !overlayWindow.isDestroyed()) return overlayWindow;

  const { screen } = require("electron");
  const display = screen.getPrimaryDisplay();
  const W = 340;
  const H = 200;
  const margin = 16;
  const x = display.workArea.x + display.workArea.width - W - margin;
  const y = display.workArea.y + margin;

  overlayWindow = new BrowserWindow({
    width: W,
    height: H,
    x,
    y,
    frame: false,
    transparent: true,
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    focusable: false,
    hasShadow: false,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, "preload-overlay.js"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  // Always-on-top above fullscreen games. "screen-saver" is the highest level on Windows.
  overlayWindow.setAlwaysOnTop(true, "screen-saver");
  // Capture mouse so the close button works. Overlay is small (top-right
  // corner) so it doesn't block game UI meaningfully.
  overlayWindow.setIgnoreMouseEvents(false);
  overlayWindow.setMenuBarVisibility(false);
  overlayWindow.loadFile(path.join(__dirname, "..", "renderer", "overlay.html"));
  return overlayWindow;
}

function showOverlay(payload) {
  const win = createOverlay();
  win.webContents.send("overlay:update", payload);
  if (!win.isVisible()) win.showInactive();
}

function hideOverlay() {
  if (overlayWindow && !overlayWindow.isDestroyed() && overlayWindow.isVisible()) {
    overlayWindow.hide();
  }
}

function createTray() {
  let icon;
  if (ICON_PATH) {
    try {
      icon = nativeImage.createFromPath(ICON_PATH);
      if (!icon.isEmpty()) {
        // Windows tray slot is typically 16x16; resize down for crisp render.
        icon = icon.resize({ width: 16, height: 16 });
      }
    } catch {
      icon = null;
    }
  }
  if (!icon || icon.isEmpty()) {
    // Last-resort placeholder so tray still appears even without icon file.
    icon = nativeImage.createEmpty();
  }
  tray = new Tray(icon);
  tray.setToolTip("LoL Tracker");
  const ctx = Menu.buildFromTemplate([
    { label: "Mở cửa sổ", click: () => showMainWindow() },
    { label: "Ẩn overlay", click: () => hideOverlay() },
    { type: "separator" },
    { label: "Thoát", click: () => { isQuitting = true; app.quit(); } },
  ]);
  tray.setContextMenu(ctx);
  tray.on("click", () => showMainWindow());
  tray.on("double-click", () => showMainWindow());
}

function showMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) {
    createWindow();
    return;
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function showNativeNotification(title, body) {
  if (!Notification.isSupported()) return;
  const n = new Notification({ title, body, silent: false });
  n.show();
}

app.on("second-instance", () => {
  // Another copy tried to start — surface our window instead.
  showMainWindow();
});

async function main() {
  await app.whenReady();
  createWindow();
  createTray();

  // Controller is an ESM module (uses tool's src/xmpp/* ESM code).
  // Use dynamic import from this CJS file.
  const { Controller } = await import("./controller.mjs");
  controller = new Controller({
    sendToRenderer: (channel, payload) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send(channel, payload);
      }
    },
    showNativeNotification,
    showOverlay,
    hideOverlay,
  });

  ipcMain.handle("app:ping", () => "pong");
  ipcMain.handle("app:get-state", () => controller.getState());
  ipcMain.handle("app:get-config", () => controller.getConfig());
  ipcMain.handle("app:update-config", (_e, patch) => controller.updateConfig(patch));
  ipcMain.handle("app:get-friends", () => controller.getFriends());
  ipcMain.handle("app:update-watchlist", (_e, entries) => controller.updateWatchlist(entries));
  ipcMain.handle("app:get-match-history", (_e, opts) => controller.getMatchHistory(opts));
  ipcMain.handle("app:get-tier-list", () => controller.getTierList());
  ipcMain.handle("app:get-notifications", (_e, opts) => controller.getNotifications(opts));
  ipcMain.handle("app:clear-notifications", () => controller.clearNotifications());
  ipcMain.handle("app:test-overlay", () => controller.testOverlay());
  ipcMain.handle("app:hide-overlay", () => { hideOverlay(); return true; });

  // Overlay-only IPC: hide self + toggle mouse capture for the close button.
  ipcMain.on("overlay:hide", () => hideOverlay());
  ipcMain.on("overlay:set-mouse", (_e, active) => {
    if (overlayWindow && !overlayWindow.isDestroyed()) {
      overlayWindow.setIgnoreMouseEvents(!active, { forward: true });
    }
  });

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });

  controller.start().catch((err) => {
    console.error("Controller start failed:", err);
    showNativeNotification("Tool start failed", err.message);
  });
}

app.on("before-quit", () => { isQuitting = true; });
app.on("window-all-closed", () => {
  if (process.platform !== "win32") app.quit();
});

main().catch((err) => {
  console.error("Fatal:", err);
  app.quit();
});
