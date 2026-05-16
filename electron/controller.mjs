import fs from "node:fs/promises";
import path from "node:path";
import { readRiotCookies } from "../src/xmpp/cookies.js";
import { reauth, fetchPasToken, fetchEntitlementsToken, decodeJwtPayload } from "../src/xmpp/rso.js";
import { RiotXmppClient } from "../src/xmpp/xmpp.js";
import { NameCache } from "../src/xmpp/namecache.js";
import { ChampionMap } from "../src/xmpp/champions.js";
import { ItemMap } from "../src/xmpp/items.js";
import { AugmentDb, fetchChampionAugmentStats } from "../src/xmpp/augments.js";
import { ChampionTierList } from "../src/xmpp/champion-tier.js";
import { MatchHistoryClient, extractParticipant } from "../src/xmpp/matchhistory.js";
import { isInGame, queueLabel, summarizePresence } from "../src/xmpp/presence-detail.js";
import { rankInTeam, renderTeamTable } from "../src/xmpp/team-rank.js";
import { RivalDb } from "../src/xmpp/rival-db.js";
import { ChampSelectWatcher, extractAramChampSelect } from "../src/xmpp/champ-select-watcher.js";
import { LiveGameWatcher } from "../src/xmpp/live-game-watcher.js";
import { WorstPlayerWatcher } from "../src/xmpp/worst-player-watcher.js";
import { AutoAcceptManager } from "../src/xmpp/auto-accept.js";
import { Telegram } from "../src/telegram.js";
import { TelegramBot } from "../src/telegram-bot.js";

const CONFIG_PATH = path.resolve(process.cwd(), "app-config.json");
const WATCHLIST_PATH = path.resolve(process.cwd(), "watchlist.json");

const DEFAULT_CONFIG = {
  telegramEnabled: true,
  nativeNotificationsEnabled: true,
  autoAccept: false,
  showSelfStats: true,
  telegramBotToken: "",
  telegramChatId: "",
};

// The Controller owns ALL background work: token refresh, XMPP socket,
// match history fetches, and pushes events to the renderer via `sendToRenderer`.
//
// Renderer queries one-shot state via getState() / getFriends() / etc.
export class Controller {
  constructor({ sendToRenderer, showNativeNotification, showOverlay, hideOverlay }) {
    this.sendToRenderer = sendToRenderer;
    this.showNativeNotification = showNativeNotification;
    this.showOverlay = showOverlay || (() => { });
    this.hideOverlay = hideOverlay || (() => { });
    this.config = { ...DEFAULT_CONFIG };
    this.watchlistSet = new Set(); // lowercase "name#tag"

    this.nameCache = new NameCache({ log: () => { }, warn: () => { }, error: () => { } });
    this.championMap = new ChampionMap({ log: () => { }, warn: () => { }, error: () => { } });
    this.itemMap = new ItemMap({ log: () => { }, warn: () => { }, error: () => { } });
    this.augmentDb = new AugmentDb({ log: () => { }, warn: () => { }, error: () => { } });
    this.tierList = new ChampionTierList({ log: () => { }, warn: () => { }, error: () => { } });
    this.rivalDb = new RivalDb({ logger: { log: (m) => this.#log(m), warn: (m) => this.#log(m) } });

    this.tokens = null;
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
  }

  // ---- Public API used by IPC handlers ----

  getState() {
    return {
      ready: !!this.tokens,
      onlineFriends: [...this.onlineFriends.entries()].map(([puuid, v]) => ({
        puuid,
        ...v,
      })),
      recentMatches: this.recentMatches.slice(0, 20),
      tokenExpiresAt: this.tokenExpiresAt || null,
    };
  }

  getConfig() {
    return { ...this.config };
  }

  async updateConfig(patch) {
    const prevAutoAccept = this.config.autoAccept;
    const prevTelegram = this.config.telegramEnabled;
    this.config = { ...this.config, ...patch };
    await this.#saveConfig();

    // React to changes
    if (this.config.autoAccept !== prevAutoAccept) {
      if (this.config.autoAccept) this.#startAutoAccept();
      else this.#stopAutoAccept();
    }
    if (this.config.telegramEnabled !== prevTelegram) {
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
    for (const [puuid, info] of this.nameCache.map) {
      const key = `${info.gameName}#${info.tagLine}`.toLowerCase();
      const onlineEntry = this.onlineFriends.get(puuid);
      list.push({
        puuid,
        gameName: info.gameName,
        tagLine: info.tagLine,
        label: `${info.gameName}#${info.tagLine}`,
        watched: this.watchlistSet.has(key),
        online: !!onlineEntry,
        state: onlineEntry?.state || null,
      });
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

  // Trigger overlay with fake in-game data — for testing without an actual game.
  testOverlay() {
    const fakeTeam = [
      { player: { riotIdGameName: "Bạn", championName: "Jhin" },        k: 8, d: 2, a: 12, cs: 178, ward: 14 },
      { player: { riotIdGameName: "FeedKing#nub",  championName: "Yasuo" },   k: 2, d: 11, a: 1, cs: 32, ward: 1 },
      { player: { riotIdGameName: "AFKbro#001",    championName: "Master Yi"},k: 1, d: 8,  a: 0, cs: 18, ward: 0 },
      { player: { riotIdGameName: "OkPlayer#a",    championName: "Ahri" },    k: 5, d: 5, a: 7, cs: 142, ward: 8 },
      { player: { riotIdGameName: "GoodOne#xyz",   championName: "Leona" },   k: 3, d: 3, a: 18, cs: 22, ward: 32 },
    ].map((p) => ({
      ...p,
      kda: p.d === 0 ? p.k + p.a : (p.k + p.a) / p.d,
    })).sort((x, y) => x.kda - y.kda || y.d - x.d);

    const worst = fakeTeam[0];
    this.showOverlay({
      gameTime: 750, // 12:30
      insult: "Đứa ngu nhất team (TEST)",
      worst,
      team: fakeTeam,
    });
    this.#log("test overlay fired");
    return true;
  }

  getTierList() {
    const out = [];
    for (const [id, stats] of this.tierList.byChampId) {
      out.push({
        id,
        name: this.championMap.name(id),
        tier: stats.tier,
        winRate: stats.winRate,
        pickRate: stats.pickRate,
        games: stats.games,
      });
    }
    out.sort((a, b) => a.tier - b.tier || b.winRate - a.winRate);
    return out;
  }

  // ---- Boot ----

  async start() {
    this.#log("controller starting");
    await this.#loadConfig();
    await this.#loadWatchlist();
    this.#syncTelegramClient();
    await this.nameCache.load();
    await this.nameCache.refreshFromRiotClient();
    await this.championMap.load();
    await this.itemMap.load();
    await this.augmentDb.load();
    await this.tierList.load();
    await this.rivalDb.load();
    this.#log(`name cache: ${this.nameCache.map.size}, champions: ${Object.keys(this.championMap.map).length}`);

    // XMPP runs in its own loop — handles tokens + presence + reconnect.
    this.#xmppSessionLoop().catch((err) => {
      this.#log(`xmpp loop crashed: ${err.message}`);
    });

    // Champ select watcher — fires when you enter champ select in ARAM Mayhem.
    this.champSelectWatcher = new ChampSelectWatcher({
      logger: { log: () => { }, warn: () => { }, error: (m) => this.#log(`[cs-err] ${m}`) },
      onChampSelect: ({ session, queueId, isSwap }) => this.#handleChampSelect(session, queueId, isSwap),
    });
    this.champSelectWatcher.start();

    // Live game watcher — fires once when you enter a fresh ARAM Mayhem.
    this.liveGameWatcher = new LiveGameWatcher({
      logger: { log: () => { }, warn: () => { }, error: (m) => this.#log(`[live-err] ${m}`) },
      onGameStart: (payload) => this.#handleLiveGameStart(payload),
      onGameEnd: ({ championName, gameMode }) => this.#handleSelfGameEnd(championName, gameMode),
    });
    this.liveGameWatcher.start();

    // Every 5 minutes during a live game, pick the worst-performing teammate
    // (lowest KDA) and roast them in a notification.
    this.worstPlayerWatcher = new WorstPlayerWatcher({
      logger: { log: () => { }, warn: () => { }, error: (m) => this.#log(`[worst-err] ${m}`) },
      onTick: (tick) => this.#handleWorstPlayerTick(tick),
      intervalMs: 5 * 60_000,
    });
    this.worstPlayerWatcher.start();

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

  async #handleChampSelect(session, queueId, isSwap) {
    const ARAM_MAYHEM_QUEUES = [2400, 2300, 3270];
    if (!ARAM_MAYHEM_QUEUES.includes(queueId)) return;
    const info = extractAramChampSelect(session);
    if (!info.isAram) return;

    const title = isSwap ? "🔄 Bạn vừa SWAP" : "⚔️ Champ Select — ARAM Hỗn Loạn";
    const lines = [];
    let summary = "Champ Select";

    if (info.myChampionId) {
      const mine = this.tierList.rank([info.myChampionId], this.championMap)[0];
      const myLine = `${isSwap ? "Tướng mới" : "Bạn random được"}: ${mine.tierEmoji} ${mine.name} (tier ${mine.tierLabel}, WR ${(mine.winRate * 100).toFixed(1)}%)`;
      lines.push(myLine);
      summary = `${mine.name} — tier ${mine.tierLabel}`;
    }
    if (info.benchIds.length > 0) {
      const ranked = this.tierList.rank(info.benchIds, this.championMap);
      lines.push("");
      lines.push(`📦 Bench (${info.benchIds.length}):`);
      for (const c of ranked.slice(0, 10)) {
        lines.push(`  ${c.tierEmoji} ${c.tierLabel}  ${c.name} (WR ${(c.winRate * 100).toFixed(1)}%)`);
      }
      const best = ranked[0];
      const mineStats = this.tierList.get(info.myChampionId);
      if (best && mineStats && best.tier < mineStats.tier) {
        lines.push("");
        lines.push(`💡 Khuyến nghị: Swap sang ${best.name} (tier ${best.tierLabel}).`);
      }
    }
    const teammates = info.teamPicks.filter((p) => !p.isMe && p.championId > 0).map((p) => this.tierList.rank([p.championId], this.championMap)[0]);
    if (teammates.length > 0) {
      lines.push("");
      lines.push("👥 Đồng đội:");
      for (const t of teammates) lines.push(`  ${t.tierEmoji} ${t.tierLabel}  ${t.name}`);
    }

    this.#emit("evt:champ-select", { queueId, isSwap, info });
    this.#pushNotification({
      kind: "champ-select",
      title,
      summary,
      lines,
      telegramHtml: this.#formatChampSelectFull(info, isSwap),
    });
  }

  #formatChampSelectFull(info, isSwap) {
    const escape = (s) => String(s).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
    const header = isSwap ? "🔄 Bạn vừa SWAP — ARAM Hỗn Loạn" : "⚔️ Champ Select — ARAM Hỗn Loạn";
    const lines = [`<b>${header}</b>`];
    if (info.myChampionId) {
      const mine = this.tierList.rank([info.myChampionId], this.championMap)[0];
      lines.push("");
      lines.push(`${isSwap ? "Tướng mới" : "Bạn random được"}: ${mine.tierEmoji} <b>${escape(mine.name)}</b> (tier ${mine.tierLabel}, WR ${(mine.winRate * 100).toFixed(1)}%)`);
    }
    if (info.benchIds.length > 0) {
      const ranked = this.tierList.rank(info.benchIds, this.championMap);
      lines.push("");
      lines.push(`<b>📦 Bench (${info.benchIds.length})</b>`);
      for (const c of ranked.slice(0, 10)) {
        lines.push(`${c.tierEmoji} ${c.tierLabel}  ${escape(c.name)} (WR ${(c.winRate * 100).toFixed(1)}%)`);
      }
      const best = ranked[0];
      const mineStats = this.tierList.get(info.myChampionId);
      if (best && mineStats && best.tier < mineStats.tier) {
        lines.push("");
        lines.push(`💡 <b>Khuyến nghị:</b> Swap sang ${escape(best.name)} (tier ${best.tierLabel}).`);
      }
    }
    const teammates = info.teamPicks.filter((p) => !p.isMe && p.championId > 0).map((p) => this.tierList.rank([p.championId], this.championMap)[0]);
    if (teammates.length > 0) {
      lines.push("");
      lines.push(`<b>👥 Đồng đội</b>`);
      for (const t of teammates) lines.push(`${t.tierEmoji} ${t.tierLabel}  ${escape(t.name)}`);
    }
    return lines.join("\n");
  }

  // Fires every 5 minutes during a live game with the lowest-KDA teammate.
  #handleWorstPlayerTick({ worst, team, gameTime, isMe }) {
    if (!worst) return;
    const gt = Math.floor(gameTime / 60);
    const w = worst;
    const name = w.player.riotIdGameName || w.player.summonerName || "?";
    const champ = w.player.championName || "?";
    const kdaText = `${w.k}/${w.d}/${w.a}`;
    const kdaRatio = w.d === 0 ? "Perfect" : ((w.k + w.a) / w.d).toFixed(2);

    const insults = isMe
      ? ["Là chính bạn 💀", "Bạn đang gánh team theo chiều ngược lại"]
      : ["Đứa ngu nhất team", "Người cần report", "Feed champ nhất"];
    const insult = insults[Math.floor(Math.random() * insults.length)];

    // Push to in-game overlay window — strip player object to plain serializable.
    this.showOverlay({
      gameTime,
      insult,
      worst: {
        player: {
          riotIdGameName: w.player.riotIdGameName,
          championName: w.player.championName,
        },
        k: w.k, d: w.d, a: w.a, cs: w.cs, ward: w.ward,
      },
      team: team.map((t) => ({
        player: {
          riotIdGameName: t.player.riotIdGameName,
          championName: t.player.championName,
        },
        k: t.k, d: t.d, a: t.a, cs: t.cs,
      })),
    });

    const esc = (s) => this.#escapeTg(s);
    const lines = [
      `${name} (${champ})`,
      `KDA  ${kdaText}  (ratio ${kdaRatio})`,
      `CS ${w.cs}  ·  Ward ${w.ward}`,
      "",
      "Cả team (sort theo KDA tệ nhất):",
    ];
    const htmlLines = [
      `<b>💀 Phút ${gt} — ${esc(insult)}</b>`,
      "",
      `<b>${esc(name)}</b> (${esc(champ)})`,
      `KDA  <b>${kdaText}</b>  (ratio ${kdaRatio})`,
      `CS ${w.cs} · Ward ${w.ward}`,
      "",
      "<b>Cả team (KDA tệ → tốt)</b>",
    ];
    for (const t of team) {
      const tname = t.player.riotIdGameName || "?";
      const trChamp = t.player.championName || "?";
      const tkda = `${t.k}/${t.d}/${t.a}`;
      const ratio = t.d === 0 ? "∞" : ((t.k + t.a) / t.d).toFixed(2);
      const marker = t === w ? "👉 " : "   ";
      lines.push(`${marker}${tname} (${trChamp}) ${tkda} ratio ${ratio}`);
      htmlLines.push(`${marker}${esc(tname)} (${esc(trChamp)}) <b>${tkda}</b> ratio ${ratio}`);
    }

    this.#pushNotification({
      kind: "system",
      title: `💀 Phút ${gt}: ${insult}`,
      summary: `${name} (${champ}) — ${kdaText}`,
      lines,
      telegramHtml: htmlLines.join("\n"),
    });
  }

  // Fires when YOUR game ends (Live Client Data API stopped responding).
  // Gated by config.showSelfStats. Fetches your own post-game from cloud and
  // pushes a rich notification, reusing the same #formatPostGame as for friends.
  async #handleSelfGameEnd(championName, gameMode) {
    // Game over → hide the in-game overlay
    this.hideOverlay();

    if (!this.config.showSelfStats) return;
    if (!this.selfPuuid) {
      this.#log("self post-game: no selfPuuid (token not decoded yet)");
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
  #checkRivalsInCurrentGame(allPlayers, myTeam) {
    if (!Array.isArray(allPlayers) || allPlayers.length === 0 || !myTeam) return;
    if (!this.rivalDb || this.rivalDb.size() === 0) return;
    const enemyTeam = myTeam === "ORDER" ? "CHAOS" : "ORDER";
    const allyHits = [];
    const enemyHits = [];
    for (const pl of allPlayers) {
      const stats = this.rivalDb.stats(pl.riotIdGameName, pl.riotIdTagLine);
      if (!stats || stats.total === 0) continue;
      const isMyTeam = pl.team === myTeam;
      const isMe = pl.riotIdGameName && this.rivalDb && // skip self
        pl.riotIdGameName.toLowerCase() === (allPlayers.find((p) => p.team === myTeam && p.riotIdGameName)?.riotIdGameName || "").toLowerCase()
        && false; // safer: rely on db filter — self never in DB by upsert rule
      if (isMe) continue;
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
      const plain = `• ${h.stats.riotId} (${champNow}) — ${total} trận${wl ? ", " + wl : ""}, gặp lần cuối ${lastSeen}${topChamp ? `, hay chơi ${topChamp}` : ""}`;
      const html = [
        `• <b>${esc(h.stats.riotId)}</b> (${esc(champNow)}) — ${total} trận${wl ? `, ${wl}` : ""}`,
        `  Lần cuối ${esc(lastSeen)}${topChamp ? `, hay chơi <b>${esc(topChamp)}</b>` : ""}`,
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

  async #handleLiveGameStart({ championName, gameMode, allPlayers, myTeam }) {
    // Rival check: any mode, any queue — runs before augment suggest.
    this.#checkRivalsInCurrentGame(allPlayers, myTeam);

    if (gameMode !== "KIWI") return;
    const champId = this.championMap.idByInternalName(championName);
    if (!champId) return;
    const champLabel = this.championMap.name(champId);
    try {
      const top = await fetchChampionAugmentStats(champId, { topN: 10, minGames: 100 });
      if (top.length === 0) {
        this.#pushNotification({
          kind: "augment",
          title: `🔮 Lõi cho ${champLabel}`,
          summary: "Chưa đủ data thống kê",
        });
        return;
      }
      const RARITY_EMOJI = { kBronze: "🟫", kSilver: "⚪", kGold: "🟡", kPrismatic: "🟣", kEventChoice: "🎁" };
      const lines = [`Top 10 (sort theo win rate)`];
      let rank = 1;
      for (const a of top) {
        const meta = this.augmentDb.get(a.id);
        const name = meta?.nameTRA || `#${a.id}`;
        const rarity = meta ? (RARITY_EMOJI[meta.rarity] || "?") : "?";
        lines.push(`${rank}. ${rarity} ${name}  (WR ${(a.winRate * 100).toFixed(1)}%)`);
        rank++;
      }
      const top3 = top.slice(0, 3).map((a, i) => `${i + 1}. ${this.augmentDb.get(a.id)?.nameTRA || "?"}`).join(" · ");
      this.#emit("evt:live-game-start", { championName: champLabel, top });
      this.#pushNotification({
        kind: "augment",
        title: `🔮 Lõi tốt cho ${champLabel}`,
        summary: top3,
        lines,
        telegramHtml: this.#formatAugmentSuggest(champLabel, top),
      });
    } catch (err) {
      this.#log(`augment fetch fail: ${err.message}`);
    }
  }

  #formatAugmentSuggest(champLabel, top) {
    const escape = (s) => String(s).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
    const RARITY_LABEL = { kBronze: "🟫", kSilver: "⚪", kGold: "🟡", kPrismatic: "🟣", kEventChoice: "🎁" };
    const lines = [`<b>🔮 Gợi ý Lõi cho ${escape(champLabel)}</b>`, `Top ${top.length}`, ""];
    let rank = 1;
    for (const a of top) {
      const meta = this.augmentDb.get(a.id);
      const name = meta?.nameTRA || `#${a.id}`;
      const rarity = meta ? (RARITY_LABEL[meta.rarity] || "?") : "?";
      lines.push(`${rank}. ${rarity} <b>${escape(name)}</b>`);
      lines.push(`    WR ${(a.winRate * 100).toFixed(1)}% · ${a.games} trận`);
      rank++;
    }
    return lines.join("\n");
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

  async #xmppSessionLoop() {
    // Outer loop — token refresh / reconnect forever.
    while (true) {
      try {
        await this.#runOneSession();
      } catch (err) {
        this.#log(`session error: ${err.message}`);
        if (err.message.includes("cookies likely expired") || err.message.includes("RSO reauth")) {
          this.#notify("⚠️ Cookies hết hạn", "Mở Riot Client và đăng nhập lại để refresh.");
          await sleep(5 * 60_000);
        } else {
          await sleep(15_000);
        }
      }
    }
  }

  async #runOneSession() {
    const cookies = await readRiotCookies();
    const tokens = await reauth(cookies);
    const pas = await fetchPasToken(tokens.access_token);
    const ent = await fetchEntitlementsToken(tokens.access_token);
    const pasPayload = decodeJwtPayload(pas);
    this.tokens = { accessToken: tokens.access_token, pasToken: pas, entitlementsToken: ent };
    this.tokenExpiresAt = Date.now() + tokens.expires_in * 1000;
    const accessPayload = decodeJwtPayload(tokens.access_token);
    this.selfPuuid = accessPayload?.sub || null;
    this.#log(`tokens acquired (affinity=${pasPayload.affinity}, exp=${tokens.expires_in}s${this.selfPuuid ? ", self=" + this.selfPuuid.slice(0, 8) : ""})`);
    this.#emit("evt:state-changed", { reason: "tokens" });

    this.matchClient = new MatchHistoryClient({
      accessToken: tokens.access_token,
      entitlementsToken: ent,
      platformId: "vn2",
    });

    const refreshAt = Date.now() + Math.max(60_000, tokens.expires_in * 1000 - 10 * 60_000);

    const xmpp = new RiotXmppClient({
      accessToken: tokens.access_token,
      pasToken: pas,
      logger: { log: () => { }, warn: () => { }, error: () => { } },
    });
    this.xmpp = xmpp;

    xmpp.on("presence", (p) => this.#handlePresence(p));

    let closed = false;
    xmpp.on("close", () => { closed = true; });
    xmpp.on("error", () => { closed = true; });

    const readyPromise = new Promise((res) => xmpp.once("ready", res));
    await xmpp.connect();
    await readyPromise;
    try { await xmpp.fetchRoster(); } catch { }
    this.#log("xmpp ready");

    while (!closed && Date.now() < refreshAt) {
      await sleep(15_000);
    }
    xmpp.close();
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
    this.onlineFriends.set(p.puuid, {
      gameName: cache?.gameName,
      tagLine: cache?.tagLine,
      label,
      state,
      detail,
      summary,
      watched: isWatched,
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
  }
}

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }
