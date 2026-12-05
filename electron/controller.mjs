import fs from "node:fs/promises";
import path from "node:path";
import { readRiotCookies } from "../src/xmpp/cookies.js";
import { reauth, fetchPasToken, fetchEntitlementsToken, decodeJwtPayload } from "../src/xmpp/rso.js";
import { readLocalClientAccessToken, readLocalLcuSession } from "../src/xmpp/local-auth.js";
import {
  findLoLClientLockfile,
  readLoLLockfile,
  isLoLProductLockfilePresent,
  getActiveVanguardGames,
  LeagueClient,
} from "../src/xmpp/league-client.js";
import { RiotXmppClient } from "../src/xmpp/xmpp.js";
import { NameCache } from "../src/xmpp/namecache.js";
import { ChampionMap } from "../src/xmpp/champions.js";
import { ItemMap } from "../src/xmpp/items.js";
import { MatchHistoryClient, extractParticipant } from "../src/xmpp/matchhistory.js";
import { isInGame, queueLabel, summarizePresence } from "../src/xmpp/presence-detail.js";
import { rankInTeam, renderTeamTable } from "../src/xmpp/team-rank.js";
import { RivalDb } from "../src/xmpp/rival-db.js";
import { ChampSelectWatcher, extractAramChampSelect } from "../src/xmpp/champ-select-watcher.js";
import { LiveGameWatcher } from "../src/xmpp/live-game-watcher.js";
import { AutoAcceptManager } from "../src/xmpp/auto-accept.js";
import { Telegram } from "../src/telegram.js";
import { TelegramBot } from "../src/telegram-bot.js";
import { DeceiveService, setLcuChatStatus, launchLeagueDirect } from "../src/deceive/deceive-service.js";
import { LiveMatchScout } from "../src/xmpp/live-scout.js";
import { scoutFriendLiveGame } from "../src/xmpp/friend-live-game.js";

const CONFIG_PATH = path.resolve(process.cwd(), "app-config.json");
const WATCHLIST_PATH = path.resolve(process.cwd(), "watchlist.json");
const DECEIVE_CERT_PATH = path.resolve(process.cwd(), "deceive-cert.json");
const TRACKER_LOG_PATH = path.resolve(process.cwd(), "tracker.log");

const DEFAULT_CONFIG = {
  telegramEnabled: true,
  nativeNotificationsEnabled: true,
  autoAccept: false,
  showSelfStats: true,
  telegramBotToken: "",
  telegramChatId: "",
  theme: "demacia",
  uiVersion: "v1",
  heroStyle: "spotlight",
  regionChamps: {},
  deceiveMode: "offline",
  riotApiKey: "",
  riotPlatform: "vn2",
};

// The Controller owns ALL background work: token refresh, XMPP socket,
// match history fetches, and pushes events to the renderer via `sendToRenderer`.
//
// Renderer queries one-shot state via getState() / getFriends() / etc.
export class Controller {
  constructor({ sendToRenderer, showNativeNotification, riotAuth = null, onDeceiveChange = null }) {
    this.sendToRenderer = sendToRenderer;
    this.showNativeNotification = showNativeNotification;
    this.riotAuth = riotAuth;
    this.onDeceiveChange = onDeceiveChange;
    this.config = { ...DEFAULT_CONFIG };
    this.watchlistSet = new Set(); // lowercase "name#tag"

    this.nameCache = new NameCache({ log: () => { }, warn: () => { }, error: () => { } });
    this.championMap = new ChampionMap({ log: () => { }, warn: () => { }, error: () => { } });
    this.itemMap = new ItemMap({ log: () => { }, warn: () => { }, error: () => { } });
    this.rivalDb = new RivalDb({ logger: { log: (m) => this.#log(m), warn: (m) => this.#log(m) } });

    this.tokens = null;
    this.authState = "connecting"; // "connecting" | "connected" | "needs_login" | "error"
    this.authSource = null; // "electron-login" | "electron-session" | "lcu" | "riot-client" | "yaml"
    this.authError = null;
    this.selfAccount = null;
    this.selfIconId = null;
    this.selfLcuMe = null; // { gameName, tagLine, iconId, availability, gameStatus, statusMessage, updatedAt }
    this.currentMatchSide = null; // { phase, side, sideShort, sideLabel, modeLabel, championName, championIcon, championSplash, benchTop }
    this.selfChampSelect = null; // { phase: "champ-select", championId, championName, championIcon, championSplash, locked, modeLabel }
    this.selfLiveGame = null; // { phase: "in-game", championName, championIcon, championSplash, gameMode, modeLabel, startedAt }
    this.pendingAuthTokens = null;
    this.needsLoginNotified = false;
    this._forceReconnect = false;
    this._skipLocalAuth = false;
    this._lcuSessionActive = false;
    this._wakeResolvers = [];

    this.matchClient = null;
    this.xmpp = null;
    this.onlineFriends = new Map(); // puuid -> { gameName, tagLine, state, detail }
    this.recentMatches = []; // last N post-game entries
    this.toolLogs = []; // ring buffer
    this.notifications = []; // ring buffer of { id, ts, kind, title, body, lines, summary }
    this.notificationCounter = 0;

    // Track watchlisted friends' in-game gameId so we know which match ended.
    this.lastInGameId = new Map(); // puuid -> gameId
    this.postGameNotified = new Set(); // "puuid:gameId"

    // Telegram backup client — created lazily when config.telegramEnabled is on
    // and env has token + chat id.
    this.telegram = null;
    this.telegramBot = null;

    // Watchers — start in start(), stop/restart when config toggles
    this.champSelectWatcher = null;
    this.liveGameWatcher = null;
    this.autoAcceptManager = null;

    // Full Deceive Appear-Offline local proxy engine
    this.deceive = new DeceiveService({
      certCachePath: DECEIVE_CERT_PATH,
      getFallbackUpstreamHost: () => this.xmpp?.host || null,
      logger: {
        log: (m) => this.#log(m),
        warn: (m) => this.#log(m),
        error: (m) => this.#log(m),
      },
    });
    this.deceive.on("status-changed", (snap) => {
      this.#emit("evt:deceive-changed", snap);
      if (this.onDeceiveChange) {
        try { this.onDeceiveChange(snap); } catch {}
      }
    });

    // Live Match 5v5 Scout engine
    this.lastScout = null;
    this._scoutRunning = false;
    this._lastAutoScoutMatchId = null;
    this.liveScout = new LiveMatchScout({
      matchClientProvider: () => this.matchClient,
      championMap: this.championMap,
      rivalDb: this.rivalDb,
      nameCache: this.nameCache,
      getSelfPuuid: () => this.selfPuuid,
      getSelfAccount: () => this.selfAccount,
      logger: {
        log: (m) => this.#log(m),
        warn: (m) => this.#log(m),
        error: (m) => this.#log(m),
      },
    });
  }

  // ---- Public API used by IPC handlers ----

  getState() {
    return {
      ready:
        (!!this.tokens || this.authSource === "lcu-safe" || this.authSource === "vanguard-standby") &&
        this.authState === "connected",
      authState: this.authState,
      authSource: this.authSource,
      authError: this.authError,
      selfAccount: this.selfAccount,
      selfPuuid: this.selfPuuid || null,
      selfProfile: this.#buildSelfProfile(),
      lolRunning: Boolean(
        this._lcuSessionActive ||
          this.authSource === "vanguard-standby" ||
          this.selfLcuMe ||
          this.selfLiveGame ||
          this.selfChampSelect,
      ),
      currentMatchSide: this.currentMatchSide,
      selfChampSelect: this.selfChampSelect,
      selfLiveGame: this.selfLiveGame,
      deceive: this.deceive.getSnapshot(),
      onlineFriends: [...this.onlineFriends.entries()].map(([puuid, v]) => {
        const cached = this.nameCache.get(puuid);
        const gameName = cached?.gameName || v.gameName || null;
        const tagLine = cached?.tagLine || v.tagLine || "";
        const label = cached?.gameName ? this.nameCache.label(puuid) : v.label || this.nameCache.label(puuid);
        const iconId = cached?.iconId || v.iconId || null;
        const avatarUrl = iconId ? this.championMap.profileIconUrl(iconId) : null;
        return {
          puuid,
          ...v,
          gameName,
          tagLine,
          label,
          iconId,
          avatarUrl,
          watched: this.watchlistSet.has(label.trim().toLowerCase()),
        };
      }),
      recentMatches: this.recentMatches.slice(0, 20),
      tokenExpiresAt: this.tokenExpiresAt || null,
    };
  }

  async getDeceiveStatus() {
    return this.deceive.getFullStatus();
  }

  async launchDeceive(opts = {}) {
    // Drop any Cloud XMPP session BEFORE launching Riot/LoL so Vanguard never sees a competing session
    this.#dropCloudXmppForGameLaunch();
    const mode = opts?.mode || this.config.deceiveMode || "offline";
    if (mode !== this.config.deceiveMode) {
      this.config.deceiveMode = mode;
      await this.#saveConfig();
    }
    return this.deceive.launch({ ...opts, mode });
  }

  async setDeceiveMode(mode) {
    const res = this.deceive.setMode(mode);
    if (this.config.deceiveMode !== mode) {
      this.config.deceiveMode = mode;
      await this.#saveConfig();
    }
    return res;
  }

  async stopDeceive() {
    await this.deceive.stopProxy();
    return this.deceive.getFullStatus();
  }

  async setLcuChatStatus(opts = {}) {
    return setLcuChatStatus(opts);
  }

  async launchGame() {
    // Drop any Cloud XMPP session BEFORE launching Riot/LoL so Vanguard never sees a competing session
    this.#dropCloudXmppForGameLaunch();
    const res = await launchLeagueDirect({
      logger: {
        log: (m) => this.#log(m),
        warn: (m) => this.#log(m),
        error: (m) => this.#log(m),
      },
    });
    if (res?.launched) {
      setTimeout(() => this.#pollSelfLcuProfile().catch(() => {}), 8000);
    }
    return res;
  }

  #dropCloudXmppForGameLaunch() {
    this._pauseCloudXmppUntil = Math.max(this._pauseCloudXmppUntil || 0, Date.now() + 60_000);
    if (this.xmpp) {
      this.#log("[van185-guard] closing cloud XMPP before launching LoL Client");
      this.#requestReconnect();
    }
  }

  // Called when Windows wakes from sleep / Modern Standby or unlocks screen.
  handleSystemResume() {
    this._selfStatsCache = null;
    this.#log("[power] system resumed — refreshing connection state");
    // Never interrupt active Local LCU Mode or Vanguard Standby while a game is running
    if (this._lcuSessionActive || this.authSource === "lcu-safe" || this.authSource === "vanguard-standby") {
      this.#emit("evt:state-changed", { reason: "system-resume" });
      return;
    }
    this.#pollSelfLcuProfile().catch(() => {});
    if (this.xmpp || this.authState !== "connected") {
      this.#requestReconnect();
    } else {
      this.#emit("evt:state-changed", { reason: "system-resume" });
    }
  }

  // Called when user restores the window from System Tray.
  handleWindowShown() {
    if (this._lcuSessionActive || this.authSource === "lcu-safe" || this.authSource === "vanguard-standby") {
      this.#emit("evt:state-changed", { reason: "window-shown" });
      return;
    }
    this.#pollSelfLcuProfile().catch(() => {});
    // If Cloud XMPP socket has gone suspiciously silent (>95s with no data despite 45s keepalive)
    // or auth is stuck reconnecting, wake & reconnect immediately!
    const staleXmpp =
      this.xmpp && this.xmpp.lastDataAt > 0 && Date.now() - this.xmpp.lastDataAt > 95_000;
    if (staleXmpp || this.authState === "error") {
      this.#log("[tray-resume] stale/errored connection detected on window open — reconnecting");
      this.#requestReconnect();
    } else {
      this.#emit("evt:state-changed", { reason: "window-shown" });
    }
  }

  getLiveScout() {
    return this.lastScout;
  }

  async runLiveScout({ preferRecent = false, autoNotify = false } = {}) {
    if (this._scoutRunning) {
      return this.lastScout || { active: false, source: "loading" };
    }
    this._scoutRunning = true;
    this.#emit("evt:scout-updated", { ...(this.lastScout || {}), scanning: true });
    try {
      const report = await this.liveScout.scout({ preferRecent });
      this.lastScout = { ...report, scanning: false };
      this.#emit("evt:scout-updated", this.lastScout);

      // Push compact Telegram/Desktop scout alert once per live match when callouts exist
      if (
        autoNotify &&
        report?.active &&
        report.source === "live" &&
        report.matchId &&
        report.matchId !== this._lastAutoScoutMatchId &&
        (report.callouts?.length || 0) > 0
      ) {
        this._lastAutoScoutMatchId = report.matchId;
        const esc = (s) => this.#escapeTg(s);
        const lines = report.callouts.map((c) => `• ${c.text}`);
        const blueWr = report.blueSummary?.avgWinRate != null ? `${report.blueSummary.avgWinRate}%` : "—";
        const redWr = report.redSummary?.avgWinRate != null ? `${report.redSummary.avgWinRate}%` : "—";
        const htmlLines = [
          `<b>🔥 Soi Trận 5v5 — ${esc(report.modeLabel)}</b>`,
          `🔵 Phe Xanh WR TB: <b>${blueWr}</b>  |  🔴 Phe Đỏ WR TB: <b>${redWr}</b>`,
          "",
          ...report.callouts.map((c) => `• ${esc(c.text)}`),
        ];
        this.#pushNotification({
          kind: "system",
          title: `🔥 Soi Trận 5v5 (${report.modeLabel})`,
          summary: report.callouts[0].text,
          lines: [`🔵 Phe Xanh WR TB: ${blueWr}  |  🔴 Phe Đỏ WR TB: ${redWr}`, "", ...lines],
          telegramHtml: htmlLines.join("\n"),
        });
      }

      return this.lastScout;
    } catch (err) {
      this.#log(`[scout] failed: ${err.message}`);
      const fallback = {
        ...(this.lastScout || { active: false, source: "idle" }),
        scanning: false,
        error: err.message,
      };
      this.#emit("evt:scout-updated", fallback);
      throw err;
    } finally {
      this._scoutRunning = false;
    }
  }

  async scoutFriendLive({ riotId, apiKey = null, platform = null } = {}) {
    if (this._scoutRunning) {
      return this.lastScout || { active: false, source: "loading" };
    }
    this._scoutRunning = true;
    this.#emit("evt:scout-updated", { ...(this.lastScout || {}), scanning: true });
    try {
      const effectiveKey = String(apiKey ?? this.config.riotApiKey ?? "").trim();
      const effectivePlatform = String(platform ?? this.config.riotPlatform ?? "vn2").toLowerCase();
      const report = await scoutFriendLiveGame({
        riotId,
        apiKey: effectiveKey,
        platform: effectivePlatform,
        championMap: this.championMap,
        rivalDb: this.rivalDb,
        nameCache: this.nameCache,
      });
      this.lastScout = { ...report, scanning: false };
      this.#emit("evt:scout-updated", this.lastScout);
      return this.lastScout;
    } catch (err) {
      this.#log(`[friend-live] failed: ${err.message}`);
      const fallback = {
        ...(this.lastScout || { active: false, source: "friend-live" }),
        scanning: false,
        error: err.message,
      };
      this.#emit("evt:scout-updated", fallback);
      throw err;
    } finally {
      this._scoutRunning = false;
    }
  }

  async loginRiot() {
    if (!this.riotAuth?.openRiotLoginWindow) {
      return { ok: false, error: "Riot login không khả dụng trong môi trường này." };
    }
    this.#log("opening Riot login window");
    const res = await this.riotAuth.openRiotLoginWindow();
    if (!res?.ok || !res.tokens) {
      if (!res?.cancelled && res?.error) {
        this.#log(`Riot login failed: ${res.error}`);
      }
      return { ok: false, cancelled: !!res?.cancelled, error: res?.error || null };
    }

    this.pendingAuthTokens = res.tokens;
    if (res.tokens.id_token) {
      try {
        const idPl = decodeJwtPayload(res.tokens.id_token);
        if (idPl?.acct?.game_name) {
          this.selfAccount = idPl.acct.tag_line
            ? `${idPl.acct.game_name}#${idPl.acct.tag_line}`
            : idPl.acct.game_name;
        }
      } catch {}
    }
    this.needsLoginNotified = false;
    this._skipLocalAuth = false;
    if (this._lcuSessionActive || this.authSource === "vanguard-standby") {
      this.#log("Riot login succeeded — saved session for after game closes (staying in Vanguard-safe mode)");
      this.#emit("evt:state-changed", { reason: "riot-login-deferred" });
      return { ok: true, selfAccount: this.selfAccount };
    }
    this.authState = "connecting";
    this.authError = null;
    this.#log("Riot login succeeded — reconnecting XMPP");
    this.#requestReconnect();
    this.#emit("evt:state-changed", { reason: "riot-login" });
    return { ok: true, selfAccount: this.selfAccount };
  }

  async logoutRiot() {
    if (this.riotAuth?.clearRiotSession) {
      await this.riotAuth.clearRiotSession();
    }
    this.pendingAuthTokens = null;
    this.tokens = null;
    this.tokenExpiresAt = null;
    this.authSource = null;
    this.selfAccount = null;
    this.onlineFriends.clear();
    this.authState = "needs_login";
    this.authError = "Đã đăng xuất phiên Riot.";
    this.needsLoginNotified = true; // explicit logout — don't spam Telegram
    this._skipLocalAuth = true;
    this.#log("Riot session cleared");
    this.#requestReconnect();
    this.#emit("evt:state-changed", { reason: "riot-logout" });
    return { ok: true };
  }

  getConfig() {
    return { ...this.config };
  }

  async updateConfig(patch) {
    const prevAutoAccept = this.config.autoAccept;
    const prevTelegram = this.config.telegramEnabled;
    const prevTgToken = this.config.telegramBotToken;
    const prevTgChat = this.config.telegramChatId;
    this.config = { ...this.config, ...patch };
    await this.#saveConfig();

    // React to changes
    if (this.config.autoAccept !== prevAutoAccept) {
      if (this.config.autoAccept) this.#startAutoAccept();
      else this.#stopAutoAccept();
    }
    if (
      this.config.telegramEnabled !== prevTelegram ||
      this.config.telegramBotToken !== prevTgToken ||
      this.config.telegramChatId !== prevTgChat
    ) {
      this.#stopTelegramBot();
      this.#syncTelegramClient();
    }
    this.#log(`config updated`);
    return this.config;
  }

  #syncTelegramClient() {
    if (this.config.telegramEnabled) {
      // Prioritize config values, fallback to env
      const tok = this.config.telegramBotToken || process.env.TELEGRAM_BOT_TOKEN;
      const chat = this.config.telegramChatId || process.env.TELEGRAM_CHAT_ID;
      if (!tok || !chat) {
        this.#log("telegram enabled but token or chat ID missing");
        this.telegram = null;
        this.#stopTelegramBot();
        return;
      }
      this.telegram = new Telegram({ botToken: tok, chatId: chat, logger: { warn: (m) => this.#log(`[tg] ${m}`), error: (m) => this.#log(`[tg] ${m}`), log: () => { } } });
      this.#log("telegram backup enabled");

      // Start bot command handler
      this.#startTelegramBot(tok, chat);
    } else {
      this.telegram = null;
      this.#stopTelegramBot();
      this.#log("telegram backup disabled");
    }
  }

  #startTelegramBot(token, chatId) {
    if (this.telegramBot) return; // Already running

    this.telegramBot = new TelegramBot({
      botToken: token,
      chatId: chatId,
      getFriendsList: () => this.getFriends(),
      onWatchlistUpdate: (entries) => this.updateWatchlist(entries),
      logger: {
        log: (m) => this.#log(m),
        warn: (m) => this.#log(m),
      },
    });
    this.telegramBot.start();
    this.#log("telegram bot commands enabled");
  }

  #stopTelegramBot() {
    if (this.telegramBot) {
      this.telegramBot.stop();
      this.telegramBot = null;
      this.#log("telegram bot commands disabled");
    }
  }

  getFriends() {
    // Full friend list from name cache + which are in watchlist + which are online.
    const list = [];
    let missingIcons = 0;
    for (const [puuid, info] of this.nameCache.map) {
      const key = `${info.gameName}#${info.tagLine}`.toLowerCase();
      const onlineEntry = this.onlineFriends.get(puuid);
      const iconId = info.iconId || onlineEntry?.iconId || null;
      if (!iconId) missingIcons++;
      list.push({
        puuid,
        gameName: info.gameName,
        tagLine: info.tagLine,
        label: `${info.gameName}#${info.tagLine}`,
        iconId,
        avatarUrl: iconId ? this.championMap.profileIconUrl(iconId) : null,
        watched: this.watchlistSet.has(key),
        online: !!onlineEntry,
        state: onlineEntry?.state || null,
      });
    }
    // Only refresh missing Summoner Icons when LoL Client is open (Riot Client's
    // /chat/v4/friends doesn't return icon IDs anyway, and polling it wastes sockets).
    if (
      missingIcons > 0 &&
      this.authSource === "lcu-safe" &&
      Date.now() - (this._lastAvatarRefreshAt || 0) > 5 * 60_000
    ) {
      this._lastAvatarRefreshAt = Date.now();
      this.nameCache.refreshFromRiotClient().then((ok) => {
        if (ok) this.#emit("evt:state-changed", { reason: "avatars-refreshed" });
      }).catch(() => {});
    }
    list.sort((a, b) => {
      if (a.online !== b.online) return b.online - a.online;
      if (a.watched !== b.watched) return b.watched - a.watched;
      return a.gameName.localeCompare(b.gameName);
    });
    return list;
  }

  async updateWatchlist(entries) {
    this.watchlistSet = new Set(
      entries.map((e) => String(e).trim().toLowerCase()).filter(Boolean),
    );
    for (const entry of this.onlineFriends.values()) {
      entry.watched = this.watchlistSet.has((entry.label || "").trim().toLowerCase());
    }
    const payload = {
      _comment: "Friend nhận noti chi tiết. Sync từ Electron app.",
      watchlist: [...this.watchlistSet],
    };
    await fs.writeFile(WATCHLIST_PATH, JSON.stringify(payload, null, 2), "utf8");
    this.#log(`watchlist saved: ${this.watchlistSet.size} entries`);
    this.#emit("evt:state-changed", { reason: "watchlist" });
    return [...this.watchlistSet];
  }

  async getMatchHistory({ puuid, count = 10 } = {}) {
    if (!this.matchClient || !puuid) return [];
    try {
      const games = await this.matchClient.getSummaryByPuuid(puuid, count);
      return games.map((g) => {
        const p = extractParticipant(g, puuid);
        const j = g.json || {};
        const k = p?.kills ?? 0;
        const d = p?.deaths ?? 0;
        const a = p?.assists ?? 0;
        const kdaRatio = d === 0 ? (k + a) : (k + a) / d;
        const items = [0, 1, 2, 3, 4, 5]
          .map((i) => p?.[`item${i}`])
          .filter((id) => id && id !== 0)
          .map((id) => ({ id, name: this.itemMap?.name(id) || `Item ${id}` }));
        const trinket = p?.item6
          ? { id: p.item6, name: this.itemMap?.name(p.item6) || `Item ${p.item6}` }
          : null;
        return {
          matchId: g.metadata?.match_id,
          // Prefer absolute gameCreation / gameEndTimestamp (ms epoch) over metadata.timestamp.
          gameCreation: j.gameCreation || null,
          gameEndTimestamp: j.gameEndTimestamp || null,
          timestamp: j.gameEndTimestamp || j.gameCreation || g.metadata?.timestamp || null,
          champion: p?.championName,
          championId: p?.championId,
          championIcon: this.championMap?.iconUrl?.(p?.championId || p?.championName) || null,
          win: p?.win,
          kills: k,
          deaths: d,
          assists: a,
          kdaRatio,
          queueId: j.queueId,
          queueLabel: queueLabel(j.queueId) || null,
          gameMode: j.gameMode || null,
          duration: j.gameDuration || null,
          damage: p?.totalDamageDealtToChampions || 0,
          taken: p?.totalDamageTaken || 0,
          mitigated: p?.damageSelfMitigated || 0,
          goldEarned: p?.goldEarned || 0,
          cs: (p?.totalMinionsKilled || 0) + (p?.neutralMinionsKilled || 0),
          visionScore: p?.visionScore || 0,
          lane: p?.individualPosition || p?.lane || null,
          role: p?.role || null,
          summoner1Id: p?.summoner1Id || null,
          summoner2Id: p?.summoner2Id || null,
          items,
          trinket,
          // Friend's teammates for context (gameName#tagLine)
          teamId: p?.teamId || null,
        };
      });
    } catch (err) {
      this.#log(`match-history fetch fail: ${err.message}`);
      return [];
    }
  }

  getNotifications({ limit = 100 } = {}) {
    return this.notifications.slice(0, limit);
  }

  clearNotifications() {
    this.notifications = [];
    this.#emit("evt:state-changed", { reason: "notifications-cleared" });
  }

  // ---- Rivals ("Người cũ / Sổ thù vặt") ----

  getRivals() {
    return this.rivalDb.listAll().map((r) => ({
      ...r,
      topChamps: (r.topChamps || []).map((c) => ({
        ...c,
        icon: this.championMap.iconUrl(c.name),
      })),
    }));
  }

  async updateRivalAnnotation({ key, note, tag } = {}) {
    const res = this.rivalDb.setAnnotation(key, { note, tag });
    if (!res) return null;
    await this.rivalDb.save();
    this.#emit("evt:state-changed", { reason: "rival-updated" });
    return res;
  }

  async deleteRival(key) {
    const ok = this.rivalDb.remove(key);
    if (!ok) return false;
    await this.rivalDb.save();
    this.#emit("evt:state-changed", { reason: "rival-deleted" });
    return true;
  }

  async syncRivalsFromHistory(count = 20) {
    if (!this.matchClient || !this.selfPuuid) {
      return { ok: false, added: 0, total: this.rivalDb.size(), error: "Chưa kết nối tài khoản Riot." };
    }
    try {
      const games = await this.matchClient.getSummaryByPuuid(this.selfPuuid, count);
      let added = 0;
      for (const g of games || []) {
        added += this.rivalDb.upsertFromMatchEntry(g, this.selfPuuid);
      }
      if (added > 0) {
        await this.rivalDb.save();
        this.#log(`[rival-db] synced ${added} new encounter(s) from ${games.length} recent matches (total=${this.rivalDb.size()})`);
        this.#emit("evt:state-changed", { reason: "rivals-synced" });
      }
      return { ok: true, gamesScanned: games.length, added, total: this.rivalDb.size() };
    } catch (err) {
      this.#log(`[rival-db] history sync fail: ${err.message}`);
      return { ok: false, added: 0, total: this.rivalDb.size(), error: err.message };
    }
  }

  // ---- Personal Today / Recent Session Stats ----

  #summarizeSelfGames(rows) {
    const games = rows.length;
    if (games === 0) {
      return {
        games: 0, wins: 0, losses: 0, winRate: 0,
        avgKills: 0, avgDeaths: 0, avgAssists: 0, kdaRatio: 0,
        avgDamage: 0, streak: null, topChamp: null, history: [],
      };
    }
    let wins = 0, sumK = 0, sumD = 0, sumA = 0, sumDmg = 0;
    const champCounts = new Map();
    for (const m of rows) {
      if (m.win) wins++;
      sumK += m.k;
      sumD += m.d;
      sumA += m.a;
      sumDmg += m.damage;
      if (m.champion) {
        const cur = champCounts.get(m.champion) || { name: m.champion, icon: m.championIcon, games: 0, wins: 0 };
        cur.games++;
        if (m.win) cur.wins++;
        champCounts.set(m.champion, cur);
      }
    }
    // Current streak from newest match
    const firstWin = rows[0].win;
    let streakCount = 0;
    for (const m of rows) {
      if (m.win === firstWin) streakCount++;
      else break;
    }
    const topChamp = [...champCounts.values()].sort((a, b) => b.games - a.games || b.wins - a.wins)[0] || null;
    return {
      games,
      wins,
      losses: games - wins,
      winRate: wins / games,
      avgKills: sumK / games,
      avgDeaths: sumD / games,
      avgAssists: sumA / games,
      kdaRatio: sumD === 0 ? sumK + sumA : (sumK + sumA) / sumD,
      avgDamage: Math.round(sumDmg / games),
      streak: streakCount >= 2 ? { type: firstWin ? "win" : "loss", count: streakCount } : null,
      topChamp,
      history: rows.slice(0, 12),
    };
  }

  async getSelfTodayStats({ force = false } = {}) {
    if (!this.matchClient || !this.selfPuuid) {
      return { ready: false, today: this.#summarizeSelfGames([]), recent: this.#summarizeSelfGames([]) };
    }
    const now = Date.now();
    if (!force && this._selfStatsCache && now - this._selfStatsCache.fetchedAt < 2 * 60_000) {
      return this._selfStatsCache.value;
    }
    try {
      const rawGames = await this.matchClient.getSummaryByPuuid(this.selfPuuid, 20);
      const parsed = [];
      for (const g of rawGames) {
        const p = extractParticipant(g, this.selfPuuid);
        if (!p) continue;
        // Opportunistically cache own Summoner Profile Icon & Riot ID from latest match (works even when LoL Client is closed!)
        if (!this.selfIconId && Number(p.profileIcon) > 0) {
          this.selfIconId = Number(p.profileIcon);
          if (this.selfPuuid && p.riotIdGameName) {
            this.nameCache.mergeEntries([{
              puuid: this.selfPuuid,
              gameName: p.riotIdGameName,
              tagLine: p.riotIdTagline || "",
              iconId: this.selfIconId,
            }]).catch(() => {});
          }
          this.#emit("evt:state-changed", { reason: "self-icon-from-history" });
        }
        const j = g.json || {};
        const ts = j.gameEndTimestamp || j.gameCreation || g.metadata?.timestamp || 0;
        parsed.push({
          matchId: g.metadata?.match_id || null,
          timestamp: Number(ts) || 0,
          win: !!p.win,
          k: p.kills ?? 0,
          d: p.deaths ?? 0,
          a: p.assists ?? 0,
          damage: p.totalDamageDealtToChampions ?? 0,
          champion: p.championName || this.championMap.name(p.championId) || "?",
          championIcon: this.championMap.iconUrl(p.championId || p.championName),
          queueLabel: queueLabel(j.queueId) || null,
        });
      }
      parsed.sort((a, b) => b.timestamp - a.timestamp);

      const startOfToday = new Date();
      startOfToday.setHours(0, 0, 0, 0);
      const todayMs = startOfToday.getTime();
      const todayRows = parsed.filter((m) => m.timestamp >= todayMs);
      const recentRows = parsed.slice(0, 10);

      const value = {
        ready: true,
        fetchedAt: now,
        today: this.#summarizeSelfGames(todayRows),
        recent: this.#summarizeSelfGames(recentRows),
      };
      this._selfStatsCache = { fetchedAt: now, value };
      return value;
    } catch (err) {
      this.#log(`self today stats fail: ${err.message}`);
      return this._selfStatsCache?.value || {
        ready: false,
        error: err.message,
        today: this.#summarizeSelfGames([]),
        recent: this.#summarizeSelfGames([]),
      };
    }
  }

  // ---- Boot ----

  async start() {
    this.#log("controller starting");
    await this.#loadConfig();
    if (this.config.deceiveMode) {
      this.deceive.mode = this.config.deceiveMode;
    }
    await this.#loadWatchlist();
    this.#syncTelegramClient();
    await this.nameCache.load();
    await this.nameCache.refreshFromRiotClient();
    await this.championMap.load();
    await this.itemMap.load();
    await this.rivalDb.load();
    this.#log(`name cache: ${this.nameCache.map.size}, champions: ${Object.keys(this.championMap.map).length}, rivals: ${this.rivalDb.size()}`);

    // XMPP runs in its own loop — handles tokens + presence + reconnect.
    this.#xmppSessionLoop().catch((err) => {
      this.#log(`xmpp loop crashed: ${err.message}`);
    });

    // Champ select watcher — fires for ARAM notifications AND all-mode dynamic champion theme/splash.
    this.champSelectWatcher = new ChampSelectWatcher({
      logger: { log: () => { }, warn: () => { }, error: (m) => this.#log(`[cs-err] ${m}`) },
      onMyChampionChange: (payload) => this.#handleMyChampionChange(payload),
      onChampSelect: ({ session, queueId, isSwap }) => this.#handleChampSelect(session, queueId, isSwap),
      onChampSelectEnd: ({ nextPhase }) => this.#handleChampSelectEnd(nextPhase),
    });
    this.champSelectWatcher.start();

    // Live game watcher — detects entering/exiting live matches for Hero Splash, Rivals, 5v5 Scout & post-game stats.
    this.liveGameWatcher = new LiveGameWatcher({
      logger: { log: () => { }, warn: () => { }, error: (m) => this.#log(`[live-err] ${m}`) },
      onActiveGame: (payload) => this.#handleSelfActiveGame(payload),
      onGameStart: (payload) => this.#handleLiveGameStart(payload),
      onGameEnd: ({ championName, gameMode }) => this.#handleSelfGameEnd(championName, gameMode),
    });
    this.liveGameWatcher.start();

    // Lightweight self profile/status poller (reads LCU /lol-chat/v1/me every 10s when LoL Client is open)
    this.#pollSelfLcuProfile().catch(() => {});
    this._selfProfileTimer = setInterval(() => {
      this.#pollSelfLcuProfile().catch(() => {});
    }, 10_000);

    // Auto-accept: only start if config says so.
    if (this.config.autoAccept) {
      this.#startAutoAccept();
    }
  }

  #startAutoAccept() {
    if (this.autoAcceptManager) return;
    this.autoAcceptManager = new AutoAcceptManager({
      logger: { log: () => { }, warn: () => { }, error: (m) => this.#log(`[auto-accept] ${m}`) },
      onAcceptSuccess: () => this.#notify("✅ Auto-accept", "Đã accept queue"),
    });
    this.autoAcceptManager.start();
    this.#log("auto-accept enabled");
  }

  #stopAutoAccept() {
    if (this.autoAcceptManager) {
      this.autoAcceptManager.stop();
      this.autoAcceptManager = null;
      this.#log("auto-accept disabled");
    }
  }

  #handleMyChampionChange({ championId, locked, queueId }) {
    if (!championId) return;
    const championName = this.championMap.name(championId);
    const championIcon = this.championMap.iconUrl(championId);
    const championSplash = this.championMap.splashUrl(championId);
    const modeLabel = queueLabel(queueId) || "Chọn tướng";
    this.selfChampSelect = {
      phase: "champ-select",
      championId,
      championName,
      championIcon,
      championSplash,
      locked: !!locked,
      modeLabel,
      updatedAt: Date.now(),
    };
    this.#emit("evt:state-changed", { reason: "champ-select-pick" });
  }

  #handleChampSelectEnd(nextPhase) {
    // Keep champion splash + dynamic colors seamlessly when transitioning into Loading Screen / Game;
    // clear immediately if someone dodged or returned to lobby.
    if (nextPhase === "GameStart" || nextPhase === "InProgress") {
      const carry = this.selfChampSelect || this.currentMatchSide;
      this.selfChampSelect = null;
      if (this.currentMatchSide) {
        this.currentMatchSide = { ...this.currentMatchSide, phase: "in-game" };
      }
      if (carry && (carry.championName || carry.championSplash)) {
        this.selfLiveGame = {
          phase: "in-game",
          championName: carry.championName || null,
          championIcon: carry.championIcon || null,
          championSplash: carry.championSplash || null,
          gameMode: carry.modeLabel === "ARAM Hỗn Loạn" ? "KIWI" : "CLASSIC",
          modeLabel: carry.modeLabel || "Đang trong trận",
          startedAt: Date.now(),
        };
      }
      this.#emit("evt:state-changed", { reason: "champ-select-in-game" });
      // Auto-trigger 5v5 Live Scout the moment Loading Screen begins
      this.runLiveScout({ preferRecent: false, autoNotify: true }).catch(() => {});
      return;
    }
    const hadCs = !!(this.selfChampSelect || this.currentMatchSide?.phase === "champ-select");
    this.selfChampSelect = null;
    if (this.currentMatchSide?.phase === "champ-select") {
      this.currentMatchSide = null;
    }
    if (hadCs) {
      this.#emit("evt:state-changed", { reason: "champ-select-end" });
    }
  }

  async #handleChampSelect(session, queueId, isSwap) {
    const ARAM_MAYHEM_QUEUES = [2400, 2300, 3270];
    const ARAM_CLASSIC_QUEUES = [450];
    const info = extractAramChampSelect(session);
    const isMayhem = ARAM_MAYHEM_QUEUES.includes(queueId);
    const isClassicAram = ARAM_CLASSIC_QUEUES.includes(queueId);
    if (!isMayhem && !isClassicAram && !info.isAram) return;
    if (!info.isAram) return;

    const modeLabel = isMayhem ? "ARAM Hỗn Loạn" : "ARAM";
    const sideSuffix = info.sideShort ? ` · ${info.sideShort}` : "";
    const title = isSwap
      ? `🔄 Bạn vừa SWAP${sideSuffix}`
      : `⚔️ ${modeLabel}${sideSuffix}`;
    const lines = [];
    let summary = info.sideShort ? `${info.sideShort}` : "Champ Select";

    if (info.sideLabel) {
      lines.push(`Phe: ${info.sideLabel}`);
    }

    const myChampName = info.myChampionId ? this.championMap.name(info.myChampionId) : null;
    if (myChampName) {
      lines.push(`${isSwap ? "Tướng mới" : "Bạn random được"}: ${myChampName}`);
      summary = info.sideShort ? `${info.sideShort} · ${myChampName}` : myChampName;
    }

    const benchTop = info.benchIds.slice(0, 8).map((id) => ({
      name: this.championMap.name(id),
      icon: this.championMap.iconUrl(id),
    }));
    if (benchTop.length > 0) {
      lines.push("");
      lines.push(`📦 Bench (${info.benchIds.length}): ${benchTop.map((c) => c.name).join(" · ")}`);
    }

    const teammates = info.teamPicks
      .filter((p) => !p.isMe && p.championId > 0)
      .map((p) => this.championMap.name(p.championId));
    if (teammates.length > 0) {
      lines.push("");
      lines.push(`👥 Đồng đội: ${teammates.join(" · ")}`);
    }

    if (info.side) {
      this.currentMatchSide = {
        phase: "champ-select",
        side: info.side,
        sideShort: info.sideShort,
        sideLabel: info.sideLabel,
        modeLabel,
        championName: myChampName,
        championIcon: info.myChampionId ? this.championMap.iconUrl(info.myChampionId) : null,
        championSplash: info.myChampionId ? this.championMap.splashUrl(info.myChampionId) : null,
        benchTop,
        updatedAt: Date.now(),
      };
      this.#emit("evt:state-changed", { reason: "champ-select" });
    }

    this.#emit("evt:champ-select", { queueId, isSwap, modeLabel, info });
    this.#pushNotification({
      kind: "champ-select",
      title,
      summary,
      lines,
      telegramHtml: this.#formatChampSelectFull(info, isSwap, modeLabel),
    });
  }

  #formatChampSelectFull(info, isSwap, modeLabel = "ARAM") {
    const escape = (s) => String(s).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
    const sideSuffix = info.sideShort ? ` · ${info.sideShort}` : "";
    const header = isSwap
      ? `🔄 Bạn vừa SWAP — ${modeLabel}${sideSuffix}`
      : `⚔️ Champ Select — ${modeLabel}${sideSuffix}`;
    const lines = [`<b>${escape(header)}</b>`];
    if (info.sideLabel) {
      lines.push(`Phe: <b>${escape(info.sideLabel)}</b>`);
    }
    if (info.myChampionId) {
      const name = this.championMap.name(info.myChampionId);
      lines.push("");
      lines.push(`${isSwap ? "Tướng mới" : "Bạn random được"}: <b>${escape(name)}</b>`);
    }
    if (info.benchIds.length > 0) {
      const benchNames = info.benchIds.slice(0, 10).map((id) => escape(this.championMap.name(id)));
      lines.push("");
      lines.push(`<b>📦 Bench (${info.benchIds.length})</b>`);
      lines.push(benchNames.join(" · "));
    }
    const teammates = info.teamPicks
      .filter((p) => !p.isMe && p.championId > 0)
      .map((p) => escape(this.championMap.name(p.championId)));
    if (teammates.length > 0) {
      lines.push("");
      lines.push(`<b>👥 Đồng đội</b>`);
      lines.push(teammates.join(" · "));
    }
    return lines.join("\n");
  }

  // Fires when YOUR game ends (Live Client Data API stopped responding).
  // Always updates RivalDb from the finished match; pushes post-game notification if showSelfStats is on.
  async #handleSelfGameEnd(championName, gameMode) {
    this._selfStatsCache = null;
    const hadLive = !!(this.currentMatchSide || this.selfLiveGame || this.selfChampSelect);
    this.currentMatchSide = null;
    this.selfChampSelect = null;
    this.selfLiveGame = null;
    if (hadLive) {
      this.#emit("evt:state-changed", { reason: "game-end" });
    }

    // Re-assert Deceive hidden presence after post-game transition so friends never see a post-game online blip
    if (this.deceive?.proxyRunning && this.deceive.mode !== "chat") {
      setTimeout(() => this.deceive?.reapplyMode(), 2500);
      setTimeout(() => this.deceive?.reapplyMode(), 9000);
    }

    if (!this.selfPuuid) {
      this.#log("self post-game: no selfPuuid (token not decoded yet)");
      return;
    }

    if (!this.config.showSelfStats) {
      // Still record rivals silently ~30s after match ends
      setTimeout(() => {
        this.syncRivalsFromHistory(3).catch(() => {});
      }, 30_000);
      return;
    }

    this.#log(`[self] game ended (${championName}/${gameMode}) — fetching post-game in 30s`);
    // gameId=null means take the latest summary entry — Live API doesn't expose gameId.
    this.#fetchPostGameAndNotify(this.selfPuuid, "Bạn", null).catch((err) =>
      this.#log(`self post-game fail: ${err.message}`),
    );
  }

  // Scan BOTH teams in the current game for players the user has previously
  // played with or against. Pushes a rich notification grouping allies vs enemies.
  #checkRivalsInCurrentGame(allPlayers, myTeam, myRiotId = null) {
    if (!Array.isArray(allPlayers) || allPlayers.length === 0 || !myTeam) return;
    if (!this.rivalDb || this.rivalDb.size() === 0) return;
    const enemyTeam = myTeam === "ORDER" ? "CHAOS" : "ORDER";
    const selfKey = String(myRiotId || this.selfAccount || "").trim().toLowerCase();
    const allyHits = [];
    const enemyHits = [];
    for (const pl of allPlayers) {
      const gName = pl.riotIdGameName || (pl.riotId ? pl.riotId.split("#")[0] : "");
      const gTag = pl.riotIdTagLine || (pl.riotId && pl.riotId.includes("#") ? pl.riotId.split("#")[1] : "");
      if (!gName || !gTag) continue;
      const plKey = `${gName}#${gTag}`.toLowerCase();
      if (selfKey && (plKey === selfKey || gName.toLowerCase() === selfKey)) continue;
      const stats = this.rivalDb.stats(gName, gTag);
      if (!stats || stats.total === 0) continue;
      const isMyTeam = pl.team === myTeam;
      const hit = { player: pl, stats, isAlly: isMyTeam };
      if (pl.team === enemyTeam) enemyHits.push(hit);
      else if (isMyTeam) allyHits.push(hit);
    }
    if (allyHits.length === 0 && enemyHits.length === 0) return;

    // Sort each group by total games desc — most-encountered first.
    allyHits.sort((a, b) => b.stats.total - a.stats.total);
    enemyHits.sort((a, b) => b.stats.total - a.stats.total);

    const totalHits = allyHits.length + enemyHits.length;
    const bits = [];
    if (allyHits.length) bits.push(`${allyHits.length} đồng đội cũ`);
    if (enemyHits.length) bits.push(`${enemyHits.length} đối thủ cũ`);
    const summary = bits.join(", ");
    const lines = [];
    const htmlLines = [`<b>🔄 Gặp lại người cũ (${totalHits})</b>`];
    const esc = (s) => this.#escapeTg(s);

    const formatHit = (h, isAlly) => {
      const champNow = h.player.championName || "?";
      const total = h.stats.total;
      // Show the relevant W/L bucket — ally now: show their ally history; enemy now: their enemy history.
      const bucket = isAlly ? h.stats.asAlly : h.stats.asEnemy;
      const bucketLabel = isAlly ? "cùng team" : "đối đầu";
      const wl = bucket.games > 0 ? `${bucket.wins}W/${bucket.losses}L ${bucketLabel}` : "";
      const topChamp = h.stats.topChamps?.[0]?.name;
      const lastSeen = h.stats.lastSeen ? this.#relativeTime(h.stats.lastSeen) : "?";
      const tagBadge = h.stats.tag ? ` [${h.stats.tag}]` : "";
      const noteText = h.stats.note ? ` · Ghi chú: ${h.stats.note}` : "";
      const plain = `• ${h.stats.riotId}${tagBadge} (${champNow}) — ${total} trận${wl ? ", " + wl : ""}, gặp lần cuối ${lastSeen}${topChamp ? `, hay chơi ${topChamp}` : ""}${noteText}`;
      const html = [
        `• <b>${esc(h.stats.riotId)}</b>${tagBadge ? ` <code>${esc(h.stats.tag)}</code>` : ""} (${esc(champNow)}) — ${total} trận${wl ? `, ${wl}` : ""}`,
        `  Lần cuối ${esc(lastSeen)}${topChamp ? `, hay chơi <b>${esc(topChamp)}</b>` : ""}${h.stats.note ? `\n  📝 <i>${esc(h.stats.note)}</i>` : ""}`,
      ];
      return { plain, html };
    };

    if (allyHits.length > 0) {
      lines.push(`🤝 Đồng đội cũ (${allyHits.length}):`);
      htmlLines.push("", `<b>🤝 Đồng đội cũ (${allyHits.length})</b>`);
      for (const h of allyHits) {
        const f = formatHit(h, true);
        lines.push(f.plain);
        htmlLines.push(...f.html);
      }
    }
    if (enemyHits.length > 0) {
      if (allyHits.length > 0) lines.push("");
      lines.push(`⚔️ Đối thủ cũ (${enemyHits.length}):`);
      htmlLines.push("", `<b>⚔️ Đối thủ cũ (${enemyHits.length})</b>`);
      for (const h of enemyHits) {
        const f = formatHit(h, false);
        lines.push(f.plain);
        htmlLines.push(...f.html);
      }
    }

    this.#pushNotification({
      kind: "system",
      title: "🔄 Gặp lại người cũ",
      summary,
      lines,
      telegramHtml: htmlLines.join("\n"),
    });
  }

  #relativeTime(ts) {
    const ms = Date.now() - ts;
    const mins = Math.floor(ms / 60000);
    if (mins < 60) return `${mins} phút trước`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) return `${hours} giờ trước`;
    const days = Math.floor(hours / 24);
    if (days < 30) return `${days} ngày trước`;
    const months = Math.floor(days / 30);
    return `${months} tháng trước`;
  }

  #buildSelfProfile() {
    const cached = this.selfPuuid ? this.nameCache.get(this.selfPuuid) : null;
    const rawAccount = this.selfAccount || (cached?.gameName ? this.nameCache.label(this.selfPuuid) : "");
    const [acctName, acctTag] = String(rawAccount || "").split("#");

    const gameName = this.selfLcuMe?.gameName || acctName || cached?.gameName || "Chưa kết nối";
    const tagLine = this.selfLcuMe?.tagLine || acctTag || cached?.tagLine || "";
    const iconId = this.selfLcuMe?.iconId || this.selfIconId || cached?.iconId || null;
    const avatarUrl = iconId ? this.championMap.profileIconUrl(iconId) : null;

    let statusText = "Chưa kết nối";
    let statusTone = "offline";

    const deceiveSnap = this.deceive?.getSnapshot?.() || null;
    const deceiveHiding = !!(deceiveSnap?.proxyRunning && deceiveSnap.mode !== "chat");

    if (this.selfLiveGame) {
      const bits = ["Đang trong trận"];
      if (this.selfLiveGame.championName) bits.push(this.selfLiveGame.championName);
      if (this.selfLiveGame.modeLabel) bits.push(this.selfLiveGame.modeLabel);
      statusText = bits.join(" · ");
      statusTone = "ingame";
    } else if (this.selfChampSelect || this.currentMatchSide?.phase === "champ-select") {
      const cs = this.selfChampSelect || this.currentMatchSide;
      const bits = [cs.locked === false ? "Đang chọn" : "Chọn tướng"];
      if (cs.championName) bits.push(cs.championName);
      else if (cs.modeLabel) bits.push(cs.modeLabel);
      statusText = bits.join(" · ");
      statusTone = "champselect";
    } else if (this.selfLcuMe) {
      const gs = String(this.selfLcuMe.gameStatus || "").toLowerCase();
      const av = String(this.selfLcuMe.availability || "").toLowerCase();
      if (gs === "ingame" || gs === "spectating") {
        statusText = "Đang trong trận";
        statusTone = "ingame";
      } else if (gs === "championselect" || gs === "champselect") {
        statusText = "Đang chọn tướng";
        statusTone = "champselect";
      } else if (gs === "inqueue" || gs === "matchmaking") {
        statusText = "Đang tìm trận";
        statusTone = "away";
      } else if (gs.includes("lobby") || gs.startsWith("hosting_")) {
        statusText = deceiveHiding
          ? (deceiveSnap.mode === "mobile" ? "Phòng chờ · Giả Mobile" : "Phòng chờ · Ẩn Offline")
          : "Trong phòng chờ";
        statusTone = deceiveHiding ? "deceive" : "online";
      } else if (deceiveHiding) {
        statusText = deceiveSnap.mode === "mobile" ? "Giả Mobile (Deceive)" : "Đang ẩn Offline";
        statusTone = "deceive";
      } else if (av === "dnd") {
        statusText = "Đang trong trận";
        statusTone = "ingame";
      } else if (av === "away") {
        statusText = "Treo máy (AFK)";
        statusTone = "away";
      } else if (av === "mobile") {
        statusText = "Riot Mobile";
        statusTone = "deceive";
      } else if (av === "chat") {
        statusText = "Đang Online";
        statusTone = "online";
      } else {
        statusText = "Ngoại tuyến";
        statusTone = "offline";
      }
    } else if (deceiveHiding) {
      statusText = deceiveSnap.mode === "mobile" ? "Giả Mobile (Deceive)" : "Đang ẩn Offline";
      statusTone = "deceive";
    } else if (this.authState === "connected") {
      statusText = "Ngoại tuyến · Client tắt";
      statusTone = "offline";
    }

    return {
      gameName,
      tagLine,
      iconId,
      avatarUrl,
      statusText,
      statusTone,
      statusMessage: this.selfLcuMe?.statusMessage || "",
    };
  }

  async #pollSelfLcuProfile() {
    // When Local LCU Mode is active, #runLocalLcuSession() already polls /lol-chat/v1/me
    // on its own cadence — skip duplicate requests here to keep LCU traffic minimal.
    if (this._lcuSessionActive) return;
    try {
      const lolLock = await findLoLClientLockfile();
      if (!lolLock) {
        if (this.selfLcuMe) {
          this.selfLcuMe = null;
          this.#emit("evt:state-changed", { reason: "lcu-closed" });
        }
        return;
      }
      const lock = await readLoLLockfile(lolLock);
      const lcu = new LeagueClient({ port: lock.port, password: lock.password, logger: { log: () => {}, warn: () => {}, error: () => {} } });
      const me = await lcu.get("/lol-chat/v1/me");
      this.#applySelfLcuMe(me);
    } catch {
      if (this.selfLcuMe) {
        this.selfLcuMe = null;
        this.#emit("evt:state-changed", { reason: "lcu-unreachable" });
      }
    }
  }

  #applySelfLcuMe(me) {
    if (!me) return;
    const next = {
      gameName: me.gameName || me.name || null,
      tagLine: me.gameTag || "",
      iconId: Number(me.icon) > 0 ? Number(me.icon) : null,
      availability: me.availability || null,
      gameStatus: me.lol?.gameStatus || null,
      statusMessage: me.statusMessage || "",
    };
    if (next.iconId) this.selfIconId = next.iconId;
    if (next.gameName && !this.selfAccount) {
      this.selfAccount = next.tagLine ? `${next.gameName}#${next.tagLine}` : next.gameName;
    }
    if (me.puuid && next.gameName && next.iconId) {
      this.nameCache.mergeEntries([{
        puuid: me.puuid,
        gameName: next.gameName,
        tagLine: next.tagLine,
        iconId: next.iconId,
      }]).catch(() => {});
    }
    const prev = this.selfLcuMe;
    const changed =
      !prev ||
      prev.gameName !== next.gameName ||
      prev.tagLine !== next.tagLine ||
      prev.iconId !== next.iconId ||
      prev.availability !== next.availability ||
      prev.gameStatus !== next.gameStatus ||
      prev.statusMessage !== next.statusMessage;
    this.selfLcuMe = next;
    if (changed) {
      this.#emit("evt:state-changed", { reason: "self-lcu-profile" });
    }
  }

  #modeLabelFromGameMode(gameMode) {
    const m = String(gameMode || "").toUpperCase();
    if (m === "KIWI") return "ARAM Hỗn Loạn";
    if (m === "ARAM") return "ARAM";
    if (m === "CHERRY") return "Võ Đài";
    if (m === "SWIFTPLAY") return "Đấu Nhanh";
    if (m === "URF" || m === "ARURF") return "URF";
    if (m === "ULTBOOK") return "Sách Phép";
    if (m === "CLASSIC") return "Summoner's Rift";
    return m || "Đang trong trận";
  }

  #handleSelfActiveGame({ championName, rawChampionName, gameMode, gameTime }) {
    const key = rawChampionName || championName;
    const champId = this.championMap.idByInternalName(key);
    const cleanName = (champId ? this.championMap.name(champId) : null) || championName || null;
    const championIcon = this.championMap.iconUrl(champId || key);
    const championSplash = this.championMap.splashUrl(champId || key);
    this.selfChampSelect = null;
    this.selfLiveGame = {
      phase: "in-game",
      championName: cleanName,
      championIcon,
      championSplash,
      gameMode: gameMode || "CLASSIC",
      modeLabel: this.#modeLabelFromGameMode(gameMode),
      startedAt: Date.now() - Math.floor((gameTime || 0) * 1000),
    };
    // Belt-and-suspenders: if Cloud XMPP was somehow still open when live game port 2999 appeared, drop it immediately!
    if (this.xmpp) {
      this.#log("[van185-guard] Live Client API (2999) detected — dropping cloud XMPP immediately");
      this.#requestReconnect();
    }
    this.#emit("evt:state-changed", { reason: "self-active-game" });
  }

  async #handleLiveGameStart({ championName, rawChampionName, gameMode, allPlayers, myTeam, myRiotId }) {
    // Update live side indicator for ARAM / ARAM Mayhem (ORDER = Blue, CHAOS = Red).
    if ((myTeam === "ORDER" || myTeam === "CHAOS") && (gameMode === "ARAM" || gameMode === "KIWI")) {
      const side = myTeam === "ORDER" ? "blue" : "red";
      const key = rawChampionName || championName;
      const champIdForSide = this.championMap.idByInternalName(key);
      const champNameClean = champIdForSide ? this.championMap.name(champIdForSide) : championName;
      this.currentMatchSide = {
        phase: "in-game",
        side,
        sideShort: side === "blue" ? "🔵 Phe Xanh" : "🔴 Phe Đỏ",
        sideLabel: side === "blue" ? "🔵 Phe Xanh (Dưới-Trái)" : "🔴 Phe Đỏ (Trên-Phải)",
        modeLabel: gameMode === "KIWI" ? "ARAM Hỗn Loạn" : "ARAM",
        championName: champNameClean || null,
        championIcon: this.championMap.iconUrl(champIdForSide || key),
        championSplash: this.championMap.splashUrl(champIdForSide || key),
        benchTop: [],
        updatedAt: Date.now(),
      };
      this.#emit("evt:state-changed", { reason: "live-game-start" });
    }

    // Rival check: any mode, any queue.
    this.#checkRivalsInCurrentGame(allPlayers, myTeam, myRiotId);

    // Ensure 5v5 Live Scout is populated when entering game (in case user wasn't in ARAM champ select)
    if (!this.lastScout || this.lastScout.source !== "live" || Date.now() - (this.lastScout.scannedAt || 0) > 60_000) {
      this.runLiveScout({ preferRecent: false, autoNotify: true }).catch(() => {});
    }
  }

  // ---- Internal ----

  async #loadConfig() {
    try {
      const raw = await fs.readFile(CONFIG_PATH, "utf8");
      this.config = { ...DEFAULT_CONFIG, ...JSON.parse(raw) };
    } catch (err) {
      if (err.code !== "ENOENT") this.#log(`config load: ${err.message}`);
    }
  }

  async #saveConfig() {
    await fs.writeFile(CONFIG_PATH, JSON.stringify(this.config, null, 2), "utf8");
  }

  async #loadWatchlist() {
    try {
      const raw = await fs.readFile(WATCHLIST_PATH, "utf8");
      const obj = JSON.parse(raw);
      const list = Array.isArray(obj) ? obj : obj.watchlist || [];
      for (const e of list) {
        if (typeof e !== "string" || e.startsWith("_")) continue;
        this.watchlistSet.add(e.trim().toLowerCase());
      }
    } catch (err) {
      if (err.code !== "ENOENT") this.#log(`watchlist load: ${err.message}`);
    }
  }

  #requestReconnect() {
    this._forceReconnect = true;
    if (this.xmpp) {
      try { this.xmpp.close(); } catch { }
    }
    const resolvers = this._wakeResolvers.splice(0);
    for (const r of resolvers) {
      try { r(); } catch { }
    }
  }

  #sleepInterruptible(ms) {
    return new Promise((resolve) => {
      const done = () => {
        clearTimeout(timer);
        const idx = this._wakeResolvers.indexOf(done);
        if (idx >= 0) this._wakeResolvers.splice(idx, 1);
        resolve();
      };
      const timer = setTimeout(done, ms);
      this._wakeResolvers.push(done);
    });
  }

  // Unified Vanguard / Riot game activity detector.
  // Combines 4 signals so NO gap can ever slip through:
  //   1. LCU lockfile (D:\Riot Games\League of Legends\lockfile, discovered via RiotClientInstalls.json + C..H)
  //   2. Riot Client product lockfile (C:\ProgramData\Riot Games\Metadata\league_of_legends.live\*.lockfile — appears 20-30s BEFORE LCU!)
  //   3. Live Client Data API active game state (127.0.0.1:2999 -> this.selfLiveGame)
  //   4. Running Windows processes (LeagueClient.exe, LeagueClientUx.exe, League of Legends.exe, VALORANT*)
  async #detectVanguardActivity({ checkProcess = true, forceProcess = false } = {}) {
    const [lolLockPath, productLockActive] = await Promise.all([
      findLoLClientLockfile().catch(() => null),
      isLoLProductLockfilePresent().catch(() => false),
    ]);
    const liveGameActive = Boolean(this.selfLiveGame);

    let procs = {
      leagueClientRunning: false,
      leagueGameRunning: false,
      valorantRunning: false,
      anyVanguardGameRunning: false,
    };
    if (checkProcess || (!lolLockPath && !productLockActive)) {
      procs = await getActiveVanguardGames({ force: forceProcess }).catch(() => procs);
    }

    const active = Boolean(
      lolLockPath || productLockActive || liveGameActive || procs.anyVanguardGameRunning,
    );
    const reasons = [];
    if (lolLockPath) reasons.push("lcu-lockfile");
    if (productLockActive) reasons.push("product-lockfile");
    if (liveGameActive) reasons.push("live-api");
    if (procs.leagueClientRunning) reasons.push("LeagueClient.exe");
    if (procs.leagueGameRunning) reasons.push("League of Legends.exe");
    if (procs.valorantRunning) reasons.push("VALORANT");

    return {
      active,
      lolLockPath,
      productLockActive,
      liveGameActive,
      ...procs,
      reason: reasons.join("+") || "none",
    };
  }

  // Cloud XMPP auth resolution order (ONLY invoked when ALL Vanguard games are CLOSED;
  // when LoL Client or game is open, Local LCU / Vanguard Standby handles everything safely!).
  //   1. Fresh tokens just returned from interactive Electron Riot login window.
  //   2. Electron persistent Riot session (`persist:riot-auth`) — isolated cookie jar,
  //      NEVER touches Riot Client's own RSO session or RiotGamesPrivateSettings.yaml!
  //   3. (Headless/CLI-only fallback when this.riotAuth is absent): local API / YAML.
  async #acquireTokens() {
    // UNCONDITIONAL hard safety barrier (cannot be bypassed by _skipLocalAuth):
    // NEVER perform external RSO OAuth /authorize while any Vanguard game is booting or running.
    const vg = await this.#detectVanguardActivity({ checkProcess: true, forceProcess: true });
    if (vg.active) {
      const err = new Error(`Vanguard game active (${vg.reason}) — cloud auth blocked`);
      err.code = "VANGUARD_GAME_ACTIVE";
      throw err;
    }

    // 1. Fresh interactive login token
    if (this.pendingAuthTokens) {
      const t = this.pendingAuthTokens;
      this.pendingAuthTokens = null;
      try {
        const pl = decodeJwtPayload(t.access_token);
        if (!pl?.exp || pl.exp * 1000 > Date.now() + 60_000) {
          return t;
        }
      } catch { }
    }

    // 2. Electron persistent Riot session (isolated partition, self-renewing 24/7 while game is closed!)
    if (this.riotAuth?.reauthFromSession) {
      try {
        const t = await this.riotAuth.reauthFromSession();
        if (t?.access_token) return t;
      } catch (err) {
        this.#log(`electron session reauth failed: ${err.message}`);
      }
      // In desktop Electron builds, NEVER steal Riot Client's own local RSO access token or
      // touch RiotGamesPrivateSettings.yaml cookies — doing so competes with Riot Client's
      // Vanguard session! Prompt the user to sign into the app's isolated login instead.
      const err = new Error("Cần đăng nhập Riot trong app để theo dõi bạn bè khi tắt game.");
      err.code = "NEEDS_LOGIN";
      throw err;
    }

    // 3. Headless/CLI-only fallbacks (only when running outside Electron)
    if (!this._skipLocalAuth) {
      try {
        const t = await readLocalClientAccessToken();
        if (t?.access_token) return t;
      } catch (err) {
        this.#log(`local client auth failed: ${err.message}`);
      }
      try {
        const cookies = await readRiotCookies();
        if (cookies.some((c) => c.name === "ssid")) {
          const t = await reauth(cookies);
          return { ...t, source: "yaml" };
        }
      } catch (err) {
        this.#log(`legacy yaml reauth failed: ${err.message}`);
      }
    }

    const err = new Error("Cần đăng nhập Riot trong app để theo dõi bạn bè khi tắt game.");
    err.code = "NEEDS_LOGIN";
    throw err;
  }

  async #xmppSessionLoop() {
    // Outer loop — token refresh / reconnect forever.
    while (true) {
      this._forceReconnect = false;
      try {
        await this.#runOneSession();
      } catch (err) {
        if (err?.code === "VANGUARD_GAME_ACTIVE") {
          this.#log(`[van185-guard] ${err.message}`);
          await this.#sleepInterruptible(500);
          continue;
        }

        const isAuthExpired =
          err?.code === "NEEDS_LOGIN" ||
          err.message.includes("cookies likely expired") ||
          err.message.includes("RSO reauth") ||
          err.message.includes("No fragment in redirect");

        this.#log(`session error: ${err.message}`);

        if (isAuthExpired) {
          this.tokens = null;
          this.tokenExpiresAt = null;
          this.authSource = null;
          this.authState = "needs_login";
          this.authError = "Phiên Riot chưa đăng nhập hoặc đã hết hạn. Bấm 'Đăng nhập Riot' trong app.";
          this.#emit("evt:state-changed", { reason: "needs-login" });

          if (!this.needsLoginNotified) {
            this.needsLoginNotified = true;
            this.#notify(
              "⚠️ Cần đăng nhập Riot",
              "Mở app LoL Tracker và bấm 'Đăng nhập Riot' để tiếp tục theo dõi.",
            );
          }
          // Re-check every 15s (e.g. if user launches LoL -> switch to LCU immediately), or wake on login.
          await this.#sleepInterruptible(15_000);
        } else {
          this.authState = "error";
          this.authError = err.message;
          this.#emit("evt:state-changed", { reason: "session-error" });
          await this.#sleepInterruptible(15_000);
        }
      }
    }
  }

  async #runOneSession() {
    // =========================================================================
    // VAN 185-SAFE ARCHITECTURE:
    // Whenever ANY Vanguard game (League Client, League of Legends.exe in-game,
    // product launch lockfile, or VALORANT) is launching or running:
    //   - NEVER open a Cloud RiotXmppClient socket
    //   - NEVER call auth.riotgames.com/authorize, PAS, or external Entitlements
    //   - NEVER hold idle keep-alive sockets on LCU or Riot Client RemotingServer
    // Instead, run 100% Local LCU Mode (or Vanguard Standby if client is hidden
    // during gameplay) using short-lived Connection: close requests (max 2 sockets).
    // =========================================================================
    const vg = await this.#detectVanguardActivity({ checkProcess: true });
    if (vg.lolLockPath) {
      await this.#runLocalLcuSession(vg.lolLockPath);
      return;
    }
    if (vg.active) {
      await this.#runVanguardStandby(vg);
      return;
    }

    // Launch grace window OR post-game 15s cooldown: wait cleanly before Cloud XMPP.
    if (this._pauseCloudXmppUntil && Date.now() < this._pauseCloudXmppUntil) {
      const remaining = Math.ceil((this._pauseCloudXmppUntil - Date.now()) / 1000);
      this.authSource = "vanguard-standby";
      this.authState = "connected";
      this.authError = null;
      this.#emit("evt:state-changed", { reason: "vanguard-cooldown", remaining });
      await this.#sleepInterruptible(2500);
      return;
    }

    this.authState = "connecting";
    this.authError = null;
    this.#emit("evt:state-changed", { reason: "connecting" });

    const tokens = await this.#acquireTokens();
    const pas = await fetchPasToken(tokens.access_token);
    const ent = await fetchEntitlementsToken(tokens.access_token);

    // Pre-connect race barrier: if LoL / Valorant started launching during the
    // 1-2s token/PAS/entitlements fetch above, ABORT before opening Cloud XMPP!
    const vgPreConnect = await this.#detectVanguardActivity({ checkProcess: true, forceProcess: true });
    if (vgPreConnect.active) {
      this.#log(`[van185-guard] Vanguard game started during token fetch (${vgPreConnect.reason}) — skipping Cloud XMPP`);
      return;
    }

    const pasPayload = decodeJwtPayload(pas);
    this.tokens = { accessToken: tokens.access_token, pasToken: pas, entitlementsToken: ent };
    this.authSource = tokens.source || "unknown";
    this.tokenExpiresAt = Date.now() + tokens.expires_in * 1000;
    const accessPayload = decodeJwtPayload(tokens.access_token);
    this.selfPuuid = accessPayload?.sub || null;

    if (tokens.id_token) {
      try {
        const idPl = decodeJwtPayload(tokens.id_token);
        if (idPl?.acct?.game_name) {
          this.selfAccount = idPl.acct.tag_line
            ? `${idPl.acct.game_name}#${idPl.acct.tag_line}`
            : idPl.acct.game_name;
        }
      } catch { }
    } else if (!this.selfAccount && this.selfPuuid) {
      const cached = this.nameCache.get(this.selfPuuid);
      if (cached?.gameName) {
        this.selfAccount = cached.tagLine ? `${cached.gameName}#${cached.tagLine}` : cached.gameName;
      }
    }

    this.#log(`tokens acquired via ${this.authSource} (affinity=${pasPayload.affinity}, exp=${tokens.expires_in}s${this.selfPuuid ? ", self=" + this.selfPuuid.slice(0, 8) : ""})`);
    this.#emit("evt:state-changed", { reason: "tokens" });

    this.matchClient = new MatchHistoryClient({
      accessToken: tokens.access_token,
      entitlementsToken: ent,
      platformId: "vn2",
    });

    // Auto-backfill RivalDb once per app boot from your recent 20 matches
    if (!this._rivalsBootSynced && this.selfPuuid) {
      this._rivalsBootSynced = true;
      this.syncRivalsFromHistory(20).catch(() => {});
    }

    const refreshAt = Date.now() + Math.max(60_000, tokens.expires_in * 1000 - 10 * 60_000);

    const xmpp = new RiotXmppClient({
      accessToken: tokens.access_token,
      pasToken: pas,
      logger: { log: () => { }, warn: () => { }, error: () => { } },
    });
    this.xmpp = xmpp;

    const sessionSeenPuuids = new Set();
    xmpp.on("presence", (p) => {
      if (p?.puuid && p?.lol && (p.lol.state === "chat" || p.lol.state === "away" || p.lol.state === "dnd")) {
        sessionSeenPuuids.add(p.puuid);
      }
      this.#handlePresence(p);
    });

    let closed = false;
    xmpp.on("close", () => { closed = true; });
    xmpp.on("error", () => { closed = true; });

    // Guard readyPromise with close/error/timeout so #runOneSession can NEVER hang forever
    const readyPromise = new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        cleanup();
        reject(new Error("XMPP ready timeout (20s)"));
      }, 20_000);
      const onReady = () => { cleanup(); resolve(); };
      const onClose = () => { cleanup(); reject(new Error("XMPP closed before ready")); };
      const onErr = (err) => { cleanup(); reject(err || new Error("XMPP error before ready")); };
      const cleanup = () => {
        clearTimeout(timer);
        xmpp.off("ready", onReady);
        xmpp.off("close", onClose);
        xmpp.off("error", onErr);
      };
      xmpp.once("ready", onReady);
      xmpp.once("close", onClose);
      xmpp.once("error", onErr);
    });
    await xmpp.connect();
    await readyPromise;
    try {
      const roster = await xmpp.fetchRoster();
      if (Array.isArray(roster) && roster.length > 0) {
        const merged = await this.nameCache.mergeEntries(roster);
        this.#log(`xmpp roster synced: ${roster.length} friends (updated ${merged})`);
      }
    } catch (err) {
      this.#log(`xmpp roster fetch fail: ${err.message}`);
    }
    if (this.nameCache.map.size === 0) {
      await this.nameCache.refreshFromRiotClient();
    }
    // Backfill labels on any online friends received before roster finished loading
    for (const [puuid, entry] of this.onlineFriends) {
      const c = this.nameCache.get(puuid);
      if (c?.gameName) {
        entry.gameName = c.gameName;
        entry.tagLine = c.tagLine;
        entry.label = this.nameCache.label(puuid);
        entry.watched = this.watchlistSet.has(entry.label.toLowerCase());
      }
    }
    this.authState = "connected";
    this.authError = null;
    this.needsLoginNotified = false;
    this.#log("xmpp ready (cloud mode — game closed)");
    this.#emit("evt:state-changed", { reason: "xmpp-ready" });

    // Reconcile stale onlineFriends left over from LCU mode or a previous disconnect:
    // after 10s (once Riot's initial presence burst finishes), drop anyone not seen in this session.
    const pruneTimer = setTimeout(() => {
      if (closed || this.xmpp !== xmpp) return;
      let pruned = 0;
      for (const puuid of [...this.onlineFriends.keys()]) {
        if (!sessionSeenPuuids.has(puuid)) {
          this.onlineFriends.delete(puuid);
          this.lastInGameId.delete(puuid);
          pruned++;
        }
      }
      if (pruned > 0) {
        this.#log(`[xmpp] pruned ${pruned} stale offline friend(s) after reconnect`);
        this.#emit("evt:state-changed", { reason: "stale-pruned" });
      }
    }, 10_000);

    // Fast Vanguard Launch Watchdog:
    //   - Every 1.5s: instant fs.access check on LCU lockfile + Riot product lockfile
    //     (catches LoL launch 20-30s BEFORE Vanguard initializes!) + live game API.
    //   - Every 3rd tick (~4.5s): Windows process check for LeagueClient / League of Legends / VALORANT.
    let watchdogTick = 0;
    while (!closed && !this._forceReconnect && Date.now() < refreshAt) {
      watchdogTick++;
      const doProcCheck = watchdogTick % 3 === 0;
      const vgWatch = await this.#detectVanguardActivity({
        checkProcess: doProcCheck,
        forceProcess: doProcCheck,
      });
      if (vgWatch.active) {
        this.#log(`[van185-guard] Vanguard game detected (${vgWatch.reason}) — closing cloud XMPP immediately`);
        break;
      }
      await this.#sleepInterruptible(1500);
    }
    clearTimeout(pruneTimer);
    try { xmpp.close(); } catch {}
    if (this.xmpp === xmpp) this.xmpp = null;
  }

  // Safe Standby Mode while a Vanguard game is booting (before LCU lockfile appears),
  // running in-game with "Close client during game" enabled, or while VALORANT is running.
  // Guarantees ZERO Cloud XMPP sockets and ZERO external Riot auth requests!
  async #runVanguardStandby(initialVg) {
    if (this.xmpp) {
      try { this.xmpp.close(); } catch {}
      this.xmpp = null;
    }

    this.authSource = "vanguard-standby";
    this.authState = "connected";
    this.authError = null;
    this.needsLoginNotified = false;
    this.#log(`[van185-guard] Vanguard Standby active (${initialVg?.reason || "game-active"}) — zero cloud XMPP / external auth`);
    this.#emit("evt:state-changed", { reason: "vanguard-standby" });

    while (!this._forceReconnect) {
      await this.#sleepInterruptible(2500);
      const vg = await this.#detectVanguardActivity({ checkProcess: true, forceProcess: true });
      if (vg.lolLockPath) {
        this.#log(`[van185-guard] LCU lockfile ready (${vg.lolLockPath}) — switching Standby -> Local LCU Mode`);
        return;
      }
      if (!vg.active) {
        this.#log("[van185-guard] all Vanguard games exited — starting 15s cooldown before Cloud XMPP");
        this._pauseCloudXmppUntil = Date.now() + 15_000;
        return;
      }
    }
  }

  // 100% Local LCU Mode (active whenever League of Legends Client is open).
  // Reads friends, live presence, avatars, and tokens purely from 127.0.0.1:<lcu_port>
  // using bounded Connection: close requests (0 idle sockets, max 2 concurrent).
  // NEVER opens a competing XMPP socket or calls auth.riotgames.com -> zero Vanguard VAN 185!
  async #runLocalLcuSession(lolLockPath) {
    this._pauseCloudXmppUntil = 0;
    if (this.xmpp) {
      try { this.xmpp.close(); } catch {}
      this.xmpp = null;
    }

    this._lcuSessionActive = true;
    try {
      this.authState = "connecting";
      this.authError = null;
      this.#emit("evt:state-changed", { reason: "lcu-connecting" });

      let activeLockPath = lolLockPath;
      let lock = await readLoLLockfile(activeLockPath);
      let lcu = new LeagueClient({
        port: lock.port,
        password: lock.password,
        logger: { log: () => {}, warn: () => {}, error: () => {} },
      });

      // Wait gently up to ~30s for LCU login/RSO token to become ready after game launch.
      // 100% local reads only — ZERO external entitlements/auth calls.
      let sess = null;
      for (let attempt = 0; attempt < 10 && !this._forceReconnect; attempt++) {
        sess = await readLocalLcuSession(lcu).catch(() => null);
        if (sess?.access_token && sess?.entitlements_token) break;
        const stillExists = await findLoLClientLockfile().catch(() => null);
        if (!stillExists) {
          // Lockfile vanished during boot — let #runOneSession check process/standby safely
          return;
        }
        await this.#sleepInterruptible(3000);
      }

      if (sess?.access_token) {
        const ent = sess.entitlements_token || this.tokens?.entitlementsToken || null;
        this.tokens = { accessToken: sess.access_token, pasToken: null, entitlementsToken: ent };
        this.authSource = "lcu-safe";
        this.tokenExpiresAt = Date.now() + sess.expires_in * 1000;
        const accessPayload = decodeJwtPayload(sess.access_token);
        this.selfPuuid = accessPayload?.sub || this.selfPuuid;
        if (ent) {
          this.matchClient = new MatchHistoryClient({
            accessToken: sess.access_token,
            entitlementsToken: ent,
            platformId: "vn2",
          });
        }
      } else {
        // Even if RSO token isn't ready yet, LCU /lol-chat/v1/friends still works locally
        this.authSource = "lcu-safe";
      }

      // Grab own Riot ID + avatar directly from LCU
      try {
        const me = await lcu.get("/lol-chat/v1/me");
        if (me?.puuid) this.selfPuuid = me.puuid;
        this.#applySelfLcuMe(me);
      } catch {}

      if (!this._rivalsBootSynced && this.selfPuuid && this.matchClient) {
        this._rivalsBootSynced = true;
        this.syncRivalsFromHistory(20).catch(() => {});
      }

      this.authState = "connected";
      this.authError = null;
      this.needsLoginNotified = false;
      this.#log(`[van185-guard] Local LCU Mode active (port ${lock.port}, zero cloud XMPP, bounded sockets)`);
      this.#emit("evt:state-changed", { reason: "lcu-ready" });

      let tokenRefreshAt = Date.now() + Math.max(120_000, ((sess?.expires_in || 1800) - 300) * 1000);
      let consecutiveErrors = 0;
      let pollTick = 0;

      while (!this._forceReconnect) {
        pollTick++;
        try {
          const friends = await lcu.get("/lol-chat/v1/friends");
          consecutiveErrors = 0;

          if (Array.isArray(friends)) {
            // Sync roster names + real Summoner avatars into nameCache
            const toMerge = [];
            const seenOnline = new Set();

            for (const f of friends) {
              if (!f?.puuid) continue;
              const gName = f.gameName || f.name || "";
              const gTag = f.gameTag || "";
              const iconId = Number(f.icon) > 0 ? Number(f.icon) : null;
              if (gName) {
                toMerge.push({ puuid: f.puuid, gameName: gName, tagLine: gTag, iconId });
              }
            }
            if (toMerge.length > 0) {
              await this.nameCache.mergeEntries(toMerge).catch(() => {});
            }

            for (const f of friends) {
              if (!f?.puuid) continue;
              const av = String(f.availability || "offline").toLowerCase();
              const isOnline = av === "chat" || av === "away" || av === "dnd";
              if (isOnline) {
                seenOnline.add(f.puuid);
                const lolObj = f.lol && typeof f.lol === "object" ? { ...f.lol } : {};
                if (Number(f.icon) > 0 && !lolObj.profileIcon) lolObj.profileIcon = Number(f.icon);
                this.#handlePresence({
                  puuid: f.puuid,
                  type: "available",
                  lol: {
                    state: av,
                    detail: lolObj,
                    rawP: null,
                  },
                });
              } else if (this.onlineFriends.has(f.puuid)) {
                this.#handlePresence({
                  puuid: f.puuid,
                  type: "unavailable",
                  lol: null,
                });
              }
            }

            // Clean up any stale online entry no longer in friends list
            for (const puuid of [...this.onlineFriends.keys()]) {
              if (!seenOnline.has(puuid)) {
                this.#handlePresence({ puuid, type: "unavailable", lol: null });
              }
            }
          }

          // Consolidated self profile refresh every 2nd cycle (~10s) inside this loop
          if (pollTick % 2 === 0) {
            try {
              const me = await lcu.get("/lol-chat/v1/me");
              if (me?.puuid) this.selfPuuid = me.puuid;
              this.#applySelfLcuMe(me);
            } catch {}
          }

          // Refresh LCU access/entitlements token locally before expiry (zero auth.riotgames.com calls)
          if (Date.now() >= tokenRefreshAt || !this.matchClient) {
            const fresh = await readLocalLcuSession(lcu).catch(() => null);
            if (fresh?.access_token) {
              const ent = fresh.entitlements_token || this.tokens?.entitlementsToken || null;
              this.tokens = { accessToken: fresh.access_token, pasToken: null, entitlementsToken: ent };
              this.tokenExpiresAt = Date.now() + fresh.expires_in * 1000;
              if (ent) {
                this.matchClient = new MatchHistoryClient({
                  accessToken: fresh.access_token,
                  entitlementsToken: ent,
                  platformId: "vn2",
                });
              }
              tokenRefreshAt = Date.now() + Math.max(120_000, (fresh.expires_in - 300) * 1000);
            } else {
              tokenRefreshAt = Date.now() + 30_000;
            }
          }
        } catch (err) {
          consecutiveErrors++;
          const vg = await this.#detectVanguardActivity({ checkProcess: true, forceProcess: true });

          // If LCU restarted on a new port while still open, hot-reload the lockfile in-place!
          if (vg.lolLockPath) {
            try {
              const newLock = await readLoLLockfile(vg.lolLockPath);
              if (newLock.port !== lock.port || newLock.password !== lock.password) {
                this.#log(`[van185-guard] LCU lockfile refreshed (port ${lock.port} -> ${newLock.port})`);
                activeLockPath = vg.lolLockPath;
                lock = newLock;
                lcu = new LeagueClient({
                  port: lock.port,
                  password: lock.password,
                  logger: { log: () => {}, warn: () => {}, error: () => {} },
                });
                consecutiveErrors = 0;
              }
            } catch {}
            // NEVER bail out to Cloud XMPP while LCU lockfile is still present!
            if (consecutiveErrors >= 3) {
              await this.#sleepInterruptible(5000);
            }
          } else if (vg.active) {
            // LCU lockfile vanished (e.g. "Close client during game"), BUT League of Legends.exe
            // or product lockfile is STILL active -> switch to Vanguard Standby, NEVER Cloud XMPP!
            this.#log(`[van185-guard] LCU closed while game still active (${vg.reason}) — switching to Vanguard Standby`);
            if (this.selfLcuMe) {
              this.selfLcuMe = null;
              this.#emit("evt:state-changed", { reason: "lcu-hidden-in-game" });
            }
            return;
          } else {
            // Both lockfile AND all Vanguard game processes are genuinely gone.
            this.#log("[van185-guard] LoL Client & game closed — leaving Local LCU Mode (15s cooldown before Cloud XMPP)");
            if (this.selfLcuMe) {
              this.selfLcuMe = null;
              this.#emit("evt:state-changed", { reason: "lcu-closed" });
            }
            this._pauseCloudXmppUntil = Date.now() + 15_000;
            return;
          }
        }

        await this.#sleepInterruptible(5000);
      }
    } finally {
      this._lcuSessionActive = false;
    }
  }

  #handlePresence(p) {
    const cache = this.nameCache.get(p.puuid);
    const label = this.nameCache.label(p.puuid);
    const isWatched = cache
      ? this.watchlistSet.has(`${cache.gameName}#${cache.tagLine}`.toLowerCase())
      : false;

    if (!p.lol) {
      if (p.type === "unavailable" && this.onlineFriends.has(p.puuid)) {
        this.#handleGameEnd(p.puuid, label, isWatched);
        const removed = this.onlineFriends.get(p.puuid);
        this.onlineFriends.delete(p.puuid);
        this.#emit("evt:friend-offline", { puuid: p.puuid, label: removed.label });
      }
      return;
    }
    const state = p.lol.state;
    const detail = p.lol.detail;
    const iconFromPresence = Number(detail?.profileIcon || detail?.icon || 0) || null;
    if (iconFromPresence) {
      this.nameCache.setIcon(p.puuid, iconFromPresence);
    }
    const isOnline = state === "chat" || state === "away" || state === "dnd";
    const wasOnline = this.onlineFriends.has(p.puuid);

    if (!isOnline) {
      if (wasOnline) {
        this.#handleGameEnd(p.puuid, label, isWatched);
        this.onlineFriends.delete(p.puuid);
        this.#emit("evt:friend-offline", { puuid: p.puuid, label });
      }
      return;
    }

    // Track game-end via gameId transition (was in-game with X, now no longer
    // in-game OR playing a different X).
    const currentGameId = isInGame(detail) ? detail?.gameId : null;
    const previousGameId = this.lastInGameId.get(p.puuid);
    if (previousGameId && previousGameId !== currentGameId) {
      this.#handleGameEnd(p.puuid, label, isWatched);
    }
    if (currentGameId) {
      this.lastInGameId.set(p.puuid, currentGameId);
    }

    const summary = summarizePresence(detail, this.championMap);
    const prevEntry = this.onlineFriends.get(p.puuid);

    // One-time diagnostic if an in-game presence still lacks detail/queue/champion
    if (state === "dnd" && !this._loggedPresenceDebug && (!detail || (!summary?.champion && !summary?.queue))) {
      this._loggedPresenceDebug = true;
      const rawPreview = p.lol.rawP ? p.lol.rawP.slice(0, 140).replace(/\s+/g, " ") : "(empty <p>)";
      const keys = detail ? Object.keys(detail).join(",") : "null";
      this.#log(`[presence-debug] dnd missing detail: keys=[${keys}] rawP_len=${p.lol.rawP?.length || 0} rawP=${rawPreview}`);
    }

    this.onlineFriends.set(p.puuid, {
      gameName: cache?.gameName,
      tagLine: cache?.tagLine,
      label,
      iconId: iconFromPresence || cache?.iconId || null,
      state,
      detail,
      summary,
      watched: isWatched,
      _lastNotifiedGameId: prevEntry?._lastNotifiedGameId || null,
    });

    if (!wasOnline) {
      this.#emit("evt:friend-online", { puuid: p.puuid, label, state, watched: isWatched });
      if (isWatched) {
        const stateText = state === "chat" ? "online" : state === "away" ? "AFK" : "in-game";
        this.#pushNotification({
          kind: "online",
          title: "🟢 Bạn bè online",
          summary: `${label} vừa online (${stateText})`,
        });
      }
    } else if (
      prevEntry?.state !== state ||
      prevEntry?.summary?.champion !== summary?.champion ||
      prevEntry?.summary?.queue !== summary?.queue ||
      prevEntry?.summary?.startedAt !== summary?.startedAt
    ) {
      this.#emit("evt:state-changed", { reason: "presence-update" });
    }

    if (isWatched && state === "dnd" && isInGame(detail)) {
      const gameId = detail?.gameId;
      const existing = this.onlineFriends.get(p.puuid);
      if (gameId && existing._lastNotifiedGameId !== gameId) {
        existing._lastNotifiedGameId = gameId;
        const summary = summarizePresence(detail, this.championMap);
        this.#emit("evt:game-start", { puuid: p.puuid, label, summary, gameId });
        const lines = [];
        if (summary?.champion) lines.push(`Champion: ${summary.champion}`);
        if (summary?.queue) lines.push(`Queue: ${summary.queue}`);
        if (summary?.rank) lines.push(`Rank: ${summary.rank}`);
        if (summary?.level) lines.push(`Level: ${summary.level}`);
        this.#pushNotification({
          kind: "in-game",
          title: `⚔️ ${label} vào trận`,
          summary: summary?.champion ? `${summary.champion}${summary.queue ? " · " + summary.queue : ""}` : "Vào trận",
          lines,
        });
      }
    }
  }

  // Called when a watchlist friend transitions out of in-game state.
  // Fetches the just-finished match stats from the cloud and notifies.
  #handleGameEnd(puuid, label, isWatched) {
    const endedGameId = this.lastInGameId.get(puuid);
    if (!endedGameId) return;
    this.lastInGameId.delete(puuid);
    const dedupKey = `${puuid}:${endedGameId}`;
    if (this.postGameNotified.has(dedupKey)) return;
    if (!isWatched) return;
    this.postGameNotified.add(dedupKey);
    // Fire-and-forget
    this.#fetchPostGameAndNotify(puuid, label, endedGameId).catch((err) =>
      this.#log(`post-game fail ${label}: ${err.message}`),
    );
  }

  async #fetchPostGameAndNotify(puuid, label, gameId) {
    if (!this.matchClient) return;
    this.#log(`post-game: ${label} game ${gameId ?? "(latest)"} — waiting 30s for cloud`);
    // When gameId is null, the most recent summary entry is taken (used for
    // self post-game after LiveGameWatcher reports game-end — we don't know
    // the exact gameId so we take whatever the cloud last ingested).
    for (let attempt = 0; attempt < 4; attempt++) {
      await sleep(30_000);
      try {
        const summary = await this.matchClient.getSummaryByPuuid(puuid, 3);
        let entry;
        if (gameId) {
          const suffix = `_${gameId}`;
          entry = summary.find((e) => (e.metadata?.match_id || "").endsWith(suffix));
        } else {
          entry = summary[0];
        }
        if (!entry) continue;
        const p = extractParticipant(entry, puuid);
        if (!p) return;
        const participants = entry.json?.participants || [];
        const queueId = entry.json?.queueId;
        const gameDuration = entry.json?.gameDuration;
        const matchId = entry.metadata?.match_id || null;
        const gameTs = entry.json?.gameEndTimestamp || entry.json?.gameCreation || Date.now();

        // Save every other player (allies + enemies) to RivalDb on YOUR match.
        if (puuid === this.selfPuuid && p.teamId) {
          for (const other of participants) {
            if (other.puuid === puuid) continue;
            this.rivalDb.upsert({
              gameName: other.riotIdGameName,
              tagLine: other.riotIdTagline,
              puuid: other.puuid,
              championName: other.championName,
              matchId,
              timestamp: gameTs,
              queueId,
              wasAlly: other.teamId === p.teamId,
              selfWon: p.win,
              selfChampion: p.championName,
            });
          }
          this.rivalDb.save().catch(() => { });
        }

        const data = {
          label,
          puuid,
          gameId,
          championName: p.championName,
          win: p.win,
          kills: p.kills,
          deaths: p.deaths,
          assists: p.assists,
          damage: p.totalDamageDealtToChampions,
          taken: p.totalDamageTaken,
          mitigated: p.damageSelfMitigated,
          queueId,
          duration: gameDuration,
        };
        this.recentMatches.unshift(data);
        if (this.recentMatches.length > 50) this.recentMatches.pop();
        this.#emit("evt:game-end", { ...data, kda: `${p.kills}/${p.deaths}/${p.assists}` });

        const formatted = this.#formatPostGame({ label, participant: p, participants, puuid, queueId, gameDuration });
        this.#pushNotification({
          kind: "post-game",
          title: formatted.title,
          summary: formatted.summary,
          lines: formatted.lines,
          telegramHtml: formatted.telegramHtml,
        });
        return;
      } catch (err) {
        this.#log(`post-game attempt ${attempt + 1} fail: ${err.message}`);
      }
    }
    this.#log(`post-game gave up: ${label} game ${gameId}`);
  }

  // Builds the rich post-game payload — matches xmpp-main.js formatPostGameEntry.
  // Returns { title, summary, lines (plain), telegramHtml }.
  #formatPostGame({ label, participant, participants, puuid, queueId, gameDuration }) {
    const fmtNum = (n) => new Intl.NumberFormat("en-US").format(n || 0);
    const esc = (s) => this.#escapeTg(s);
    const k = participant.kills ?? 0;
    const d = participant.deaths ?? 0;
    const a = participant.assists ?? 0;
    const kdaRatio = d === 0 ? "Perfect" : ((k + a) / d).toFixed(2);
    const champ = participant.championName || `Champion ${participant.championId}`;
    const dmg = participant.totalDamageDealtToChampions ?? 0;
    const taken = participant.totalDamageTaken ?? 0;
    const mit = participant.damageSelfMitigated ?? 0;
    const resultEmoji = participant.win ? "🟢" : "🔴";
    const resultText = participant.win ? "THẮNG" : "THUA";
    const queue = queueLabel(queueId) || (queueId ? `Queue ${queueId}` : "");
    const dur = gameDuration
      ? `${Math.floor(gameDuration / 60)} phút ${String(gameDuration % 60).padStart(2, "0")}s`
      : "";

    // Plain-text lines for renderer + Windows toast.
    const lines = [
      `${champ} — ${queue}${dur ? ` (${dur})` : ""}`,
      `KDA  ${k}/${d}/${a}  (${kdaRatio})`,
      `Sát thương  gây ${fmtNum(dmg)} · nhận ${fmtNum(taken)} · chặn ${fmtNum(mit)}`,
    ];

    // Team ranking (DMG / KDA / Vàng / Trâu).
    if (Array.isArray(participants) && participants.length > 0 && puuid) {
      const ranks = rankInTeam(participants, puuid);
      if (ranks) {
        lines.push(
          `Xếp hạng team: ` +
            `Sát thương ${ranks.dmg.rank}/${ranks.dmg.total} · ` +
            `KDA ${ranks.kda.rank}/${ranks.kda.total} · ` +
            `Vàng ${ranks.gold.rank}/${ranks.gold.total} · ` +
            `Trâu ${ranks.taken.rank}/${ranks.taken.total}`,
        );
      }
    }

    // Items (item0..item5) + trinket (item6).
    if (this.itemMap) {
      const itemIds = [0, 1, 2, 3, 4, 5]
        .map((i) => participant[`item${i}`])
        .filter((id) => id && id !== 0);
      if (itemIds.length > 0) {
        const names = itemIds.map((id) => this.itemMap.name(id)).filter(Boolean);
        if (names.length) lines.push(`Đồ: ${names.join(" · ")}`);
      }
      const trinket = participant.item6;
      if (trinket) {
        const trinketName = this.itemMap.name(trinket);
        if (trinketName) lines.push(`Mắt/Trinket: ${trinketName}`);
      }
    }

    // Compact team table (5 allies, sorted by damage). Plain version mirrors HTML.
    const teamTable = Array.isArray(participants) && participants.length > 0 && puuid
      ? renderTeamTable(participants, puuid)
      : null;
    if (teamTable) {
      lines.push("");
      lines.push("Team (sort theo Sát thương)");
      // strip HTML tags from the team table for the plain renderer feed
      lines.push(teamTable.replace(/<\/?b>/g, ""));
    }

    // HTML version for Telegram (richer, with <b>).
    const htmlLines = [
      `${resultEmoji} <b>${resultText}</b>  <b>${esc(label)}</b>`,
      `${esc(champ)} — ${esc(queue)}${dur ? ` (${dur})` : ""}`,
      `KDA  <b>${k}/${d}/${a}</b>  (${kdaRatio})`,
      `Sát thương  gây ${fmtNum(dmg)} · nhận ${fmtNum(taken)} · chặn ${fmtNum(mit)}`,
    ];
    if (Array.isArray(participants) && participants.length > 0 && puuid) {
      const ranks = rankInTeam(participants, puuid);
      if (ranks) {
        htmlLines.push(
          `Xếp hạng team: ` +
            `Sát thương <b>${ranks.dmg.rank}/${ranks.dmg.total}</b> · ` +
            `KDA <b>${ranks.kda.rank}/${ranks.kda.total}</b> · ` +
            `Vàng <b>${ranks.gold.rank}/${ranks.gold.total}</b> · ` +
            `Trâu <b>${ranks.taken.rank}/${ranks.taken.total}</b>`,
        );
      }
    }
    if (this.itemMap) {
      const itemIds = [0, 1, 2, 3, 4, 5]
        .map((i) => participant[`item${i}`])
        .filter((id) => id && id !== 0);
      if (itemIds.length > 0) {
        const names = itemIds.map((id) => this.itemMap.name(id)).filter(Boolean);
        if (names.length) htmlLines.push(`Đồ: ${names.map(esc).join(" · ")}`);
      }
      const trinket = participant.item6;
      if (trinket) {
        const trinketName = this.itemMap.name(trinket);
        if (trinketName) htmlLines.push(`Mắt/Trinket: ${esc(trinketName)}`);
      }
    }
    if (teamTable) {
      htmlLines.push("");
      htmlLines.push("<b>Team (sort theo Sát thương)</b>");
      htmlLines.push(teamTable);
    }

    return {
      title: `${resultEmoji} ${resultText} — ${label}`,
      summary: `${champ} ${k}/${d}/${a}${queue ? " · " + queue : ""}`,
      lines,
      telegramHtml: htmlLines.join("\n"),
    };
  }

  #emit(channel, payload) {
    try { this.sendToRenderer(channel, payload); } catch { }
  }

  // Central notification dispatcher.
  //   kind: "online" | "offline" | "in-game" | "post-game" | "champ-select" | "augment" | "system"
  //   title: short string
  //   summary: 1-line plain text (for Windows toast + tab summary)
  //   lines: optional array of additional plain-text lines for the in-app feed
  //   telegramHtml: optional full HTML to send to Telegram (overrides default summary)
  #pushNotification({ kind, title, summary, lines = [], telegramHtml = null }) {
    const entry = {
      id: ++this.notificationCounter,
      ts: Date.now(),
      kind,
      title,
      summary,
      lines: [...lines],
    };
    this.notifications.unshift(entry);
    if (this.notifications.length > 100) this.notifications.pop();
    // Push to renderer so the Notifications tab updates live.
    this.#emit("evt:notification", entry);

    if (this.config.nativeNotificationsEnabled) {
      const body = lines.length > 0 ? `${summary}\n${lines.slice(0, 3).join("\n")}` : summary;
      try { this.showNativeNotification(title, body); } catch { }
    }

    if (this.config.telegramEnabled && this.telegram) {
      const html =
        telegramHtml ||
        `<b>${this.#escapeTg(title)}</b>\n${this.#escapeTg(summary)}${lines.length ? "\n" + lines.map(this.#escapeTg).join("\n") : ""}`;
      this.telegram.send(html).catch((err) => {
        this.#log(`telegram send failed: ${err.message}`);
      });
    } else if (this.config.telegramEnabled && !this.telegram) {
      this.#log(`telegram enabled but client not initialized`);
    }
  }

  // Legacy helper kept for callers that just need a quick 1-line notify.
  #notify(title, body) {
    this.#pushNotification({ kind: "system", title, summary: body });
  }

  #escapeTg(s) {
    return String(s).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  }

  #log(msg) {
    const line = `[${new Date().toISOString()}] ${msg}`;
    this.toolLogs.push(line);
    if (this.toolLogs.length > 200) this.toolLogs.shift();
    this.#emit("evt:tool-log", { line });
    console.log(line);
    // Persist compact diagnostic trail to tracker.log (auto-trim if > 256 KB on first write)
    this.#appendLogFile(line);
  }

  #appendLogFile(line) {
    if (!this._logTrimChecked) {
      this._logTrimChecked = true;
      fs.stat(TRACKER_LOG_PATH)
        .then((st) => {
          if (st.size > 256 * 1024) {
            return fs.writeFile(TRACKER_LOG_PATH, `${line}\n`, "utf8");
          }
          return fs.appendFile(TRACKER_LOG_PATH, `${line}\n`, "utf8");
        })
        .catch(() => fs.appendFile(TRACKER_LOG_PATH, `${line}\n`, "utf8").catch(() => {}));
      return;
    }
    fs.appendFile(TRACKER_LOG_PATH, `${line}\n`, "utf8").catch(() => {});
  }
}

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }
