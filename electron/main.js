const dotenv = require("dotenv");
const { app, BrowserWindow, ipcMain, Tray, Menu, Notification, nativeImage, powerMonitor } = require("electron");
const path = require("node:path");
const fs = require("node:fs");
const riotAuth = require("./riot-auth.js");

// In packaged builds (.exe / portable), process.cwd() may be a read-only install folder
// or an ephemeral temp unpack dir. Switch cwd to Electron's persistent userData folder
// (%APPDATA%\lol-tracker) BEFORE loading controller/data modules so app-config.json,
// watchlist.json, rival-db.json, caches, and deceive-cert.json persist safely.
if (app.isPackaged) {
  try {
    const userDataDir = app.getPath("userData");
    fs.mkdirSync(userDataDir, { recursive: true });
    process.chdir(userDataDir);
  } catch (err) {
    console.error("Failed to switch cwd to userData:", err);
  }
}
dotenv.config();

// Single-instance lock: if a second copy starts (re-running shortcut while
// the tray icon is alive), bail out and surface the existing window instead.
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
  process.exit(0);
}

let mainWindow = null;
let tray = null;
let controller = null;
let isQuitting = false;

// Resolve icon — works in dev (electron/ + ../assets) AND packaged build
// (resources/app.asar.unpacked/assets OR resources/assets).
function resolveIconPath() {
  const candidates = [
    ...(process.platform === "win32"
      ? [
          path.join(__dirname, "..", "build", "icon.ico"),
          path.join(process.resourcesPath || "", "build", "icon.ico"),
        ]
      : []),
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
    frame: false,
    center: true,
    show: true,
    title: "LoL Tracker",
    backgroundColor: "#060910",
    ...(ICON_PATH ? { icon: ICON_PATH } : {}),
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  mainWindow.setMenuBarVisibility(false);
  mainWindow.on("maximize", () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send("evt:window-maximized", true);
    }
  });
  mainWindow.on("unmaximize", () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send("evt:window-maximized", false);
    }
  });
  mainWindow.once("ready-to-show", () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  });
  mainWindow.webContents.on("did-fail-load", (_e, code, desc, url) => {
    console.error(`[window] did-fail-load (${code}): ${desc} — ${url}`);
  });
  mainWindow.webContents.on("render-process-gone", (_e, details) => {
    console.error(`[window] render-process-gone:`, details);
  });
  mainWindow.loadFile(path.join(__dirname, "..", "renderer", "index.html"));

  mainWindow.on("close", (e) => {
    if (!isQuitting) {
      e.preventDefault();
      mainWindow.hide();
    }
  });
}

let latestDeceiveState = { proxyRunning: false, mode: "offline", activeConnections: 0 };

function rebuildTrayMenu() {
  if (!tray || tray.isDestroyed()) return;
  const d = latestDeceiveState || {};
  const modeLabel =
    d.mode === "offline"
      ? "Ẩn hoàn toàn (Offline)"
      : d.mode === "mobile"
        ? "Điện thoại (Mobile)"
        : "Hiện (Online)";
  const statusHeader = d.proxyRunning
    ? `Deceive: ${d.activeConnections > 0 ? "ĐANG HOẠT ĐỘNG" : "Đang chờ LoL"} · ${modeLabel}`
    : "Deceive: Chưa bật";

  const ctx = Menu.buildFromTemplate([
    { label: "Mở cửa sổ", click: () => showMainWindow() },
    { label: "🎮 Mở League of Legends", click: () => controller?.launchGame().catch(() => {}) },
    { label: "Đăng nhập Riot", click: () => { showMainWindow(); controller?.loginRiot(); } },
    { type: "separator" },
    { label: statusHeader, enabled: false },
    {
      label: "Mở LoL chế độ Ẩn (Deceive)",
      click: () => {
        showMainWindow();
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send("evt:deceive-changed", { ...d, openTab: true });
        }
      },
    },
    {
      label: "Ẩn hoàn toàn (Offline)",
      type: "radio",
      checked: d.mode === "offline",
      click: () => controller?.setDeceiveMode("offline"),
    },
    {
      label: "Hiện Điện thoại (Mobile)",
      type: "radio",
      checked: d.mode === "mobile",
      click: () => controller?.setDeceiveMode("mobile"),
    },
    {
      label: "Hiện Online (Tạm tắt ẩn)",
      type: "radio",
      checked: d.mode === "chat",
      click: () => controller?.setDeceiveMode("chat"),
    },
    { type: "separator" },
    { label: "Thoát", click: () => { isQuitting = true; app.quit(); } },
  ]);
  tray.setContextMenu(ctx);
  tray.setToolTip(
    d.proxyRunning && d.activeConnections > 0
      ? `LoL Tracker · Deceive (${modeLabel})`
      : "LoL Tracker",
  );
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
  rebuildTrayMenu();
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
  try {
    controller?.handleWindowShown?.();
  } catch {}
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
  try {
    createTray();
  } catch (err) {
    console.error("Tray init failed:", err);
  }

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
    onDeceiveChange: (snap) => {
      latestDeceiveState = snap;
      rebuildTrayMenu();
    },
    riotAuth: {
      reauthFromSession: () => riotAuth.reauthFromSession(),
      openRiotLoginWindow: () => riotAuth.openRiotLoginWindow({ parent: mainWindow }),
      hasRiotSessionCookies: () => riotAuth.hasRiotSessionCookies(),
      clearRiotSession: () => riotAuth.clearRiotSession(),
    },
  });

  ipcMain.handle("app:ping", () => "pong");
  ipcMain.handle("app:get-state", () => controller.getState());
  ipcMain.handle("app:get-config", () => controller.getConfig());
  ipcMain.handle("app:update-config", (_e, patch) => controller.updateConfig(patch));
  ipcMain.handle("app:get-friends", () => controller.getFriends());
  ipcMain.handle("app:update-watchlist", (_e, entries) => controller.updateWatchlist(entries));
  ipcMain.handle("app:get-match-history", (_e, opts) => controller.getMatchHistory(opts));
  ipcMain.handle("app:get-notifications", (_e, opts) => controller.getNotifications(opts));
  ipcMain.handle("app:clear-notifications", () => controller.clearNotifications());
  ipcMain.handle("app:get-rivals", () => controller.getRivals());
  ipcMain.handle("app:update-rival", (_e, payload) => controller.updateRivalAnnotation(payload));
  ipcMain.handle("app:delete-rival", (_e, key) => controller.deleteRival(key));
  ipcMain.handle("app:sync-rivals", (_e, count) => controller.syncRivalsFromHistory(count || 20));
  ipcMain.handle("app:get-self-today-stats", (_e, opts) => controller.getSelfTodayStats(opts));
  ipcMain.handle("app:deceive-status", () => controller.getDeceiveStatus());
  ipcMain.handle("app:deceive-launch", (_e, opts) => controller.launchDeceive(opts));
  ipcMain.handle("app:deceive-set-mode", (_e, mode) => controller.setDeceiveMode(mode));
  ipcMain.handle("app:deceive-stop", () => controller.stopDeceive());
  ipcMain.handle("app:deceive-lcu-status", (_e, opts) => controller.setLcuChatStatus(opts));
  ipcMain.handle("app:get-scout", () => controller.getLiveScout());
  ipcMain.handle("app:run-scout", (_e, opts) => controller.runLiveScout(opts || {}));
  ipcMain.handle("app:scout-friend-live", (_e, opts) => controller.scoutFriendLive(opts || {}));
  ipcMain.handle("app:launch-game", () => controller.launchGame());
  ipcMain.handle("app:riot-login", () => controller.loginRiot());
  ipcMain.handle("app:riot-logout", () => controller.logoutRiot());
  ipcMain.handle("win:minimize", () => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.minimize();
  });
  ipcMain.handle("win:toggle-maximize", () => {
    if (!mainWindow || mainWindow.isDestroyed()) return false;
    if (mainWindow.isMaximized()) mainWindow.unmaximize();
    else mainWindow.maximize();
    return mainWindow.isMaximized();
  });
  ipcMain.handle("win:close", () => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.close();
  });

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });

  // Wake & heal background XMPP/LCU connection after Windows sleep / Modern Standby / unlock
  powerMonitor.on("resume", () => {
    controller?.handleSystemResume?.();
  });
  powerMonitor.on("unlock-screen", () => {
    controller?.handleWindowShown?.();
  });

  controller.start().catch((err) => {
    console.error("Controller start failed:", err);
    showNativeNotification("Tool start failed", err.message);
  });
}

app.on("before-quit", () => {
  isQuitting = true;
  controller?.stopDeceive().catch(() => {});
});
app.on("window-all-closed", () => {
  if (process.platform !== "win32") app.quit();
});

main().catch((err) => {
  console.error("Fatal:", err);
  app.quit();
});
