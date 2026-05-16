import "dotenv/config";
import { Telegram } from "./telegram.js";

const tg = new Telegram({
  botToken: process.env.TELEGRAM_BOT_TOKEN,
  chatId: process.env.TELEGRAM_CHAT_ID,
});

await tg.send("<b>LoL Friends Online Tracker</b>\nTelegram OK ✓");
console.log("sent");
