// LoL Tracker 24/7 Push Notifier on Cloudflare Workers (100% Free Tier)
// - Built-in 1-minute Cron Trigger (no cron-job.org needed)
// - Smart KV write-on-change only (~20 writes/day vs 1,000/day free limit)
// - Sends iOS Push via Bark (with champion icon) and/or Telegram Bot
// - Detects BOTH entering a match (with Duo detection) and finishing a match (Win/Loss + KDA)

const DEFAULT_WATCHLIST = [
  "daongoclin#7375",
  "Diệp Thiếu Dương#1005",
  "Lucna#Ying",
  "Minor in D#NTM02",
  "Mỳ Tôm 3 Miền#1111",
  "Nocturnal Animal#anima",
  "Shin Yuna#Mochi",
  "Vạn Sự Tùy Viên#4444",
];

const PLATFORM_TO_ACCOUNT_REGIONAL = {
  vn2: "asia",
  sg2: "asia",
  tw2: "asia",
  th2: "asia",
  ph2: "asia",
  jp1: "asia",
  kr: "asia",
  na1: "americas",
  euw1: "europe",
  eun1: "europe",
};

const PLATFORM_TO_MATCH_REGIONAL = {
  vn2: "sea",
  sg2: "sea",
  tw2: "sea",
  th2: "sea",
  ph2: "sea",
  oc1: "sea",
  jp1: "asia",
  kr: "asia",
  na1: "americas",
  euw1: "europe",
  eun1: "europe",
};

const QUEUE_LABELS = {
  400: "Đấu Thường",
  420: "Rank Đơn/Đôi",
  430: "Chọn Ẩn",
  440: "Rank Linh Hoạt",
  450: "ARAM",
  480: "Đấu Nhanh",
  490: "Đấu Nhanh",
  700: "Clash",
  720: "ARAM Clash",
  900: "URF",
  1090: "TFT Thường",
  1100: "TFT Rank",
  1400: "Sách Phép",
  1700: "Võ Đài",
  1900: "URF",
  2300: "ARAM Hỗn Loạn",
  2400: "ARAM Hỗn Loạn",
  3270: "ARAM Hỗn Loạn",
};

let _champCache = null;
const _memKv = new Map();

function getAccountRegionalHost(platform = "vn2") {
  return PLATFORM_TO_ACCOUNT_REGIONAL[String(platform || "vn2").toLowerCase()] || "asia";
}

function getMatchRegionalHost(platform = "vn2") {
  return PLATFORM_TO_MATCH_REGIONAL[String(platform || "vn2").toLowerCase()] || "sea";
}

function queueLabel(queueId, fallbackMode = "LoL") {
  return QUEUE_LABELS[Number(queueId)] || fallbackMode || "LoL";
}

function formatDuration(seconds) {
  const s = Number(seconds || 0);
  if (!Number.isFinite(s) || s <= 0) return "—";
  const m = Math.floor(s / 60);
  const rem = Math.floor(s % 60);
  return `${m}p${String(rem).padStart(2, "0")}`;
}

function escHtml(s) {
  return String(s ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function parseWatchlist(raw) {
  if (!raw || !String(raw).trim()) return DEFAULT_WATCHLIST;
  return String(raw)
    .split(/[\n,;]+/)
    .map((s) => s.trim())
    .filter((s) => s.includes("#"));
}

async function kvGetJson(env, key) {
  if (env?.LOL_KV) {
    try {
      const val = await env.LOL_KV.get(key, { type: "json" });
      return val ?? null;
    } catch {
      return null;
    }
  }
  return _memKv.get(key) ?? null;
}

async function kvPutJson(env, key, value, expirationTtl = null) {
  if (env?.LOL_KV) {
    const opts = expirationTtl ? { expirationTtl } : undefined;
    await env.LOL_KV.put(key, JSON.stringify(value), opts);
    return;
  }
  _memKv.set(key, value);
}

async function getChampionMap() {
  if (_champCache && Date.now() - _champCache.ts < 6 * 3600_000) {
    return _champCache;
  }
  try {
    const versions = await fetch("https://ddragon.leagueoflegends.com/api/versions.json").then((r) =>
      r.json(),
    );
    const version = Array.isArray(versions) && versions[0] ? versions[0] : "15.23.1";
    const data = await fetch(
      `https://ddragon.leagueoflegends.com/cdn/${version}/data/en_US/champion.json`,
    ).then((r) => r.json());
    const byId = {};
    const internalById = {};
    for (const c of Object.values(data?.data || {})) {
      byId[Number(c.key)] = c.name;
      internalById[Number(c.key)] = c.id;
    }
    _champCache = {
      ts: Date.now(),
      version,
      name: (id) => byId[Number(id)] || `Tướng #${id}`,
      iconUrl: (id) => {
        const key = internalById[Number(id)];
        return key ? `https://ddragon.leagueoflegends.com/cdn/${version}/img/champion/${key}.png` : null;
      },
    };
    return _champCache;
  } catch {
    return {
      version: "15.23.1",
      name: (id) => `Tướng #${id}`,
      iconUrl: () => null,
    };
  }
}

async function resolveEncryptedPuuid({ riotId, apiKey, platform }) {
  const hash = riotId.indexOf("#");
  if (hash <= 0 || hash === riotId.length - 1) return null;
  const gameName = riotId.slice(0, hash).trim();
  const tagLine = riotId.slice(hash + 1).trim();
  const regional = getAccountRegionalHost(platform);
  const url = `https://${regional}.api.riotgames.com/riot/account/v1/accounts/by-riot-id/${encodeURIComponent(gameName)}/${encodeURIComponent(tagLine)}`;
  const res = await fetch(url, {
    headers: { "X-Riot-Token": apiKey, Accept: "application/json" },
  });
  if (res.status === 401 || res.status === 403) {
    const err = new Error(`Riot API Key expired or invalid (${res.status})`);
    err.status = res.status;
    throw err;
  }
  if (!res.ok) return null;
  const j = await res.json();
  return j?.puuid || null;
}

async function fetchActiveGame({ puuid, apiKey, platform }) {
  const plat = String(platform || "vn2").toLowerCase();
  const url = `https://${plat}.api.riotgames.com/lol/spectator/v5/active-games/by-summoner/${encodeURIComponent(puuid)}`;
  const res = await fetch(url, {
    headers: { "X-Riot-Token": apiKey, Accept: "application/json" },
  });
  if (res.status === 404) return null;
  if (res.status === 401 || res.status === 403) {
    const err = new Error(`Riot API Key expired or invalid (${res.status})`);
    err.status = res.status;
    throw err;
  }
  if (!res.ok) return null;
  return res.json();
}

async function fetchMatchResult({ gameId, puuid, apiKey, platform }) {
  if (!gameId || !puuid) return null;
  const plat = String(platform || "vn2").toUpperCase();
  const regional = getMatchRegionalHost(platform);
  const matchId = `${plat}_${gameId}`;
  const url = `https://${regional}.api.riotgames.com/lol/match/v5/matches/${encodeURIComponent(matchId)}`;
  const res = await fetch(url, {
    headers: { "X-Riot-Token": apiKey, Accept: "application/json" },
  });
  if (!res.ok) return null;
  const data = await res.json();
  const info = data?.info;
  const p = Array.isArray(info?.participants)
    ? info.participants.find((x) => x.puuid === puuid)
    : null;
  if (!p) return null;
  const duration = Number(info.gameDuration || 0);
  const isRemake = Boolean(p.gameEndedInEarlySurrender) || (duration > 0 && duration < 240);
  return {
    matchId,
    win: Boolean(p.win),
    isRemake,
    kills: Number(p.kills || 0),
    deaths: Number(p.deaths || 0),
    assists: Number(p.assists || 0),
    championId: Number(p.championId || 0),
    duration,
    queueLabel: queueLabel(info.queueId, info.gameMode),
  };
}

async function dispatchPush(env, { title, body, icon = null }) {
  const tasks = [];

  const barkBase = String(env.BARK_URL || "").trim().replace(/\/+$/, "");
  if (barkBase) {
    const payload = {
      title,
      body,
      group: "lol-tracker",
      sound: "fanfare",
      url: "loltracker://open",
    };
    if (icon) payload.icon = icon;
    tasks.push(
      fetch(barkBase, {
        method: "POST",
        headers: { "Content-Type": "application/json; charset=utf-8" },
        body: JSON.stringify(payload),
      })
        .then((r) => ({ channel: "bark", sent: r.ok, status: r.status }))
        .catch((e) => ({ channel: "bark", sent: false, error: e.message })),
    );
  }

  const tgToken = String(env.TELEGRAM_BOT_TOKEN || "").trim();
  const tgChat = String(env.TELEGRAM_CHAT_ID || "").trim();
  if (tgToken && tgChat) {
    const text = `<b>${escHtml(title)}</b>\n${escHtml(body)}`;
    tasks.push(
      fetch(`https://api.telegram.org/bot${tgToken}/sendMessage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chat_id: tgChat,
          text,
          parse_mode: "HTML",
          disable_web_page_preview: true,
        }),
      })
        .then((r) => ({ channel: "telegram", sent: r.ok, status: r.status }))
        .catch((e) => ({ channel: "telegram", sent: false, error: e.message })),
    );
  }

  if (tasks.length === 0) return [{ channel: "none", sent: false, reason: "no_channel_configured" }];
  return Promise.all(tasks);
}

export async function runWatchlistCheck(env) {
  const apiKey = String(env.RIOT_API_KEY || "").trim();
  if (!apiKey) {
    throw Object.assign(new Error("Missing RIOT_API_KEY secret"), { status: 500 });
  }

  const platform = String(env.RIOT_PLATFORM || "vn2").toLowerCase();
  const keyTag = apiKey.slice(-6);
  const puuidCacheKey = `lol_puuid_cache:${platform}:${keyTag}`;
  const stateKey = `lol_live_state_v1:${platform}`;
  const watchlistKvKey = "lol_watchlist_v1";

  const [champMap, puuidCacheRaw, prevStateRaw, kvWatchlistRaw] = await Promise.all([
    getChampionMap(),
    kvGetJson(env, puuidCacheKey),
    kvGetJson(env, stateKey),
    kvGetJson(env, watchlistKvKey),
  ]);

  const watchlist =
    Array.isArray(kvWatchlistRaw) && kvWatchlistRaw.length > 0
      ? kvWatchlistRaw.filter((s) => typeof s === "string" && s.includes("#"))
      : parseWatchlist(env.WATCHLIST);

  const puuidCache = puuidCacheRaw && typeof puuidCacheRaw === "object" ? { ...puuidCacheRaw } : {};
  const prevState = prevStateRaw && typeof prevStateRaw === "object" ? prevStateRaw : {};
  let puuidDirty = false;

  const targets = [];
  for (const riotId of watchlist) {
    const k = riotId.toLowerCase();
    let puuid = puuidCache[k] || null;
    if (!puuid) {
      puuid = await resolveEncryptedPuuid({ riotId, apiKey, platform });
      if (puuid) {
        puuidCache[k] = puuid;
        puuidDirty = true;
      }
    }
    if (puuid) {
      targets.push({ riotId, key: k, name: riotId.split("#")[0], puuid });
    }
  }

  if (puuidDirty) {
    await kvPutJson(env, puuidCacheKey, puuidCache, 30 * 86400);
  }

  const activeMap = new Map();
  let idx = 0;
  const worker = async () => {
    while (idx < targets.length) {
      const t = targets[idx++];
      const game = await fetchActiveGame({ puuid: t.puuid, apiKey, platform });
      if (!game) continue;
      const me = Array.isArray(game.participants)
        ? game.participants.find((p) => p.puuid === t.puuid)
        : null;
      const champId = Number(me?.championId || 0);
      activeMap.set(t.key, {
        target: t,
        gameId: String(game.gameId || ""),
        queueId: Number(game.gameQueueConfigId || 0),
        queue: queueLabel(game.gameQueueConfigId, game.gameMode),
        champId,
        champName: champId > 0 ? champMap.name(champId) : "LoL",
        champIcon: champId > 0 ? champMap.iconUrl(champId) : null,
        startedAt: Number(game.gameStartTime || Date.now()),
      });
    }
  };
  await Promise.all(Array.from({ length: Math.min(4, targets.length) }, () => worker()));

  const byGameId = new Map();
  for (const entry of activeMap.values()) {
    if (!entry.gameId) continue;
    if (!byGameId.has(entry.gameId)) byGameId.set(entry.gameId, []);
    byGameId.get(entry.gameId).push(entry.target.name);
  }

  const nextState = {};
  const events = [];

  const UNINDEXED_QUEUES = new Set([2300, 2400, 3270]);

  for (const t of targets) {
    const prev = prevState[t.key] || null;
    const curr = activeMap.get(t.key) || null;
    let pendingEnd = prev?.pendingEnd || null;
    let currNotifiedEnd = Boolean(curr && prev && prev.gameId === curr.gameId && prev.notifiedEnd);

    // If friend left a previous game that was NOT already early-notified via MATCH-V5,
    // queue that finished gameId for post-game notification!
    if (prev?.gameId && !prev.notifiedEnd && (!curr || curr.gameId !== prev.gameId)) {
      pendingEnd = {
        gameId: prev.gameId,
        queueId: prev.queueId || 0,
        champName: prev.champName || "LoL",
        champIcon: prev.champIcon || null,
        queue: prev.queue || "LoL",
        startedAt: prev.startedAt || 0,
        endedAt: Date.now(),
        retries: 0,
      };
    }

    // FAST-PATH (beats Riot's 3-minute Spectator delay!):
    // While SPECTATOR-V5 still shows the game (due to 3-min spectator delay), probe MATCH-V5
    // directly for indexed modes (Rank/Normal/ARAM 450). The moment MATCH-V5 has the result
    // (~10-15s after Nexus explosion), fire the Win/Loss + KDA push immediately!
    if (
      curr &&
      !currNotifiedEnd &&
      curr.gameId &&
      !UNINDEXED_QUEUES.has(Number(curr.queueId)) &&
      prev &&
      prev.gameId === curr.gameId
    ) {
      const earlyResult = await fetchMatchResult({
        gameId: curr.gameId,
        puuid: t.puuid,
        apiKey,
        platform,
      }).catch(() => null);
      if (earlyResult) {
        const emoji = earlyResult.isRemake ? "⚪" : earlyResult.win ? "🏆" : "💀";
        const outcome = earlyResult.isRemake ? "REMAKE" : earlyResult.win ? "vừa THẮNG!" : "vừa THUA";
        const cName = earlyResult.championId > 0 ? champMap.name(earlyResult.championId) : curr.champName || "LoL";
        const cIcon = earlyResult.championId > 0 ? champMap.iconUrl(earlyResult.championId) : curr.champIcon || null;
        const title = `${emoji} ${t.name} ${outcome}`;
        const body = `${cName} · ${earlyResult.kills}/${earlyResult.deaths}/${earlyResult.assists} · ${earlyResult.queueLabel} (${formatDuration(earlyResult.duration)})`;
        const pushed = await dispatchPush(env, { title, body, icon: cIcon });
        events.push({ type: "game_end_fast", riotId: t.riotId, title, body, pushed });
        currNotifiedEnd = true;
      }
    }

    // Try to resolve & notify pending finished match:
    // - If MATCH-V5 returns data -> send full Win/Loss + K/D/A notification
    // - If MATCH-V5 doesn't index the mode (e.g. ARAM Hỗn Loạn 2400) or still 404 after 1 retry ->
    //   send a clean fallback "🏁 <Name> vừa xong trận!" notification with champion & duration!
    if (pendingEnd?.gameId) {
      const isUnindexedMode = UNINDEXED_QUEUES.has(Number(pendingEnd.queueId));
      const result = isUnindexedMode
        ? null
        : await fetchMatchResult({
            gameId: pendingEnd.gameId,
            puuid: t.puuid,
            apiKey,
            platform,
          }).catch(() => null);

      const maxRetries = isUnindexedMode ? 0 : 1;

      if (result) {
        const emoji = result.isRemake ? "⚪" : result.win ? "🏆" : "💀";
        const outcome = result.isRemake ? "REMAKE" : result.win ? "vừa THẮNG!" : "vừa THUA";
        const cName = result.championId > 0 ? champMap.name(result.championId) : pendingEnd.champName || "LoL";
        const cIcon = result.championId > 0 ? champMap.iconUrl(result.championId) : pendingEnd.champIcon || null;
        const title = `${emoji} ${t.name} ${outcome}`;
        const body = `${cName} · ${result.kills}/${result.deaths}/${result.assists} · ${result.queueLabel} (${formatDuration(result.duration)})`;
        const pushed = await dispatchPush(env, { title, body, icon: cIcon });
        events.push({ type: "game_end", riotId: t.riotId, title, body, pushed });
        pendingEnd = null;
      } else if ((pendingEnd.retries || 0) < maxRetries) {
        pendingEnd = { ...pendingEnd, retries: (pendingEnd.retries || 0) + 1 };
      } else {
        const approxSec =
          pendingEnd.startedAt > 0
            ? Math.max(0, Math.floor(((pendingEnd.endedAt || Date.now()) - pendingEnd.startedAt) / 1000))
            : 0;
        const durPart = approxSec >= 60 ? ` (~${formatDuration(approxSec)})` : "";
        const title = `🏁 ${t.name} vừa xong trận!`;
        const body = `${pendingEnd.queue} · ${pendingEnd.champName}${durPart}`;
        const pushed = await dispatchPush(env, { title, body, icon: pendingEnd.champIcon || null });
        events.push({ type: "game_end_basic", riotId: t.riotId, title, body, pushed });
        pendingEnd = null;
      }
    }

    if (curr) {
      nextState[t.key] = {
        gameId: curr.gameId,
        queueId: curr.queueId,
        queue: curr.queue,
        champId: curr.champId,
        champName: curr.champName,
        champIcon: curr.champIcon,
        startedAt: curr.startedAt,
        ...(currNotifiedEnd ? { notifiedEnd: true } : {}),
        ...(pendingEnd ? { pendingEnd } : {}),
      };
      if (!prev || prev.gameId !== curr.gameId) {
        const mates = (byGameId.get(curr.gameId) || []).filter((n) => n !== t.name);
        const duoLine = mates.length > 0 ? ` · Đánh cùng: ${mates.join(", ")}` : "";
        const title = `🎮 ${t.name} vào trận!`;
        const body = `${curr.queue} · ${curr.champName}${duoLine}`;
        const pushed = await dispatchPush(env, { title, body, icon: curr.champIcon });
        events.push({ type: "game_start", riotId: t.riotId, title, body, pushed });
      }
    } else if (pendingEnd) {
      nextState[t.key] = { pendingEnd };
    }
  }

  // Smart KV write: ONLY write when state actually changed (uses ~20 writes/day vs 1,000/day free limit!)
  const prevJson = JSON.stringify(prevState);
  const nextJson = JSON.stringify(nextState);
  if (prevJson !== nextJson) {
    await kvPutJson(env, stateKey, nextState, 6 * 3600);
  }

  return {
    ok: true,
    platform,
    hasKV: Boolean(env?.LOL_KV),
    checked: targets.length,
    inGameNow: activeMap.size,
    activeFriends: [...activeMap.values()].map((x) => ({
      riotId: x.target.riotId,
      queue: x.queue,
      champion: x.champName,
    })),
    events,
  };
}

function jsonResp(obj, status = 200) {
  return new Response(JSON.stringify(obj, null, 2), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Headers": "Content-Type, Authorization",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    },
  });
}

export default {
  // Runs every 1 minute via Cloudflare Cron, executing 2 checks ~30s apart (t=0s and t=28s)
  // with zero overlap before the next minute's cron trigger.
  async scheduled(_event, env, ctx) {
    ctx.waitUntil(
      (async () => {
        try {
          await runWatchlistCheck(env);
        } catch (err) {
          console.error("[cron:1]", err?.message);
        }
        await new Promise((r) => setTimeout(r, 28_000));
        try {
          await runWatchlistCheck(env);
        } catch (err) {
          console.error("[cron:2]", err?.message);
        }
      })(),
    );
  },

  // Manual HTTP trigger, Watchlist sync (/watchlist), and Test Push endpoint
  async fetch(request, env) {
    if (request.method === "OPTIONS") {
      return jsonResp({ ok: true }, 200);
    }

    const url = new URL(request.url);
    const secret = String(env.CRON_SECRET || "").trim();
    if (secret) {
      const q = url.searchParams.get("secret") || "";
      const auth = request.headers.get("Authorization") || "";
      const bearer = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
      if (q !== secret && bearer !== secret) {
        return jsonResp({ ok: false, error: "Unauthorized" }, 401);
      }
    }

    // Watchlist live sync from LoL Tracker mobile/desktop app!
    if (url.pathname === "/watchlist") {
      if (request.method === "POST") {
        try {
          const body = await request.json();
          const rawList = Array.isArray(body?.watchlist) ? body.watchlist : [];
          const cleaned = [...new Set(rawList.map((s) => String(s || "").trim()).filter((s) => s.includes("#")))];
          await kvPutJson(env, "lol_watchlist_v1", cleaned);
          return jsonResp({ ok: true, saved: true, count: cleaned.length, watchlist: cleaned });
        } catch (err) {
          return jsonResp({ ok: false, error: err?.message || "Invalid JSON body" }, 400);
        }
      }
      const saved = await kvGetJson(env, "lol_watchlist_v1");
      const active =
        Array.isArray(saved) && saved.length > 0 ? saved : parseWatchlist(env.WATCHLIST);
      return jsonResp({ ok: true, source: Array.isArray(saved) ? "kv" : "env_or_default", count: active.length, watchlist: active });
    }

    if (url.searchParams.get("test") === "1") {
      const pushed = await dispatchPush(env, {
        title: "🧪 LoL Tracker · Cloudflare Push OK!",
        body: "Thông báo 24/7 từ Cloudflare Workers đã hoạt động! Cron tự check mỗi 1 phút.",
      });
      return jsonResp({ ok: true, mode: "test", hasKV: Boolean(env?.LOL_KV), pushed });
    }

    try {
      const summary = await runWatchlistCheck(env);
      return jsonResp(summary);
    } catch (err) {
      return jsonResp({ ok: false, error: err?.message || "Internal error" }, err?.status || 500);
    }
  },
};
