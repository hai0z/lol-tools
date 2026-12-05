# LoL Tracker · Vercel Push Notifier (24/7 cho iPhone & Telegram)

Bắn thông báo đẩy **24/7 kể cả khi khóa màn hình iPhone** (không cần tài khoản Apple Developer \$99, không cần sửa file `.ipa`, 0% rủi ro VAN 185) khi 8 bạn bè trong **Watchlist** vừa **vào trận** (kèm chế độ, tướng, phát hiện Duo) hoặc **vừa đánh xong** (kèm Thắng/Thua + KDA).

---

## Bước 1: Cài app nhận Push trên iPhone (chọn 1 trong 2)
- **Cách khuyên dùng (Bark — siêu nhanh, hiện icon tướng LoL):**
  1. Tải app **Bark** (miễn phí trên App Store).
  2. Mở Bark → copy đường dẫn dạng `https://api.day.app/xxxxxxxxxxxx` → dùng cho biến `BARK_URL`.
- **Hoặc dùng Telegram Bot:** điền `TELEGRAM_BOT_TOKEN` và `TELEGRAM_CHAT_ID`. *(Có thể bật cả 2 cùng lúc!)*

---

## Bước 2: Deploy lên Vercel (miễn phí)
1. Vào [vercel.com](https://vercel.com) → **Add New Project** → chọn repo `hai0z/lol-tools`.
2. Ở mục **Root Directory**, bấm **Edit** và chọn thư mục **`notify-vercel`**.
3. Mở mục **Environment Variables**, thêm các biến sau:
   - `RIOT_API_KEY` = `RGAPI-...` *(từ developer.riotgames.com)*
   - `RIOT_PLATFORM` = `vn2`
   - `CRON_SECRET` = một chuỗi bí mật bất kỳ (ví dụ `lol2026secret`)
   - `BARK_URL` = `https://api.day.app/<KEY_CUA_BAN>` *(và/hoặc `TELEGRAM_BOT_TOKEN` + `TELEGRAM_CHAT_ID`)*
4. Bấm **Deploy**.

---

## Bước 3: Gắn Upstash Redis miễn phí (để không báo trùng)
1. Trong Project trên Vercel → mở tab **Storage** → **Create Database** → chọn **Upstash Redis** (gói Free).
2. Bấm **Connect to Project** — Vercel tự thêm 2 biến `UPSTASH_REDIS_REST_URL` và `UPSTASH_REDIS_REST_TOKEN` cho bạn.
3. Vào tab **Deployments** → **Redeploy** 1 lần để nhận biến môi trường mới.

---

## Bước 4: Test thử & Cài Cron gọi mỗi 1 phút (miễn phí)
1. Mở trình duyệt truy cập thử để test push về iPhone ngay lập tức:
   ```text
   https://<TEN-APP-CUA-BAN>.vercel.app/api/check?secret=lol2026secret&test=1
   ```
   → Thấy điện thoại rung hiện **🧪 LoL Tracker · Test Push** là thành công!
2. Vào [cron-job.org](https://cron-job.org) (miễn phí) → **Create Cronjob**:
   - **URL:** `https://<TEN-APP-CUA-BAN>.vercel.app/api/check?secret=lol2026secret`
   - **Schedule:** Every **1 minute** (`* * * * *`)
   - **Save** → Xong! Từ giờ 8 bạn Watchlist vào trận hoặc đánh xong sẽ tự báo về iPhone 24/7.
