// Sends iOS Push Notifications via Bark (recommended, 0$ Apple Dev needed)
// and/or Telegram Bot messages.

function escHtml(s) {
  return String(s ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

export async function sendBark({ title, body, icon = null, group = "lol-tracker", url = null, env = process.env }) {
  const base = String(env.BARK_URL || "").trim().replace(/\/+$/, "");
  if (!base) return { sent: false, channel: "bark", reason: "not_configured" };

  const payload = {
    title,
    body,
    group,
    sound: "minuet",
  };
  if (icon) payload.icon = icon;
  if (url) payload.url = url;

  const res = await fetch(base, {
    method: "POST",
    headers: { "Content-Type": "application/json; charset=utf-8" },
    body: JSON.stringify(payload),
  });
  return { sent: res.ok, channel: "bark", status: res.status };
}

export async function sendTelegram({ title, body, env = process.env }) {
  const token = String(env.TELEGRAM_BOT_TOKEN || "").trim();
  const chatId = String(env.TELEGRAM_CHAT_ID || "").trim();
  if (!token || !chatId) return { sent: false, channel: "telegram", reason: "not_configured" };

  const text = `<b>${escHtml(title)}</b>\n${escHtml(body)}`;
  const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      chat_id: chatId,
      text,
      parse_mode: "HTML",
      disable_web_page_preview: true,
    }),
  });
  return { sent: res.ok, channel: "telegram", status: res.status };
}

export async function dispatchPush({ title, body, icon = null, env = process.env }) {
  const results = await Promise.all([
    sendBark({ title, body, icon, env }).catch((e) => ({ sent: false, channel: "bark", error: e.message })),
    sendTelegram({ title, body, env }).catch((e) => ({ sent: false, channel: "telegram", error: e.message })),
  ]);
  return results;
}
