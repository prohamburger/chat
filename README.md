# Chat nhanh

Chat nhóm qua link mời: không cần tài khoản, tin nhắn mã hoá đầu-cuối.
Tạo phòng → gửi link mời → bạn bè bấm vào là chat được. Cài được như ứng dụng (PWA) và nhận thông báo đẩy.

**Bản đang chạy:** https://chat-nhanh.bacuong1107.workers.dev
(địa chỉ cũ https://prohamburger.github.io/chat/ tự chuyển sang đây, giữ nguyên link phòng)

**Lộ trình phát triển:** xem [ROADMAP.md](ROADMAP.md)

## Tính năng

- Phòng chat qua link mời; khoá phòng nằm trong phần `#` của link nên không bao giờ gửi lên máy chủ.
- Tin nhắn trái/phải, trả lời, thả reaction, tìm kiếm, đổi tên phòng, chế độ sáng/tối.
- **Sửa và thu hồi** tin của mình (trong 24 giờ; phím ↑ để sửa tin vừa gửi). Thu hồi xoá luôn bản mã hoá trên máy chủ.
- **Đã xem:** avatar người đọc hiện dưới tin nhắn cuối cùng họ đã xem.
- **Tải tin cũ khi cuộn lên:** mở phòng chỉ tải 150 sự kiện mới nhất, cuộn lên tải thêm từng trang 100.
- Emoji, 16 sticker tự vẽ (SVG), gửi ảnh (dán, kéo thả, chọn file; nén trong trình duyệt).
- **Gửi tệp** (tới 25MB) và **tin nhắn thoại** (tới 3 phút): mã hoá trong trình duyệt rồi mới tải lên.
- **PWA + thông báo đẩy:** cài lên màn hình chính; bật chuông để nhận thông báo khi đóng app. Nội dung thông báo được
  service worker giải mã ngay trên máy, máy chủ không đọc được.
- Badge tin chưa đọc trên tab, favicon, icon app và từng phòng. Tự nối lại khi mất mạng và lấy các tin đã lỡ.

## Công nghệ

- Giao diện: **Vue 3** (Composition API, `<script setup>`), **Pinia**, **TypeScript**, Vite.
- Máy chủ: **Cloudflare Workers + Durable Objects** (SQLite), viết bằng TypeScript.
- Mã hoá: WebCrypto (AES-GCM, SHA-256); Web Push tự cài bằng WebCrypto (VAPID ES256 + aes128gcm, RFC 8291/8292).
- Kiểm thử: Vitest (unit), Playwright (e2e nhiều trình duyệt thật với máy chủ chạy local).

## Cách hoạt động

```
trình duyệt ──WebSocket──▶ Cloudflare Worker ──▶ Durable Object "ChatRoom" (một cho mỗi phòng)
   │            └─HTTP──▶   (worker/index.ts)       ├ chuyển sự kiện cho người khác trong phòng
   │   (tệp, tin thoại)                              ├ lưu sự kiện, ảnh, tệp (đã mã hoá) vào SQLite của phòng
   │                                                 └ gửi Web Push cho thiết bị đã đăng ký mà đang không mở phòng
   └ mã hoá / giải mã AES-GCM bằng khoá phòng (src/lib/room-crypto.ts)
```

- Từ link mời `#r=<phòng>&k=<khoá>`, trình duyệt tính `topic = SHA-256(...)` (chọn phòng trên máy chủ) và khoá AES-GCM.
  Máy chủ chỉ biết `topic` và các chuỗi đã mã hoá.
- Sự kiện lưu lại: `msg`, `react`, `edit`, `del`, `rname`; chỉ chuyển cho người đang online: `hello`, `typing`.
  "Đã xem" là một giá trị theo người (`seen:<uid>`) máy chủ giữ bản mới nhất.
- Mỗi sự kiện lưu có số thứ tự; khi (nối lại) kết nối, client xin mọi sự kiện sau số cuối nó đã thấy.
- Thu hồi: tin gốc lưu kèm `own = SHA-256(bí mật)`; người gửi đưa ra bí mật để máy chủ xoá sự kiện và tệp đính kèm.
- Các phòng khác trong danh sách được nghe bằng kết nối "chỉ nghe" (`?listen=1`) để hiện badge.
- Giới hạn mỗi phòng: 10.000 sự kiện, 40MB ảnh, 200MB tệp; phòng không ai hoạt động 30 ngày thì tự xoá.

> **Tương thích:** `APP_ID`, cách tính `topic`/khoá và tên/định dạng sự kiện là *giao thức*: đổi chúng thì mọi người
> sang phòng mới, trống.

## Cấu trúc thư mục

```
index.html                Khung HTML (#app), manifest, thẻ PWA
public/                   manifest.webmanifest, icon
worker/
  index.ts                Worker: định tuyến /api (WebSocket phòng, tệp, khoá push)
  room.ts                 Durable Object ChatRoom: lưu trữ, đồng bộ, thu hồi, push
  push.ts                 Web Push bằng WebCrypto
src/
  main.ts, App.vue        Khởi động và bố cục chính
  components/             TopBar, NavRail, RoomList, ChatHeader, MessageList, MessageItem,
                          ChatComposer, EmojiPicker, InfoPanel, FileCard, VoicePlayer, …
  stores/                 Pinia: app (phòng, chưa đọc, hộp thoại, push) và chat (phòng đang mở)
  services/               server-bus (WebSocket), identity, storage, images, files, recorder, push, favicon
  lib/                    Hàm thuần dùng chung (cả service worker): mã hoá, tin nhắn, văn bản, sticker
  sw/sw.ts                Service worker: cache app, nhận push và giải mã nội dung thông báo
  styles/app.css          Giao diện (biến CSS cho sáng/tối)
redirect/                 Trang chuyển hướng ở địa chỉ GitHub Pages cũ
tests/unit, tests/e2e     Vitest và Playwright
```

## Phát triển

Cần Node.js ≥ 20.19 (xem `.nvmrc`).

```bash
npm install
npm run dev        # http://localhost:5173 (Vite) + máy chủ local (wrangler dev, cổng 8787)
npm run lint
npm run typecheck  # vue-tsc
npm test           # unit test
npm run test:e2e   # e2e, tự chạy máy chủ local; cần Chrome
npm run check      # lint + typecheck + test + build
```

Thông báo đẩy khi chạy local cần khoá VAPID riêng trong `.dev.vars` (file này không đưa lên git):

```
VAPID_PRIVATE_KEY=<khoá bí mật, base64url>
```

## Triển khai

Từ máy (đã `npx wrangler login`):

```bash
npm run deploy     # build (app + service worker) rồi wrangler deploy
```

Lần đầu cần đặt khoá bí mật cho push (khoá công khai nằm trong `wrangler.jsonc`):

```bash
npx wrangler secret put VAPID_PRIVATE_KEY
```

GitHub Actions (`.github/workflows/ci.yml`) chạy lint, typecheck, unit test, build và e2e cho mỗi push/PR. Trên `main` còn:

- **Deploy lên Cloudflare**, nếu repo có secret `CLOUDFLARE_API_TOKEN` (Cloudflare → My Profile → API Tokens →
  mẫu "Edit Cloudflare Workers") và `CLOUDFLARE_ACCOUNT_ID`. Không có thì bước này bỏ qua kèm cảnh báo.
- Đưa trang chuyển hướng `redirect/` lên GitHub Pages ở địa chỉ cũ.

## Lưu ý trên iPhone/iPad

Thông báo đẩy trên iOS (16.4+) chỉ hoạt động khi đã **cài app**: Safari → Chia sẻ → "Thêm vào MH chính", rồi mở
Chat nhanh từ màn hình chính và bật chuông.
