# LoL Tracker Mobile (iOS · React Native Expo)

Phiên bản di động **độc lập hoàn toàn (không cần server)** dành cho iOS: mở app lên là kết nối thẳng tới Riot XMPP (`5223/TLS`) ở chế độ **ẩn danh (`<show>offline</show>`)** để xem danh sách bạn bè đang **Online / In-game / AFK**, chế độ chơi (`ARAM Hỗn Loạn`, `Rank`, `TFT`, ...), tướng đang đánh và thời gian trong trận.

## Tính năng chính
- **Không cần server trung gian:** đăng nhập Riot trực tiếp bằng `WKWebView` trên iPhone, lần sau mở app tự động đăng nhập lại bằng cookie `ssid` đã lưu.
- **Ẩn danh hoàn toàn (Stealth):** không bao giờ làm bạn hiện Online với bạn bè khi mở app xem.
- **Tự bảo vệ Vanguard (VAN 185):**
  - Tự đóng kết nối XMPP ngay khi bạn ẩn app / khóa màn hình (không chạy ngầm gây xung đột).
  - Nút tạm ngắt 1 chạm trên thanh trên cùng + tự ngắt XMPP trên iPhone nếu phát hiện tài khoản của bạn đang mở LoL trên PC.
- **Watchlist `★` + Rung nhẹ (Haptic):** ghim bạn bè quan trọng lên đầu, hiện thông báo trong app khi họ vừa online hoặc vừa vào trận.
- **Giao diện Hextech Obsidian chuẩn Desktop V2:**
  - Hình nền **Champion Splash Art full-bleed** theo từng vùng đất với lớp phủ tối mờ và nút đổi tướng nhanh 1 chạm trên thanh lệnh.
  - **12 vùng đất Runeterra** đồng bộ 1-1 với bản Desktop V2: Demacia, Freljord, Shurima, Noxus, Ionia, Piltover & Zaun, Shadow Isles, Đỉnh Targon, Bilgewater, Ixtal, Bandle City, Hư Không.
  - **Kính mờ iOS thực (`expo-blur`)** cho thanh lệnh trên cùng, **Unified Friend Radar Panel** (KPI Online / In-Game / Watchlist + thanh tỷ lệ trận đấu) và **Floating Bottom Dock** 3 tab (**Radar**, **Bạn bè**, **Hoạt động** trực tiếp).
  - **Thẻ bạn bè phong cách Esports Broadcast:** hiển thị ảnh Splash Art tướng mờ bên phải khi bạn bè đang trong trận, huy hiệu tướng chồng lên avatar và bộ đếm thời gian trận trực tiếp.

---

## Cách build & cài lên iPhone MIỄN PHÍ (\$0) từ Windows (Không cần Mac · Không cần Apple Dev)

### Cách 1 (Nhanh nhất · Khuyên dùng): Build bằng Codemagic (Miễn phí 500 phút/tháng trên Mac mini M2)
Repo đã có sẵn file [codemagic.yaml](../codemagic.yaml) ở thư mục gốc:
1. Push `codemagic.yaml` lên GitHub.
2. Vào https://codemagic.io → đăng nhập bằng tài khoản **GitHub** → **Add application** → chọn repo `hai0z/lol-tools` → chọn **React Native** / **codemagic.yaml**.
3. Chọn workflow **`LoL Tracker Mobile — Unsigned iOS IPA (arm64)`** → bấm **Start new build** (nhánh `main`).
4. Sau ~6–9 phút chạy xong, tải trực tiếp file **`LoLTracker-unsigned.ipa`** ngay mục **Artifacts** bên trái!

### Cách 2 (Dự phòng): Build bằng GitHub Actions
Repo cũng có sẵn workflow [build-ios-ipa.yml](../.github/workflows/build-ios-ipa.yml) chạy máy Mac ảo miễn phí của GitHub (`macos-15` với Xcode 26.3 mặc định, có thể chọn dự phòng `macos-15-intel` nếu cụm arm64 đang đông, hoặc `macos-26`) để xuất sẵn file **`LoLTracker-unsigned.ipa`**.

### Bước 1 — Push thư mục `mobile/` và workflow lên GitHub
*(Chỉ add đúng thư mục `mobile/` và file workflow để không đẩy nhầm file cấu hình/token cá nhân)*:
```powershell
cd g:\lol-tools
git add mobile .github/workflows/build-ios-ipa.yml
git commit -m "feat(mobile): add standalone iOS Expo app and unsigned IPA workflow"
git push
```

### Bước 2 — Chạy build `.ipa` trên GitHub Actions
1. Mở GitHub repo của bạn → tab **Actions**.
2. Chọn workflow **Build iOS Unsigned IPA (LoL Tracker Mobile)** ở cột trái.
3. Bấm **Run workflow** → chờ khoảng **6–10 phút**.
4. Khi chạy xong (dấu tích xanh), kéo xuống mục **Artifacts** → tải **`LoLTracker-unsigned-ipa.zip`** → giải nén lấy file **`LoLTracker-unsigned.ipa`**.

### Bước 3 — Cài `LoLTracker-unsigned.ipa` lên iPhone bằng Apple ID thường (\$0)
- **Cách dễ nhất (Sideloadly trên Windows):**
  1. Tải & mở **Sideloadly** trên Windows, cắm cáp USB vào iPhone.
  2. Kéo thả file `LoLTracker-unsigned.ipa` vào Sideloadly.
  3. Nhập **Apple ID thường** (không cần trả phí \$99) → bấm **Start**.
  4. Trên iPhone vào **Cài đặt → Cài đặt chung → Quản lý VPN & Thiết bị** → bấm **Tin cậy (Trust)** Apple ID của bạn.
  5. *(Mẹo)* Bật **Wi-Fi Refresh** trong Sideloadly để tự gia hạn mỗi 7 ngày qua Wi-Fi không cần cắm lại cáp.
- **Hoặc dùng SideStore / ESign / TrollStore:** thả thẳng file `LoLTracker-unsigned.ipa` vào ký là cài xong!

### Bước 4 — Đăng nhập Riot trong app
1. Mở **LoL Tracker** trên iPhone → bấm **Đăng nhập Riot ngay**.
2. Đăng nhập tài khoản Riot và **tích chọn "Stay signed in"** để các lần mở app sau tự kết nối tức thì.
