# Chat nhanh

Chat nhóm qua link mời: không cần tài khoản, tin nhắn mã hoá đầu-cuối.
Tạo phòng → gửi link mời → bạn bè bấm vào là chat được.

**Bản đang chạy:** https://chat-nhanh.bacuong1107.workers.dev
(địa chỉ cũ https://prohamburger.github.io/chat/ tự chuyển sang đây, giữ nguyên link phòng)

## Tính năng

- Phòng chat qua link mời; khoá phòng nằm trong phần `#` của link nên không bao giờ gửi lên máy chủ.
- Tin nhắn trái/phải, trả lời tin nhắn, thả reaction, tìm kiếm trong phòng, đổi tên phòng.
- Emoji, 16 sticker tự vẽ (SVG), gửi ảnh (dán Ctrl+V, kéo thả hoặc chọn file; ảnh được nén trong trình duyệt).
- Lịch sử và ảnh lưu trên máy chủ (dạng mã hoá): vào phòng lúc không ai online vẫn đọc được.
- Badge tin chưa đọc trên tiêu đề tab, favicon và từng phòng.
- Tự nối lại khi mất mạng và lấy các tin đã lỡ.

## Cách hoạt động

```
trình duyệt ──WebSocket──▶ Cloudflare Worker ──▶ Durable Object "ChatRoom" (một cho mỗi phòng)
   │                        (worker/index.js)       ├ chuyển sự kiện cho người khác trong phòng
   │                                                └ lưu sự kiện + ảnh vào SQLite của phòng
   └ mã hoá / giải mã AES-GCM bằng khoá phòng (src/net/room-crypto.js)
```

- Từ link mời `#r=<phòng>&k=<khoá>`, trình duyệt tính `topic = SHA-256(...)` (chọn phòng trên máy chủ) và khoá AES-GCM.
  Máy chủ chỉ biết `topic` và các chuỗi đã mã hoá.
- Sự kiện `msg`, `react`, `rname` được lưu (tối đa 2000 sự kiện, 40MB ảnh mỗi phòng); `hello`, `typing` chỉ chuyển
  cho người đang online. Mỗi sự kiện lưu có số thứ tự; khi (nối lại) kết nối, client xin mọi sự kiện sau số cuối nó đã thấy.
- Các phòng khác trong danh sách được nghe bằng kết nối "chỉ nghe" (`?listen=1`, không hiện là online) để hiện badge.
- Phòng không ai hoạt động 30 ngày thì máy chủ tự xoá. Có giới hạn tần suất gửi cho mỗi kết nối.

> **Tương thích:** `APP_ID`, cách tính `topic`/khoá và tên/định dạng sự kiện là *giao thức*: đổi chúng thì mọi người
> sang phòng mới, trống.

## Cấu trúc thư mục

```
index.html              Khung HTML + script báo lỗi khi app không khởi động được
worker/index.js         Máy chủ: Cloudflare Worker + Durable Object ChatRoom
wrangler.jsonc          Cấu hình Cloudflare (tên worker, Durable Object, thư mục dist/)
redirect/               Trang chuyển hướng đặt ở địa chỉ GitHub Pages cũ
src/
  main.js               Điểm khởi động: nạp CSS, gắn sự kiện, vào phòng
  app.js                Thao tác phòng: tạo, đổi tên, xoá, đổi tên hiển thị
  config.js             Hằng số
  state.js              Trạng thái dùng chung (phòng đang mở, tin nhắn, người online)
  core/                 Danh tính, lưu trữ trình duyệt, link mời, kiểm tra tin nhắn
  net/
    server-bus.js       WebSocket tới phòng: nối lại, đồng bộ theo số thứ tự, ảnh
    room-crypto.js      Tính topic/khoá từ link mời, mã hoá AES-GCM
    session.js          Phòng đang mở: người online, tin nhắn, reaction, đổi tên
    background.js       Nghe các phòng khác để hiện badge chưa đọc
  features/             Sticker, emoji, ảnh, reaction, trả lời
  ui/                   Vẽ giao diện
  styles/               CSS chia theo vùng giao diện
tests/
  unit/                 Vitest: hàm thuần, mã hoá
  e2e/                  Playwright: nhiều trình duyệt thật với máy chủ chạy local
```

## Phát triển

Cần Node.js ≥ 20.19 (xem `.nvmrc`).

```bash
npm install
npm run dev        # http://localhost:5173 (Vite) + máy chủ local (wrangler dev, cổng 8787)
npm run lint
npm test           # unit test
npm run test:e2e   # e2e, tự chạy máy chủ local; cần Chrome (hoặc PW_CHANNEL= sau khi npx playwright install chromium)
npm run check      # lint + test + build
```

`wrangler dev` giả lập Cloudflare (Durable Object, SQLite) ngay trên máy, không cần tài khoản.

## Triển khai

Từ máy (đã `npx wrangler login`):

```bash
npm run deploy     # vite build + wrangler deploy
```

GitHub Actions (`.github/workflows/ci.yml`) chạy lint, unit test, build và e2e cho mỗi push/PR. Trên `main` còn:

- **Deploy lên Cloudflare**, nếu repo có secret `CLOUDFLARE_API_TOKEN` (Cloudflare → My Profile → API Tokens →
  mẫu "Edit Cloudflare Workers") và `CLOUDFLARE_ACCOUNT_ID`. Không có thì bước này bỏ qua kèm cảnh báo.
- Đưa trang chuyển hướng `redirect/` lên GitHub Pages ở địa chỉ cũ.
