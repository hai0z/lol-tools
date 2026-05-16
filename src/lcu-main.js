import "dotenv/config";
import { setTimeout as sleep } from "node:timers/promises";
import { findRiotClientLockfile, readLockfile, RiotClientApi } from "./lcu.js";
import { Telegram, escapeHtml } from "./telegram.js";

const POLL_INTERVAL_SECONDS = Number(process.env.LCU_POLL_INTERVAL_SECONDS || 15);
const LOCKFILE_PATH_OVERRIDE = process.env.LCU_LOCKFILE_PATH || null;
const PRODUCT_FILTER = "league_of_legends";

function friendLabel(p) {
  const tag = p.game_tag ? `#${p.game_tag}` : "";
  const name = p.game_name || p.name || "(unknown)";
  return `${name}${tag}`;
}

function stateLabel(state) {
  switch (state) {
    case "chat": return "online";
    case "away": return "AFK";
    case "dnd": return "in-game";
    default: return state || "unknown";
  }
}

function indexLolOnline(presences) {
  const map = new Map();
  for (const p of presences) {
    if (p.product !== PRODUCT_FILTER) continue;
    if (!p.puuid) continue;
    map.set(p.puuid, { label: friendLabel(p), state: p.state });
  }
  return map;
}

async function waitForLockfile(logger) {
  let warned = false;
  while (true) {
    const found = await findRiotClientLockfile([LOCKFILE_PATH_OVERRIDE]);
    if (found) return found;
    if (!warned) {
      logger.log("Waiting for Riot Client (lockfile)... Open the Riot Client launcher.");
      warned = true;
    }
    await sleep(5000);
  }
}

async function connect(logger) {
  while (true) {
    const lockfilePath = await waitForLockfile(logger);
    try {
      const lock = await readLockfile(lockfilePath);
      const api = new RiotClientApi({ port: lock.port, password: lock.password, logger });
      const me = await api.getSelfSession();
      const meLabel = me ? `${me.game_name}#${me.game_tag}` : "(unknown)";
      logger.log(`Connected to Riot Client as ${meLabel} (port ${lock.port})`);
      return { api, lockfilePath };
    } catch (err) {
      logger.warn(`Riot Client connect failed: ${err.message} — retry in 5s`);
      await sleep(5000);
    }
  }
}

async function main() {
  const logger = console;
  const tg = new Telegram({
    botToken: process.env.TELEGRAM_BOT_TOKEN,
    chatId: process.env.TELEGRAM_CHAT_ID,
    logger,
  });

  let { api } = await connect(logger);

  let prevOnline = new Map();
  try {
    const presences = await api.getPresences();
    prevOnline = indexLolOnline(presences);
    if (prevOnline.size === 0) {
      await tg.send("<b>LoL Friends Tracker khởi động</b>\nKhông có ai đang online trong LoL.");
    } else {
      const lines = [...prevOnline.values()]
        .map((v) => `• ${escapeHtml(v.label)} — ${escapeHtml(stateLabel(v.state))}`)
        .join("\n");
      await tg.send(`<b>LoL Friends Tracker khởi động</b>\nĐang online trong LoL (${prevOnline.size}):\n${lines}`);
    }
    logger.log(`baseline: ${prevOnline.size} friend(s) online in LoL`);
  } catch (err) {
    logger.error(`initial snapshot failed: ${err.message}`);
  }

  logger.log(`polling every ${POLL_INTERVAL_SECONDS}s — Ctrl+C to stop`);

  while (true) {
    await sleep(POLL_INTERVAL_SECONDS * 1000);

    let presences;
    try {
      presences = await api.getPresences();
    } catch (err) {
      logger.warn(`getPresences failed: ${err.message} — reconnecting`);
      ({ api } = await connect(logger));
      continue;
    }

    const currentOnline = indexLolOnline(presences);

    for (const [puuid, info] of currentOnline) {
      if (!prevOnline.has(puuid)) {
        try {
          await tg.send(`🟢 <b>${escapeHtml(info.label)}</b> vừa online trong LoL`);
          logger.log(`[noti] ${info.label} → online`);
        } catch (err) {
          logger.error(`telegram send failed: ${err.message}`);
        }
      }
    }

    prevOnline = currentOnline;
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
