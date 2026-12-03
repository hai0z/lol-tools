const { BrowserWindow, session, net } = require("electron");

const RIOT_AUTH_PARTITION = "persist:riot-auth";
const REDIRECT_URI = "http://localhost/redirect";
const AUTHORIZE_URL =
  "https://auth.riotgames.com/authorize" +
  "?client_id=riot-client" +
  "&nonce=1" +
  "&redirect_uri=" + encodeURIComponent(REDIRECT_URI) +
  "&response_type=token+id_token" +
  "&scope=openid+link+ban+lol_region+account";

let activeLoginPromise = null;
let activeLoginWindow = null;

function getRiotSession() {
  return session.fromPartition(RIOT_AUTH_PARTITION);
}

function parseTokenFromRedirect(url) {
  if (!url || !url.startsWith(REDIRECT_URI)) return null;
  const hashIdx = url.indexOf("#");
  if (hashIdx < 0) return null;
  const params = new URLSearchParams(url.slice(hashIdx + 1));
  const access_token = params.get("access_token");
  const id_token = params.get("id_token") || null;
  const expires_in = Number(params.get("expires_in") || 3600);
  if (!access_token || access_token.split(".").length !== 3) return null;
  return { access_token, id_token, expires_in };
}

async function hasRiotSessionCookies() {
  const ses = getRiotSession();
  const cookies = await ses.cookies.get({ url: "https://auth.riotgames.com" });
  const names = cookies.map((c) => c.name);
  return {
    hasSsid: names.includes("ssid"),
    cookieNames: names,
  };
}

// Silent reauth using Electron's persistent Chromium session (`persist:riot-auth`).
// Uses Chromium's native network stack + TLS fingerprint + automatic Set-Cookie storage.
// Returns `{ access_token, id_token, expires_in, source: "electron-session" }` on success,
// or `null` if no valid session exists / cookies expired (needs interactive login).
async function reauthFromSession() {
  const ses = getRiotSession();
  const { hasSsid } = await hasRiotSessionCookies();
  if (!hasSsid) return null;

  return new Promise((resolve, reject) => {
    let settled = false;
    let hops = 0;
    const done = (fn, val) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fn(val);
    };

    const req = net.request({
      url: AUTHORIZE_URL,
      method: "GET",
      session: ses,
      useSessionCookies: true,
      redirect: "manual",
    });

    const timer = setTimeout(() => {
      try { req.abort(); } catch {}
      done(reject, new Error("Riot silent reauth timeout"));
    }, 15_000);

    req.on("redirect", (_statusCode, _method, redirectUrl) => {
      const tokens = parseTokenFromRedirect(redirectUrl);
      if (tokens) {
        try { req.abort(); } catch {}
        ses.cookies.flushStore().catch(() => {});
        done(resolve, { ...tokens, source: "electron-session" });
        return;
      }
      if (redirectUrl && redirectUrl.startsWith("https://auth.riotgames.com/") && hops < 3) {
        hops++;
        try {
          req.followRedirect();
        } catch (err) {
          done(reject, err);
        }
        return;
      }
      // Redirected to authenticate.riotgames.com/login or similar => session expired.
      try { req.abort(); } catch {}
      done(resolve, null);
    });

    req.on("response", (res) => {
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => {
        if (res.statusCode === 200) {
          // Login HTML returned directly => cookies expired.
          done(resolve, null);
        } else {
          const body = Buffer.concat(chunks).toString("utf8").slice(0, 200);
          done(reject, new Error(`Riot silent reauth HTTP ${res.statusCode}: ${body}`));
        }
      });
    });

    req.on("error", (err) => {
      // Ignore abort errors after we already settled on redirect.
      done(reject, err);
    });

    req.end();
  });
}

// Opens an interactive Riot Sign-In BrowserWindow backed by `persist:riot-auth`.
// The user logs in directly (including 2FA / Remember Me). Once Riot redirects
// to `http://localhost/redirect#access_token=...`, the window closes and returns
// the fresh tokens while Chromium keeps the persistent `ssid` cookies for future
// background refreshes.
function openRiotLoginWindow({ parent = null } = {}) {
  if (activeLoginPromise) {
    if (activeLoginWindow && !activeLoginWindow.isDestroyed()) {
      if (activeLoginWindow.isMinimized()) activeLoginWindow.restore();
      activeLoginWindow.show();
      activeLoginWindow.focus();
    }
    return activeLoginPromise;
  }

  activeLoginPromise = new Promise((resolve) => {
    const ses = getRiotSession();
    let settled = false;

    const win = new BrowserWindow({
      width: 520,
      height: 740,
      minWidth: 420,
      minHeight: 560,
      parent: parent && !parent.isDestroyed() ? parent : undefined,
      title: "Đăng nhập Riot — LoL Tracker",
      backgroundColor: "#111218",
      autoHideMenuBar: true,
      webPreferences: {
        partition: RIOT_AUTH_PARTITION,
        contextIsolation: true,
        nodeIntegration: false,
      },
    });
    activeLoginWindow = win;
    win.setMenuBarVisibility(false);

    const cleanup = () => {
      try {
        ses.webRequest.onBeforeRedirect(null);
      } catch {}
      if (activeLoginWindow === win) activeLoginWindow = null;
      activeLoginPromise = null;
    };

    const finish = async (result) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (result.ok) {
        try { await ses.cookies.flushStore(); } catch {}
      }
      if (!win.isDestroyed()) {
        try { win.destroy(); } catch {}
      }
      resolve(result);
    };

    const tryHandleUrl = (url, preventEvent = null) => {
      if (!url || !url.startsWith(REDIRECT_URI)) return false;
      if (preventEvent) {
        try { preventEvent.preventDefault(); } catch {}
      }
      const tokens = parseTokenFromRedirect(url);
      if (tokens) {
        finish({ ok: true, tokens: { ...tokens, source: "electron-login" } });
        return true;
      }
      return false;
    };

    ses.webRequest.onBeforeRedirect(
      { urls: ["https://auth.riotgames.com/*", "https://authenticate.riotgames.com/*"] },
      (details) => {
        if (details.redirectURL && details.redirectURL.startsWith(REDIRECT_URI)) {
          tryHandleUrl(details.redirectURL);
        }
      },
    );

    win.webContents.on("will-redirect", (e, url) => {
      tryHandleUrl(url, e);
    });

    win.webContents.on("will-navigate", (e, url) => {
      tryHandleUrl(url, e);
    });

    win.webContents.on("did-fail-load", (_e, _errorCode, _errorDesc, validatedURL) => {
      tryHandleUrl(validatedURL);
    });

    win.on("closed", () => {
      finish({ ok: false, cancelled: true });
    });

    win.loadURL(AUTHORIZE_URL).catch((err) => {
      // ERR_ABORTED (-3) happens normally when we intercept redirect and destroy window.
      if (!settled && err?.code !== "ERR_ABORTED") {
        finish({ ok: false, error: err.message });
      }
    });
  });

  return activeLoginPromise;
}

async function clearRiotSession() {
  const ses = getRiotSession();
  await ses.clearStorageData({
    storages: ["cookies", "localstorage", "sessionstorage", "cachestorage"],
  });
  await ses.cookies.flushStore().catch(() => {});
}

module.exports = {
  RIOT_AUTH_PARTITION,
  AUTHORIZE_URL,
  reauthFromSession,
  openRiotLoginWindow,
  hasRiotSessionCookies,
  clearRiotSession,
};
