// Slim presence tracker — headless, no LCU dependency.
// Two auth modes:
//   1. Cookie mode (local PC): reauth on startup + every ~50min using cookies
//      from RIOT_SSID + friends. Works only from a Riot-trusted IP.
//   2. Pre-fetched token mode (GitHub Actions / IP-blocked envs): consume
//      tokens that another process (push-tokens.mjs running on the user's PC)
//      already obtained and pushed via `gh secret set`. No reauth happens
//      here; when the token expires, this process exits cleanly.
//
// Required env (one of these auth modes):
//   Mode 1 (cookie):  RIOT_SSID (+ RIOT_TDID, RIOT_CLID, RIOT_CSID, RIOT_SUB, RIOT_ASID, RIOT_CCID)
//   Mode 2 (token):   RIOT_ACCESS_TOKEN, RIOT_PAS_TOKEN
//
// Always required:
//   TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID
//
// Optional:
//   MAX_RUNTIME_MS — exit cleanly after this duration (default: 5h45m)
//
// Required files (committed in repo):
//   namecache.json    — generated once on a local machine with Riot Client running
//   watchlist.json    — list of "name#tag" strings to notify on
//   champions.json    — for in-game champion name lookup
import "dotenv/config";
import { setTimeout as sleep } from "node:timers/promises";
import { readCookiesFromEnv } from "./xmpp/cookies.js";
import { reauth, fetchPasToken, decodeJwtPayload } from "./xmpp/rso.js";
import { RiotXmppClient } from "./xmpp/xmpp.js";
import { NameCache } from "./xmpp/namecache.js";
import { loadWatchlist, isWatched } from "./xmpp/watchlist.js";
import { ChampionMap } from "./xmpp/champions.js";
import { summarizePresence, isInGame } from "./xmpp/presence-detail.js";
import { Debouncer } from "./xmpp/debouncer.js";
import { Telegram, escapeHtml } from "./telegram.js";

const TOKEN_REFRESH_MARGIN_MS = 10 * 60 * 1000;
const ONLINE_DEBOUNCE_MS = 5_000;
const IN_GAME_DEBOUNCE_MS = 10_000;
const DEFAULT_MAX_RUNTIME_MS = (5 * 60 + 45) * 60 * 1000; // 5h45m — GitHub Actions limit is 6h

function stateLabel(s) {
  switch (s) {
    case "chat": return "online";
    case "away": return "AFK";
    case "dnd": return "in-game";
    default: return s || "offline";
  }
}

async function fetchFreshTokens(cookies, logger) {
  const tokens = await reauth(cookies);
  const pas = await fetchPasToken(tokens.access_token);
  const pasPayload = decodeJwtPayload(pas);
  logger.log(
    `[auth] tokens acquired — affinity=${pasPayload.affinity}/${pasPayload["desired.affinity"]}, expires in ${tokens.expires_in}s`,
  );
  return {
    accessToken: tokens.access_token,
    pasToken: pas,
    expiresIn: tokens.expires_in,
  };
}

// Inspect an access_token JWT to figure out when it expires. Returns ms-since-epoch.
function accessTokenExpiry(accessToken) {
  try {
    const payload = decodeJwtPayload(accessToken);
    if (payload.exp) return payload.exp * 1000;
  } catch {}
  return null;
}

async function main() {
  const logger = console;

  const cookies = readCookiesFromEnv();
  const presetAccessToken = process.env.RIOT_ACCESS_TOKEN;
  const presetPasToken = process.env.RIOT_PAS_TOKEN;
  const usePresetTokens = Boolean(presetAccessToken && presetPasToken);
  let presetAccessTokenClean = presetAccessToken;
  let presetPasTokenClean = presetPasToken;

  if (!cookies && !usePresetTokens) {
    logger.error("FATAL: need either RIOT_SSID (cookie mode) or RIOT_ACCESS_TOKEN+RIOT_PAS_TOKEN (token mode)");
    process.exit(1);
  }
  if (usePresetTokens) {
    // JWT must be 3 base64url parts joined by `.`. Trim defensively in case
    // the secret was written/read with trailing whitespace (CR, LF, etc).
    const cleanedAccess = presetAccessToken.trim();
    const cleanedPas = presetPasToken.trim();
    const accessParts = cleanedAccess.split(".").length;
    const pasParts = cleanedPas.split(".").length;
    logger.log(`[auth] access JWT parts=${accessParts} len=${cleanedAccess.length}, PAS JWT parts=${pasParts} len=${cleanedPas.length}`);
    if (accessParts !== 3 || pasParts !== 3) {
      logger.error(`FATAL: token does not look like JWT (expected 3 parts) — secret may be corrupted`);
      process.exit(4);
    }
    presetAccessTokenClean = cleanedAccess;
    presetPasTokenClean = cleanedPas;
    const exp = accessTokenExpiry(cleanedAccess);
    if (exp && exp < Date.now()) {
      logger.error(`FATAL: RIOT_ACCESS_TOKEN already expired at ${new Date(exp).toISOString()}`);
      process.exit(2);
    }
    logger.log(`[auth] using pre-fetched tokens — access expires at ${exp ? new Date(exp).toISOString() : "unknown"}`);
  }

  const tg = new Telegram({
    botToken: process.env.TELEGRAM_BOT_TOKEN,
    chatId: process.env.TELEGRAM_CHAT_ID,
    logger,
  });

  const nameCache = new NameCache(logger);
  await nameCache.load();
  // No refreshFromRiotClient — we run headless. Cache must be pre-populated
  // by running the full tool on a local machine once and committing
  // namecache.json into the repo.
  if (nameCache.map.size === 0) {
    logger.warn(
      "[namecache] empty — watchlist matching will not work. Run the local tool once with Riot Client open and commit namecache.json.",
    );
  }

  const watchlist = await loadWatchlist(logger);
  if (watchlist.size === 0) {
    logger.error("FATAL: watchlist.json is empty — nothing to track");
    process.exit(1);
  }

  const championMap = new ChampionMap(logger);
  await championMap.load();

  // Hard runtime limit — for GitHub Actions cron we exit cleanly before the
  // 6h job timeout. The cron schedule starts a fresh job after.
  const maxRuntimeMs = Number(process.env.MAX_RUNTIME_MS) || DEFAULT_MAX_RUNTIME_MS;
  const deadline = Date.now() + maxRuntimeMs;
  logger.log(`[runtime] will exit at ${new Date(deadline).toISOString()} (max ${Math.round(maxRuntimeMs / 60_000)}min)`);

  let prevLolOnline = new Set();
  const inGameNotified = new Map(); // puuid -> gameId
  let isFirstSession = true;

  const onlineDebouncer = new Debouncer({
    delayMs: ONLINE_DEBOUNCE_MS,
    logger,
    onFlush: async (events) => {
      const map = new Map();
      for (const e of events) map.set(e.label, e.state);
      const lines = [...map.entries()]
        .map(([label, st]) => `• ${escapeHtml(label)} — ${escapeHtml(stateLabel(st))}`)
        .join("\n");
      const heading = map.size === 1 ? "🟢 Vừa online trong LoL" : `🟢 ${map.size} người vừa online trong LoL`;
      await tg.send(`<b>${heading}</b>\n${lines}`);
      logger.log(`[batch-online] ${map.size} friend(s)`);
    },
  });

  const inGameDebouncer = new Debouncer({
    delayMs: IN_GAME_DEBOUNCE_MS,
    logger,
    onFlush: async (events) => {
      const map = new Map();
      for (const e of events) map.set(e.label, e.summary);
      const lines = [];
      for (const [label, s] of map) {
        const bits = [`<b>${escapeHtml(label)}</b>`];
        if (s?.champion) bits.push(escapeHtml(s.champion));
        if (s?.queue) bits.push(escapeHtml(s.queue));
        if (s?.rank) bits.push(escapeHtml(s.rank));
        lines.push("• " + bits.join(" · "));
      }
      const heading = map.size === 1 ? "⚔️ Vừa vào trận" : `⚔️ ${map.size} người vừa vào trận`;
      await tg.send(`<b>${heading}</b>\n${lines.join("\n")}`);
      logger.log(`[batch-in-game] ${map.size} friend(s)`);
    },
  });

  async function runSession() {
    let accessToken, pasToken, refreshAt;
    if (usePresetTokens) {
      accessToken = presetAccessTokenClean;
      pasToken = presetPasTokenClean;
      const exp = accessTokenExpiry(accessToken);
      // Disconnect 2min before expiry; in token mode we can't re-auth, so the
      // next iteration of the outer loop will see no fresh tokens and exit.
      refreshAt = exp ? exp - 2 * 60_000 : Date.now() + 50 * 60_000;
      logger.log(`[auth] using preset tokens — will disconnect at ${new Date(refreshAt).toISOString()}`);
    } else {
      const fresh = await fetchFreshTokens(cookies, logger);
      accessToken = fresh.accessToken;
      pasToken = fresh.pasToken;
      refreshAt = Date.now() + Math.max(60_000, fresh.expiresIn * 1000 - TOKEN_REFRESH_MARGIN_MS);
    }

    const client = new RiotXmppClient({
      accessToken,
      pasToken,
      logger: { log: () => {}, warn: logger.warn.bind(logger), error: logger.error.bind(logger) },
    });

    let initialSnapshotSent = false;
    const pendingInitial = new Map();

    client.on("presence", (p) => {
      if (!p.lol) {
        if (p.type === "unavailable") prevLolOnline.delete(p.puuid);
        return;
      }

      const state = p.lol.state;
      const detail = p.lol.detail;
      const isOnline = state === "chat" || state === "away" || state === "dnd";

      if (!isOnline) {
        prevLolOnline.delete(p.puuid);
        return;
      }

      if (!initialSnapshotSent) {
        pendingInitial.set(p.puuid, { state, detail });
        return;
      }

      if (!prevLolOnline.has(p.puuid)) {
        prevLolOnline.add(p.puuid);
        if (isWatched(p.puuid, nameCache, watchlist)) {
          const label = nameCache.label(p.puuid);
          onlineDebouncer.push({ label, state });
          logger.log(`[event] ${label} → online (${state})`);
        }
      }

      if (isWatched(p.puuid, nameCache, watchlist) && state === "dnd" && isInGame(detail)) {
        const gameId = detail.gameId || null;
        if (gameId && inGameNotified.get(p.puuid) !== gameId) {
          inGameNotified.set(p.puuid, gameId);
          const summary = summarizePresence(detail, championMap);
          const label = nameCache.label(p.puuid);
          inGameDebouncer.push({ label, summary });
          logger.log(`[event] ${label} → in-game ${summary?.champion || "?"} / ${summary?.queue || "?"}`);
        }
      }
    });

    let closed = false;
    client.on("close", () => { closed = true; });
    client.on("error", () => { closed = true; });

    const readyPromise = new Promise((res) => client.once("ready", res));
    await client.connect();
    await readyPromise;

    try { await client.fetchRoster(); } catch {}

    await sleep(5000);

    const currentOnline = new Set(pendingInitial.keys());

    if (isFirstSession) {
      const watchedOnline = [...pendingInitial.entries()].filter(([puuid]) =>
        isWatched(puuid, nameCache, watchlist),
      );
      const lines = watchedOnline.length === 0
        ? "Không có ai trong watchlist đang online."
        : `Watchlist đang online (${watchedOnline.length}/${currentOnline.size}):\n` +
          watchedOnline
            .map(([puuid, v]) => `• ${escapeHtml(nameCache.label(puuid))} — ${escapeHtml(stateLabel(v.state))}`)
            .join("\n");
      await tg.send(`<b>LoL Friends Tracker khởi động (cloud)</b>\n${lines}`);
      logger.log(`baseline: ${watchedOnline.length}/${currentOnline.size} watchlist friend(s) online`);
      isFirstSession = false;
    } else {
      let newOnline = 0;
      for (const [puuid, v] of pendingInitial.entries()) {
        if (!prevLolOnline.has(puuid)) {
          newOnline++;
          if (!isWatched(puuid, nameCache, watchlist)) continue;
          const label = nameCache.label(puuid);
          onlineDebouncer.push({ label, state: v.state });
          logger.log(`[event] ${label} → online (${v.state}) [post-reconnect]`);
        }
      }
      logger.log(`[reconnect] resumed — ${currentOnline.size} online (${newOnline} new)`);
    }

    // Initial-snapshot in-game noti for already-playing watched friends
    for (const [puuid, v] of pendingInitial.entries()) {
      const gameId = v.detail?.gameId || null;
      if (!gameId) continue;
      if (!isWatched(puuid, nameCache, watchlist)) continue;
      if (v.state !== "dnd" || !isInGame(v.detail)) continue;
      if (inGameNotified.get(puuid) === gameId) continue;
      inGameNotified.set(puuid, gameId);
      const summary = summarizePresence(v.detail, championMap);
      const label = nameCache.label(puuid);
      inGameDebouncer.push({ label, summary });
      logger.log(`[event] ${label} → in-game ${summary?.champion || "?"} (initial-snapshot)`);
    }

    prevLolOnline = currentOnline;
    initialSnapshotSent = true;

    while (!closed && Date.now() < refreshAt && Date.now() < deadline) {
      await sleep(15_000);
    }

    if (Date.now() >= deadline) {
      logger.log(`[runtime] reached max runtime — shutting down`);
      client.close();
      return "deadline";
    }

    if (!closed) {
      logger.log(`[auth] token nearing expiry — reconnecting`);
      client.close();
    } else {
      logger.warn(`[xmpp] session closed unexpectedly — reconnecting`);
    }
    return "continue";
  }

  while (Date.now() < deadline) {
    try {
      const result = await runSession();
      if (result === "deadline") break;
      if (usePresetTokens) {
        // Token mode can't re-auth; loop exit means token is about to expire.
        // Bail out so a fresh job (with freshly pushed tokens) takes over.
        logger.log(`[auth] preset token nearing expiry — exiting so next cron picks up fresh tokens`);
        break;
      }
    } catch (err) {
      logger.error(`[session] ${err.message}`);
      if (err.message.includes("cookies likely expired") || err.message.includes("RSO reauth")) {
        try {
          await tg.send("⚠️ <b>Tracker tạm dừng</b>\nCookies Riot hết hạn. Cần cập nhật RIOT_SSID secret.");
        } catch {}
        process.exit(2);
      }
      if (usePresetTokens) {
        logger.error(`[session] giving up — token mode can't recover from session error`);
        process.exit(3);
      }
      await sleep(15_000);
    }
  }

  logger.log(`[done] exited cleanly`);
}

main().catch((err) => {
  console.error("FATAL:", err);
  process.exit(1);
});
