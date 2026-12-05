import {
  DEFAULT_WATCHLIST,
  fetchActiveGame,
  fetchMatchResult,
  formatDuration,
  getChampionMap,
  queueLabel,
  resolveEncryptedPuuid,
} from "../lib/riot.js";
import { hasPersistentStore, kvGetJson, kvSetJson } from "../lib/store.js";
import { dispatchPush } from "../lib/notify.js";

function parseWatchlist(raw) {
  if (!raw || !String(raw).trim()) return DEFAULT_WATCHLIST;
  return String(raw)
    .split(/[\n,;]+/)
    .map((s) => s.trim())
    .filter((s) => s.includes("#"));
}

function isAuthorized(req, env) {
  const secret = String(env.CRON_SECRET || "").trim();
  if (!secret) return true;
  const url = new URL(req.url, "http://localhost");
  const qSecret = url.searchParams.get("secret") || "";
  const auth = String(req.headers?.authorization || "");
  const bearer = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  return qSecret === secret || bearer === secret;
}

export default async function handler(req, res) {
  const env = process.env;
  if (!isAuthorized(req, env)) {
    return res.status(401).json({ ok: false, error: "Unauthorized (wrong secret)" });
  }

  const url = new URL(req.url, "http://localhost");
  if (url.searchParams.get("test") === "1") {
    const pushed = await dispatchPush({
      title: "🧪 LoL Tracker · Test Push",
      body: "Thông báo từ Vercel đã kết nối thành công! Sẵn sàng báo khi 8 bạn Watchlist vào trận.",
      env,
    });
    return res.status(200).json({ ok: true, mode: "test", persistentStore: hasPersistentStore(env), pushed });
  }

  const apiKey = String(env.RIOT_API_KEY || "").trim();
  if (!apiKey) {
    return res.status(500).json({ ok: false, error: "Missing RIOT_API_KEY environment variable" });
  }

  const platform = String(env.RIOT_PLATFORM || "vn2").toLowerCase();
  const watchlist = parseWatchlist(env.WATCHLIST);
  const keyTag = apiKey.slice(-6);
  const puuidCacheKey = `lol_puuid_cache:${platform}:${keyTag}`;
  const stateKey = `lol_live_state_v1:${platform}`;

  try {
    const [champMap, puuidCacheRaw, prevStateRaw] = await Promise.all([
      getChampionMap(),
      kvGetJson(puuidCacheKey, env),
      kvGetJson(stateKey, env),
    ]);

    const puuidCache = puuidCacheRaw && typeof puuidCacheRaw === "object" ? { ...puuidCacheRaw } : {};
    const prevState = prevStateRaw && typeof prevStateRaw === "object" ? prevStateRaw : {};
    let puuidCacheDirty = false;

    // 1. Resolve 78-char encrypted PUUID for each watchlist Riot ID (cached in Redis!)
    const targets = [];
    for (const riotId of watchlist) {
      const k = riotId.toLowerCase();
      let puuid = puuidCache[k] || null;
      if (!puuid) {
        puuid = await resolveEncryptedPuuid({ riotId, apiKey, platform });
        if (puuid) {
          puuidCache[k] = puuid;
          puuidCacheDirty = true;
        }
      }
      if (puuid) {
        targets.push({ riotId, key: k, name: riotId.split("#")[0], puuid });
      }
    }

    if (puuidCacheDirty) {
      await kvSetJson(puuidCacheKey, puuidCache, 30 * 86400, env);
    }

    // 2. Check SPECTATOR-V5 for every target in parallel (bounded concurrency = 4)
    const activeMap = new Map(); // key -> { target, game, champId, champName, champIcon, queue }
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
          queue: queueLabel(game.gameQueueConfigId, game.gameMode),
          champId,
          champName: champId > 0 ? champMap.name(champId) : "LoL",
          champIcon: champId > 0 ? champMap.iconUrl(champId) : null,
          startedAt: Number(game.gameStartTime || Date.now()),
        });
      }
    };
    await Promise.all(Array.from({ length: Math.min(4, targets.length) }, () => worker()));

    // Detect Duo/Party friends sharing the exact same active gameId
    const byGameId = new Map();
    for (const entry of activeMap.values()) {
      if (!entry.gameId) continue;
      if (!byGameId.has(entry.gameId)) byGameId.set(entry.gameId, []);
      byGameId.get(entry.gameId).push(entry.target.name);
    }

    const nextState = {};
    const events = [];

    // 3. Diff previous state vs current active games -> dispatch Push Notifications!
    for (const t of targets) {
      const prev = prevState[t.key] || null;
      const curr = activeMap.get(t.key) || null;

      if (curr) {
        nextState[t.key] = {
          gameId: curr.gameId,
          queue: curr.queue,
          champId: curr.champId,
          champName: curr.champName,
          startedAt: curr.startedAt,
        };

        // Newly entered a game!
        if (!prev || prev.gameId !== curr.gameId) {
          const mates = (byGameId.get(curr.gameId) || []).filter((n) => n !== t.name);
          const duoLine = mates.length > 0 ? ` · Đánh cùng: ${mates.join(", ")}` : "";
          const title = `🎮 ${t.name} vào trận!`;
          const body = `${curr.queue} · ${curr.champName}${duoLine}`;
          const pushed = await dispatchPush({ title, body, icon: curr.champIcon, env });
          events.push({ type: "game_start", riotId: t.riotId, title, body, pushed });
        }
      } else if (prev?.gameId) {
        // Was in a game on previous tick, now finished -> fetch post-game result from MATCH-V5!
        const result = await fetchMatchResult({
          gameId: prev.gameId,
          puuid: t.puuid,
          apiKey,
          platform,
        }).catch(() => null);

        if (result) {
          const emoji = result.isRemake ? "⚪" : result.win ? "🏆" : "💀";
          const outcome = result.isRemake ? "REMAKE" : result.win ? "vừa THẮNG!" : "vừa THUA";
          const cName = result.championId > 0 ? champMap.name(result.championId) : prev.champName || "LoL";
          const cIcon = result.championId > 0 ? champMap.iconUrl(result.championId) : null;
          const title = `${emoji} ${t.name} ${outcome}`;
          const body = `${cName} · ${result.kills}/${result.deaths}/${result.assists} · ${result.queueLabel} (${formatDuration(result.duration)})`;
          const pushed = await dispatchPush({ title, body, icon: cIcon, env });
          events.push({ type: "game_end", riotId: t.riotId, title, body, pushed });
        }
      }
    }

    await kvSetJson(stateKey, nextState, 6 * 3600, env);

    return res.status(200).json({
      ok: true,
      platform,
      persistentStore: hasPersistentStore(env),
      checked: targets.length,
      inGameNow: activeMap.size,
      activeFriends: [...activeMap.values()].map((x) => ({
        riotId: x.target.riotId,
        queue: x.queue,
        champion: x.champName,
      })),
      events,
    });
  } catch (err) {
    const status = err?.status === 401 || err?.status === 403 ? err.status : 500;
    return res.status(status).json({
      ok: false,
      error: err?.message || "Internal error",
    });
  }
}
