# LoL Tracker · Cloudflare Workers Push Notifier (Miễn phí 100%, Tự chạy Cron 1 phút)

Chạy 24/7 trên **Cloudflare Workers (gói Free)** — **không cần Vercel**, **không cần `cron-job.org`**, **không cần Upstash Redis**!
- Tự động check 8 bạn Watchlist **mỗi 1 phút** bằng Cron tích hợp sẵn.
- Chỉ ghi KV khi có người vào/ra trận (~20 lần/ngày, nằm xa mức 1.000 lần ghi free/ngày).
- Bắn thông báo về iPhone qua **Bark** (kèm icon tướng LoL) và/hoặc **Telegram Bot**.

---

## Cách Deploy trên web Cloudflare (mất 2 phút, không cần cài gì)

### Bước 1: Tạo KV Namespace miễn phí (lưu trạng thái chống báo trùng)
1. Vào [dash.cloudflare.com](https://dash.cloudflare.com) (tạo tài khoản miễn phí nếu chưa có).
2. Menu trái → **Storage & Databases** → **Workers KV** → **Create** → đặt tên `LOL_KV` → **Add**.

### Bước 2: Deploy Worker từ GitHub
1. Menu trái → **Compute (Workers)** → **Workers & Pages** → **Create** → **Import a repository** → chọn repo `hai0z/lol-tools`.
2. Ở phần **Root directory**, nhập: `notify-cloudflare`.
3. Bấm **Deploy** (Cloudflare tự đọc [wrangler.toml](file:///g:/lol-tools/notify-cloudflare/wrangler.toml) và tự bật sẵn Cron `* * * * *` mỗi 1 phút!).

### Bước 3: Gắn KV & điền biến môi trường (Secrets)
Vào Worker `lol-tracker-notify` vừa tạo → tab **Settings**:
1. Mục **Bindings** → **Add** → **KV namespace**:
   - **Variable name:** `LOL_KV`
   - **KV namespace:** chọn `LOL_KV` vừa tạo → **Save**.
2. Mục **Variables and Secrets** → thêm các biến sau (chọn **Secret** cho các key):
   - `RIOT_API_KEY` = `RGAPI-...` *(từ developer.riotgames.com)*
   - `CRON_SECRET` = chuỗi bất kỳ (vd `lol2026`)
   - `BARK_URL` = `https://api.day.app/<KEY_APP_BARK_TREN_IPHONE>`
   - *(Tùy chọn)* `TELEGRAM_BOT_TOKEN` và `TELEGRAM_CHAT_ID` nếu muốn bắn thêm sang Telegram.

### Bước 4: Test thử ngay!
Mở link Worker của bạn trên trình duyệt:
```text
https://lol-tracker-notify.<ten-cua-ban>.workers.dev/?secret=lol2026&test=1
```
→ Thấy iPhone rung hiện **🧪 LoL Tracker · Cloudflare Push OK!** là xong hoàn toàn! Từ giờ Cloudflare tự chạy ngầm mỗi 1 phút 24/7.
