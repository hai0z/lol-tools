# LoL Friends Online Tracker

Theo dõi bạn bè LoL qua **XMPP trực tiếp** với Riot chat server. Không cần Riot Client UI mở. Gửi Telegram noti khi friend online trong LoL.

## 2 mode hoạt động

### `npm start` — XMPP (mặc định)

Đọc cookies từ `RiotGamesPrivateSettings.yaml`. Cần login Riot Client **ít nhất 1 lần** cho fresh cookies. Sau đó chạy được kể cả khi Riot Client UI đã tắt.

### `npm run start:lcu` — LCU/Riot Client API (mode cũ)

Cần Riot Client UI **đang chạy** liên tục. Đơn giản hơn, ít vùng xám hơn.

## Mode XMPP — hoạt động khi Riot Client đã tắt

```powershell
npm install
npm start
```

Lần đầu chạy:

1. Đọc cookies từ `%LOCALAPPDATA%\Riot Games\Riot Client\Data\RiotGamesPrivateSettings.yaml`
2. Reauth qua `auth.riotgames.com` để lấy `access_token`
3. Fetch PAS token + decode để biết XMPP server (`jp1.chat.si.riotgames.com` cho region asia)
4. Connect TLS socket port 5223 → SASL `X-Riot-RSO-PAS` auth → bind + session
5. Nếu Riot Client đang chạy: cache puuid→name từ local API vào `namecache.json`
6. Subscribe presences → gửi snapshot Telegram + noti khi friend mới online

### Yêu cầu

- Node.js 18+
- Login Riot Client **1 lần** để có cookies trong YAML file
- `.env` có Telegram bot token + chat_id
- Build cache name **1 lần** bằng cách mở Riot Client trong khi `npm start` (lần sau Riot Client tắt cũng OK)

### Cookies expiry

- Cookies refresh tự động mỗi lần Riot Client UI mở/đóng
- `ssid` cookie (session) thường sống ~30 ngày
- Khi cookies hết hạn: tool gửi Telegram warn → bạn mở Riot Client + login → refresh

### Access token expiry

- Mỗi access_token sống 1h
- Tool tự refresh sau 50 phút (margin 10 phút)
- Khi refresh fail: reconnect XMPP

## Cấu trúc

```text
src/
  xmpp-main.js              ← npm start
  xmpp/
    cookies.js              Parse RiotGamesPrivateSettings.yaml
    rso.js                  Reauth + PAS token + JWT decode
    xmpp.js                 TLS + SASL + stanza parser
    namecache.js            puuid → game_name cache
  lcu-main.js               ← npm run start:lcu (mode cũ)
  lcu.js                    Riot Client local API client
  telegram.js               Telegram sender
  test-telegram.js
scripts/
  lol-tracker-task.xml      import vào Task Scheduler
.env                        secrets (KHÔNG commit)
namecache.json              auto-generated cache
```

## Giới hạn của mode XMPP

- **Không 100% headless lần đầu**: cần login Riot Client ít nhất 1 lần cho cookies
- **Cần residential IP**: Cloudflare có thể block VPS/datacenter IP cho `auth.riotgames.com`
- **Cookies expire 30 ngày**: phải mở Riot Client định kỳ
- **Vùng xám ToS**: Riot có thể thay đổi auth flow bất cứ lúc nào → tool break

## Setup auto-start (Task Scheduler)

Update `scripts/start-tracker.vbs` để chỉ vào `src\xmpp-main.js`, sau đó import `scripts/lol-tracker-task.xml`.
