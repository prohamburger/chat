# Chat nhanh

Chat nhóm chạy hoàn toàn trên trình duyệt: không cần tài khoản, không có máy chủ riêng.
Tạo phòng → gửi link mời → bạn bè bấm vào là chat được.

**Bản đang chạy:** https://prohamburger.github.io/chat/

## Tính năng

- Phòng chat qua link mời (khoá phòng nằm trong link, không gửi lên máy chủ nào).
- Tin nhắn trái/phải, trả lời tin nhắn, thả reaction, tìm kiếm trong phòng.
- Emoji, 16 sticker tự vẽ (SVG), gửi ảnh (dán Ctrl+V, kéo thả hoặc chọn file; ảnh được nén trong trình duyệt).
- Badge tin chưa đọc trên tiêu đề tab, favicon và từng phòng.
- Chạy được cả khi mạng chặn kết nối trực tiếp (4G, mạng công ty): tự chuyển sang relay.

## Cách hoạt động

Mỗi thành viên dùng song song hai đường:

1. **Kết nối trực tiếp WebRTC** ([Trystero](https://github.com/dmotz/trystero), tìm nhau qua relay Nostr): nhanh nhưng hay bị chặn.
2. **Relay dự phòng** (`src/net/relay-bus.js`): gửi cùng sự kiện lên vài relay Nostr công cộng qua WebSocket,
   mã hoá đầu-cuối bằng AES-GCM với khoá phòng. Relay không đọc được nội dung và không lưu lâu.

Người nhận loại tin trùng; ai chỉ đi được một đường thì được những người khác bắc cầu. Người vào sau xin lịch sử
(`histreq`) và nhận theo từng gói nhỏ. Tin nhắn chỉ lưu trong `sessionStorage` của tab, danh sách phòng trong `localStorage`.

> **Tương thích:** `APP_ID`, cách chọn relay và tên/định dạng các sự kiện (`hello`, `msg`, `hist`, …) là *giao thức*.
> Đổi chúng thì người dùng bản cũ và bản mới sẽ không thấy nhau.

## Cấu trúc thư mục

```
index.html              Khung HTML + script báo lỗi khi app không khởi động được
src/
  main.js               Điểm khởi động: nạp CSS, gắn sự kiện, vào phòng
  app.js                Thao tác phòng: tạo, đổi tên, xoá, đổi tên hiển thị
  config.js             Hằng số (giới hạn, relay, ảnh)
  state.js              Trạng thái dùng chung (phòng đang mở, tin nhắn, người online)
  core/                 Logic không phụ thuộc giao diện
    identity.js         Danh tính mỗi tab (uid, tên)
    storage.js          Đọc/ghi localStorage & sessionStorage
    rooms.js            Link mời, tên phòng mặc định
    message.js          Kiểm tra & chuẩn hoá tin nhắn nhận từ mạng
  net/
    session.js          Kết nối phòng đang mở: WebRTC + relay, bắc cầu, lịch sử, ảnh
    relay-bus.js        Kênh relay Nostr mã hoá
    background.js       Nghe các phòng khác để hiện badge chưa đọc
  features/             Sticker, emoji, ảnh, reaction, trả lời
  ui/                   Vẽ giao diện: danh sách tin, ô soạn, header, phòng, hộp thoại…
  styles/               CSS chia theo vùng giao diện
tests/
  unit/                 Vitest: hàm thuần (chuẩn hoá tin, chia gói, link…)
  e2e/                  Playwright: nhiều trình duyệt thật, có người bị chặn kết nối trực tiếp
```

## Phát triển

Cần Node.js ≥ 20.19 (xem `.nvmrc`).

```bash
npm install
npm run dev        # chạy thử tại http://localhost:5173
npm run lint       # ESLint
npm test           # unit test
npm run build      # build ra dist/
npm run check      # lint + test + build
```

Test end-to-end dùng Chrome cài sẵn trên máy và relay thật trên internet:

```bash
npm run build && npm run test:e2e
# không có Chrome: npx playwright install chromium && PW_CHANNEL= npm run test:e2e
```

## Triển khai

Mỗi lần push lên `main`, GitHub Actions (`.github/workflows/ci.yml`) chạy lint, test, build rồi đưa `dist/` lên
GitHub Pages. Pull request chỉ chạy kiểm tra, không deploy.
