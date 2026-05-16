import "dotenv/config";
import { setTimeout as sleep } from "node:timers/promises";
import { readRiotCookies } from "./xmpp/cookies.js";
import { reauth, fetchPasToken, fetchEntitlementsToken, decodeJwtPayload } from "./xmpp/rso.js";
import { RiotXmppClient } from "./xmpp/xmpp.js";
import { NameCache } from "./xmpp/namecache.js";
import { loadWatchlist, isWatched } from "./xmpp/watchlist.js";
import { ChampionMap } from "./xmpp/champions.js";
import { ItemMap } from "./xmpp/items.js";
import { summarizePresence, isInGame, queueLabel } from "./xmpp/presence-detail.js";
import { MatchHistoryClient, extractParticipant } from "./xmpp/matchhistory.js";
import { rankInTeam, renderTeamTable } from "./xmpp/team-rank.js";
import { Debouncer } from "./xmpp/debouncer.js";
import { AutoAcceptManager } from "./xmpp/auto-accept.js";
import { AugmentDb, fetchChampionAugmentStats } from "./xmpp/augments.js";
import { LiveGameWatcher } from "./xmpp/live-game-watcher.js";
import { ChampionTierList } from "./xmpp/champion-tier.js";
import { ChampSelectWatcher, extractAramChampSelect } from "./xmpp/champ-select-watcher.js";
import { Telegram, escapeHtml } from "./telegram.js";

const POST_GAME_FETCH_DELAY_MS = 30_000; // wait 30s after game-end for cloud to ingest
const TOKEN_REFRESH_MARGIN_MS = 10 * 60 * 1000; // refresh 10 min before expiry

// Debounce windows: collect events, send one merged message after this idle
// period. Post-game is sent immediately per match (no batching) so the
// friend's KDA hits Telegram as soon as the cloud has the data.
const ONLINE_DEBOUNCE_MS = 5_000;
const IN_GAME_DEBOUNCE_MS = 10_000;

function stateLabel(s) {
  switch (s) {
    case "chat": return "online";
    case "away": return "AFK";
    case "dnd": return "in-game";
    default: return s || "offline";
  }
}

async function fetchFreshTokens(logger) {
  const cookies = await readRiotCookies();
  const tokens = await reauth(cookies);
  const pas = await fetchPasToken(tokens.access_token);
  const entitlements = await fetchEntitlementsToken(tokens.access_token);
  const pasPayload = decodeJwtPayload(pas);
  logger.log(
    `[auth] tokens acquired — affinity=${pasPayload.affinity}/${pasPayload["desired.affinity"]}, expires in ${tokens.expires_in}s`,
  );
  return {
    accessToken: tokens.access_token,
    pasToken: pas,
    entitlementsToken: entitlements,
    expiresIn: tokens.expires_in,
  };
}

const fmtNum = (n) => new Intl.NumberFormat("en-US").format(n);

function formatPostGameEntry({ label, participant, participants, puuid, queueId, gameDuration, itemMap }) {
  const k = participant.kills ?? 0;
  const d = participant.deaths ?? 0;
  const a = participant.assists ?? 0;
  const kdaRatioStr = d === 0 ? "Perfect" : ((k + a) / d).toFixed(2);
  const champ = participant.championName || `Champion ${participant.championId}`;
  const dmg = participant.totalDamageDealtToChampions ?? 0;
  const taken = participant.totalDamageTaken ?? 0;
  const mit = participant.damageSelfMitigated ?? 0;
  const result = participant.win ? "🟢 THẮNG" : "🔴 THUA";
  const queue = queueLabel(queueId) || `Queue ${queueId}`;
  const dur = gameDuration ? `${Math.floor(gameDuration / 60)} phút ${String(gameDuration % 60).padStart(2, "0")}s` : "";

  const lines = [
    `${result}  <b>${escapeHtml(label)}</b>`,
    `${escapeHtml(champ)} — ${escapeHtml(queue)}${dur ? ` (${dur})` : ""}`,
    `KDA  <b>${k}/${d}/${a}</b>  (${kdaRatioStr})`,
    `Sát thương  gây ${fmtNum(dmg)} · nhận ${fmtNum(taken)} · chặn ${fmtNum(mit)}`,
  ];

  // Team ranking — friend's position among 5 allies, across multiple metrics.
  if (Array.isArray(participants) && participants.length > 0 && puuid) {
    const ranks = rankInTeam(participants, puuid);
    if (ranks) {
      lines.push(
        `Xếp hạng trong team: ` +
          `Sát thương <b>${ranks.dmg.rank}/${ranks.dmg.total}</b> · ` +
          `KDA <b>${ranks.kda.rank}/${ranks.kda.total}</b> · ` +
          `Vàng <b>${ranks.gold.rank}/${ranks.gold.total}</b> · ` +
          `Trâu <b>${ranks.taken.rank}/${ranks.taken.total}</b>`,
      );
    }
  }

  if (itemMap) {
    // item0..item5 are the 6 equipped item slots; item6 is the trinket.
    const itemIds = [0, 1, 2, 3, 4, 5].map((i) => participant[`item${i}`]).filter((id) => id && id !== 0);
    if (itemIds.length > 0) {
      const names = itemIds.map((id) => itemMap.name(id)).filter(Boolean);
      lines.push(`Đồ: ${names.map(escapeHtml).join(" · ")}`);
    }
    const trinket = participant.item6;
    if (trinket) lines.push(`Mắt/Trinket: ${escapeHtml(itemMap.name(trinket))}`);
  }

  // Compact team table (5 allies, sorted by damage).
  if (Array.isArray(participants) && participants.length > 0 && puuid) {
    const table = renderTeamTable(participants, puuid);
    if (table) {
      lines.push("\n<b>Team (sort theo Sát thương)</b>");
      lines.push(table);
    }
  }

  return lines.join("\n");
}

async function fetchPostGameStats({ matchClient, puuid, label, expectedGameId, logger }) {
  // Cloud takes time to ingest the just-finished match. Wait, then poll
  // a few times before giving up. Returns the formatted line, or null.
  for (let attempt = 0; attempt < 4; attempt++) {
    await sleep(attempt === 0 ? POST_GAME_FETCH_DELAY_MS : 30_000);
    try {
      const summary = await matchClient.getSummaryByPuuid(puuid, 3);
      const expectedSuffix = `_${expectedGameId}`;
      const entry = summary.find((e) => (e.metadata?.match_id || "").endsWith(expectedSuffix));
      if (!entry) {
        logger.log(`[post-game] ${label}: game ${expectedGameId} not yet on cloud (attempt ${attempt + 1})`);
        continue;
      }
      const participant = extractParticipant(entry, puuid);
      if (!participant) {
        logger.warn(`[post-game] ${label}: participant not in match ${expectedGameId}`);
        return null;
      }
      logger.log(`[post-game] ${label} → ${participant.championName} ${participant.kills}/${participant.deaths}/${participant.assists} ${participant.win ? "W" : "L"}`);
      return {
        label,
        participant,
        participants: entry.json?.participants || [],
        puuid,
        queueId: entry.json?.queueId,
        gameDuration: entry.json?.gameDuration,
        gameId: expectedGameId,
      };
    } catch (err) {
      logger.warn(`[post-game] ${label} attempt ${attempt + 1}: ${err.message}`);
    }
  }
  logger.warn(`[post-game] ${label}: gave up on game ${expectedGameId}`);
  return null;
}

async function main() {
  const logger = console;
  const tg = new Telegram({
    botToken: process.env.TELEGRAM_BOT_TOKEN,
    chatId: process.env.TELEGRAM_CHAT_ID,
    logger,
  });

  const nameCache = new NameCache(logger);
  await nameCache.load();
  await nameCache.refreshFromRiotClient(); // populate from Riot Client if running

  const watchlist = await loadWatchlist(logger);
  const championMap = new ChampionMap(logger);
  await championMap.load();
  const itemMap = new ItemMap(logger);
  await itemMap.load();
  const augmentDb = new AugmentDb(logger);
  await augmentDb.load();
  const tierList = new ChampionTierList(logger);
  await tierList.load();

  // Live-game watcher — when YOU enter an ARAM Mayhem game, fetch top
  // augment recommendations for your champion and send to Telegram.
  const liveWatcher = new LiveGameWatcher({
    logger,
    onGameStart: async ({ championName, gameMode }) => {
      // Only useful for ARAM Mayhem (KIWI gameMode); ignore other modes.
      if (gameMode !== "KIWI") {
        logger.log(`[live-game] gameMode=${gameMode} — not ARAM Mayhem, skip augment suggest`);
        return;
      }
      const champId = championMap.idByInternalName(championName);
      if (!champId) {
        logger.warn(`[live-game] cannot map champion '${championName}' to numeric id`);
        return;
      }
      const champLabel = championMap.name(champId);
      try {
        const top = await fetchChampionAugmentStats(champId, { topN: 10, minGames: 100 });
        if (top.length === 0) {
          await tg.send(`<b>${escapeHtml(champLabel)} — ARAM Hỗn Loạn</b>\nChưa đủ data thống kê cho champion này.`);
          return;
        }
        const lines = [
          `<b>🔮 Gợi ý Lõi cho ${escapeHtml(champLabel)}</b>`,
          `Top ${top.length} (sort theo win rate, min 100 trận)`,
          "",
        ];
        let rank = 1;
        for (const a of top) {
          const meta = augmentDb.get(a.id);
          const name = meta?.nameTRA || `Augment #${a.id}`;
          const rarity = augmentDb.rarityLabel(a.id);
          const wr = (a.winRate * 100).toFixed(1);
          const pr = (a.pickRate * 100).toFixed(1);
          lines.push(`${rank}. ${rarity} <b>${escapeHtml(name)}</b>`);
          lines.push(`    WR ${wr}% · Pick ${pr}% · ${a.games} trận`);
          rank++;
        }
        await tg.send(lines.join("\n"));
        logger.log(`[live-game] sent ${top.length} augment suggestions for ${championName}`);
      } catch (err) {
        logger.error(`[live-game] augment fetch failed: ${err.message}`);
      }
    },
  });
  liveWatcher.start();

  // Champ select watcher — when YOU enter ARAM Mayhem champ select,
  // send tier-ranked summary of bench + teammate picks to Telegram.
  const champSelectWatcher = new ChampSelectWatcher({
    logger,
    onChampSelect: async ({ session, queueId, isSwap }) => {
      // 2400/2300 = ARAM Mayhem queue thường; 3270 = custom mode test;
      // include both so testing in custom doesn't disturb teammates.
      const ARAM_MAYHEM_QUEUES = [2400, 2300, 3270];
      if (!ARAM_MAYHEM_QUEUES.includes(queueId)) {
        logger.log(`[champ-select] queueId=${queueId} — not ARAM Mayhem, skip`);
        return;
      }
      const info = extractAramChampSelect(session);
      if (!info.isAram) {
        logger.log(`[champ-select] no bench (not ARAM-like), skip`);
        return;
      }

      const headerEmoji = isSwap ? "🔄" : "⚔️";
      const headerText = isSwap ? "Bạn vừa SWAP" : "Champ Select";
      const lines = [`<b>${headerEmoji} ${headerText} — ARAM Hỗn Loạn</b>`];

      // Your assigned champion + tier
      if (info.myChampionId) {
        const mine = tierList.rank([info.myChampionId], championMap)[0];
        lines.push("");
        const verb = isSwap ? "Tướng mới" : "Bạn random được";
        lines.push(`${verb}: ${mine.tierEmoji} <b>${escapeHtml(mine.name)}</b> (tier ${mine.tierLabel}, WR ${(mine.winRate * 100).toFixed(1)}%)`);
      }

      // Bench (swap pool)
      if (info.benchIds.length > 0) {
        const ranked = tierList.rank(info.benchIds, championMap);
        lines.push("");
        lines.push(`<b>📦 Bench (${info.benchIds.length}) — sort theo tier</b>`);
        for (const c of ranked.slice(0, 10)) {
          lines.push(`${c.tierEmoji} ${c.tierLabel}  ${escapeHtml(c.name)} (WR ${(c.winRate * 100).toFixed(1)}%)`);
        }
        // Top recommendation
        const best = ranked[0];
        const mineStats = tierList.get(info.myChampionId);
        if (best && mineStats && best.tier < mineStats.tier) {
          lines.push("");
          lines.push(`💡 <b>Khuyến nghị:</b> Swap sang ${escapeHtml(best.name)} (tier ${best.tierLabel}, hơn ${mineStats.tier - best.tier} bậc).`);
        }
      }

      // Teammate picks
      const teammates = info.teamPicks
        .filter((p) => !p.isMe && p.championId > 0)
        .map((p) => tierList.rank([p.championId], championMap)[0]);
      if (teammates.length > 0) {
        lines.push("");
        lines.push(`<b>👥 Đồng đội đã pick</b>`);
        for (const t of teammates) {
          lines.push(`${t.tierEmoji} ${t.tierLabel}  ${escapeHtml(t.name)}`);
        }
      }

      await tg.send(lines.join("\n"));
      logger.log(`[champ-select] sent summary — bench ${info.benchIds.length}, teammates ${teammates.length}`);
    },
  });
  champSelectWatcher.start();

  // Auto-accept ready-check — opt-in via env (off by default).
  if (process.env.AUTO_ACCEPT === "true") {
    const autoAccept = new AutoAcceptManager({
      logger,
      onAcceptSuccess: async () => {
        try { await tg.send("✅ Đã auto-accept queue"); } catch {}
      },
    });
    autoAccept.start();
  }

  // Track LoL-online puuids across sessions. Survives reconnect/wake-from-sleep.
  let prevLolOnline = new Set();
  // Track which watched friends we've already sent an "in-game" noti for in
  // their current game, keyed by puuid -> gameId.
  const inGameNotified = new Map();
  // Track gameIds we've already sent a post-game noti for.
  const postGameNotified = new Set();
  // Most recent in-game gameId per watched puuid.
  const lastInGameId = new Map();
  let isFirstSession = true;

  // ---- Debouncers: merge bursts of events into single Telegram messages ----

  const onlineDebouncer = new Debouncer({
    delayMs: ONLINE_DEBOUNCE_MS,
    logger,
    onFlush: async (events) => {
      // events: [{ label, state }]
      // Dedupe by label (last state wins) in case same friend appears twice.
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
      // events: [{ label, summary }]
      // Dedupe by label (last summary wins).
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

  // Post-game noti is sent per-friend immediately (no debouncer) — the
  // user wants KDA in Telegram as soon as the cloud has the match data.

  async function runSession() {
    const { accessToken, pasToken, entitlementsToken, expiresIn } = await fetchFreshTokens(logger);
    const refreshAt = Date.now() + Math.max(60_000, expiresIn * 1000 - TOKEN_REFRESH_MARGIN_MS);

    const matchClient = new MatchHistoryClient({
      accessToken,
      entitlementsToken,
      platformId: "vn2",
      logger,
    });

    const client = new RiotXmppClient({
      accessToken,
      pasToken,
      logger: { log: () => {}, warn: logger.warn.bind(logger), error: logger.error.bind(logger) },
    });

    let initialSnapshotSent = false;
    let pendingInitial = new Map(); // puuid -> { state, detail }

    function handleGameEnd(puuid) {
      const endedGameId = lastInGameId.get(puuid);
      if (!endedGameId) return;
      lastInGameId.delete(puuid);
      inGameNotified.delete(puuid);
      if (postGameNotified.has(`${puuid}:${endedGameId}`)) return;
      if (!isWatched(puuid, nameCache, watchlist)) return;
      postGameNotified.add(`${puuid}:${endedGameId}`);
      const label = nameCache.label(puuid);
      logger.log(`[game-end] ${label} ended game ${endedGameId} — fetching stats`);
      // Fire-and-forget: fetch stats from cloud, send to Telegram immediately.
      fetchPostGameStats({
        matchClient,
        puuid,
        label,
        expectedGameId: endedGameId,
        logger,
      })
        .then((data) => {
          if (!data) return;
          return tg.send(formatPostGameEntry({ ...data, itemMap }));
        })
        .catch((err) => logger.error(`post-game fetch failed for ${label}: ${err.message}`));
    }

    client.on("presence", (p) => {
      if (!p.lol) {
        if (p.type === "unavailable" && prevLolOnline.has(p.puuid)) {
          handleGameEnd(p.puuid);
          prevLolOnline.delete(p.puuid);
        }
        return;
      }

      const state = p.lol.state;
      const detail = p.lol.detail;
      const isOnline = state === "chat" || state === "away" || state === "dnd";

      if (!isOnline) {
        handleGameEnd(p.puuid);
        prevLolOnline.delete(p.puuid);
        return;
      }

      // Detect game-end: was in-game with gameId X, now no longer in-game OR
      // playing a different gameId.
      const currentGameId = isInGame(detail) ? detail?.gameId : null;
      const previousGameId = lastInGameId.get(p.puuid);
      if (previousGameId && previousGameId !== currentGameId) {
        // Either ended (no current game) or moved on to another match.
        handleGameEnd(p.puuid);
      }
      if (currentGameId) {
        lastInGameId.set(p.puuid, currentGameId);
      }

      if (!initialSnapshotSent) {
        pendingInitial.set(p.puuid, { state, detail });
        return;
      }

      // Online noti — watchlist only, batched.
      if (!prevLolOnline.has(p.puuid)) {
        prevLolOnline.add(p.puuid);
        if (isWatched(p.puuid, nameCache, watchlist)) {
          const label = nameCache.label(p.puuid);
          onlineDebouncer.push({ label, state });
          logger.log(`[event] ${label} → online (${state})`);
        }
      }

      // Detailed "entered match" noti — only for watchlisted friends — batched.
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

    // connect() resolves after handshake; 'ready' is emitted in the same tick.
    // Subscribe to 'ready' BEFORE connect to avoid a race.
    const readyPromise = new Promise((res) => client.once("ready", res));
    await client.connect();
    await readyPromise;

    // Fetch roster (best effort — may fail). Just to trigger presence push.
    try { await client.fetchRoster(); } catch {}

    // Wait 5s for initial presences to flow in
    await sleep(5000);

    const currentOnline = new Set(pendingInitial.keys());

    function sendInGameDetail(puuid, st, detail) {
      const gameId = detail?.gameId || null;
      if (!gameId) return;
      if (!isWatched(puuid, nameCache, watchlist)) return;
      if (st !== "dnd" || !isInGame(detail)) return;
      if (inGameNotified.get(puuid) === gameId) return;
      inGameNotified.set(puuid, gameId);
      const summary = summarizePresence(detail, championMap);
      const label = nameCache.label(puuid);
      inGameDebouncer.push({ label, summary });
      logger.log(`[event] ${label} → in-game ${summary?.champion || "?"} (initial-snapshot)`);
    }

    if (isFirstSession) {
      // First-time boot: send snapshot — watchlist friends only.
      const watchedOnline = [...pendingInitial.entries()].filter(([puuid]) =>
        isWatched(puuid, nameCache, watchlist),
      );
      if (watchedOnline.length === 0) {
        await tg.send("<b>LoL Friends Tracker khởi động</b>\nKhông có ai trong watchlist đang online.");
      } else {
        const lines = watchedOnline
          .map(([puuid, v]) => `• ${escapeHtml(nameCache.label(puuid))} — ${escapeHtml(stateLabel(v.state))}`)
          .join("\n");
        await tg.send(`<b>LoL Friends Tracker khởi động</b>\nWatchlist đang online (${watchedOnline.length}/${currentOnline.size}):\n${lines}`);
      }
      logger.log(`baseline: ${watchedOnline.length}/${currentOnline.size} watchlist friend(s) online`);
      isFirstSession = false;
    } else {
      // Reconnect (token refresh / wake-from-sleep / socket reset).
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
      logger.log(`[reconnect] resumed — ${currentOnline.size} online (${newOnline} new since last session)`);
    }

    // For watchlisted friends already in-game when we connected, send detail
    // noti now (deduped by gameId — won't re-notify after reconnect).
    for (const [puuid, v] of pendingInitial.entries()) {
      sendInGameDetail(puuid, v.state, v.detail);
    }

    prevLolOnline = currentOnline;
    initialSnapshotSent = true;

    // Run until refresh time or socket close
    while (!closed && Date.now() < refreshAt) {
      await sleep(15_000);
    }

    if (!closed) {
      logger.log(`[auth] token nearing expiry — reconnecting`);
      client.close();
    } else {
      logger.warn(`[xmpp] session closed unexpectedly — reconnecting`);
    }
  }

  // Outer loop: token refresh / reconnect forever.
  while (true) {
    try {
      await runSession();
    } catch (err) {
      logger.error(`[session] ${err.message}`);
      if (err.message.includes("cookies likely expired") || err.message.includes("RSO reauth")) {
        try {
          await tg.send("⚠️ <b>Tracker tạm dừng</b>\nCookies Riot hết hạn. Mở Riot Client và đăng nhập lại để refresh.");
        } catch {}
        // wait 5 min before retry
        await sleep(5 * 60_000);
      } else {
        await sleep(15_000);
      }
    }
  }
}

main().catch((err) => {
  console.error("FATAL:", err);
  process.exit(1);
});
