# Lộ trình Chat nhanh

Cập nhật: 19/12/2026. Mỗi giai đoạn dùng được ngay khi xong, không phải chờ làm hết.

Ký hiệu: ✅ xong · ⬜ chưa làm · ❓ chờ quyết định

## Giai đoạn 1: Hoàn thiện chat cơ bản ✅

Mục tiêu: bạn bè dùng hằng ngày thấy "đủ xài", không thua Messenger hay Zalo ở các thao tác cơ bản.

- ✅ Viết lại bằng **Vue 3 + TypeScript + Pinia**, cả Worker cũng dùng TypeScript
- ✅ Giao diện mới kiểu Messenger web: 4 cột, sáng/tối, tràn toàn màn hình, gọn trên điện thoại
- ✅ **Sửa và thu hồi tin nhắn** (trong 24 giờ). Thu hồi xoá luôn bản lưu và tệp trên máy chủ
- ✅ **Đã xem**: avatar người đọc dưới tin cuối họ đã xem
- ✅ **Tải tin cũ** khi cuộn lên
- ✅ **Gửi tệp** (25MB) và **tin nhắn thoại** (3 phút). Đang lưu trong Durable Object thay vì R2, xem mục "Nâng giới hạn lưu trữ" bên dưới
- ✅ **PWA**: cài ra màn hình chính, có icon, chạy như app
- ✅ **Thông báo đẩy** (Web Push). Nội dung được giải mã ngay trên máy, máy chủ không đọc được

## Giai đoạn 2: Tài khoản và đa thiết bị ⬜

Hiện danh tính gắn với từng trình duyệt và mất khi đổi máy. Đây là giới hạn lớn nhất của app.

- ⬜ **Tài khoản**: đăng nhập Google hoặc mã gửi qua email, lưu ở **D1**
- ⬜ **Đồng bộ nhiều thiết bị**: điện thoại và máy tính cùng tài khoản, cùng danh sách phòng
- ⬜ **Hồ sơ**: ảnh đại diện (R2), tên, trạng thái
- ⬜ **Chat riêng 1–1**: bấm vào một người để mở phòng riêng
- ⬜ **Danh bạ / bạn bè**, thay cho việc phải gửi link mời
- ⬜ **Quản trị phòng**: chủ phòng, đuổi người, phòng có mật khẩu, đổi link mời cũ

Phần khó nhất: **giữ mã hoá đầu-cuối khi có tài khoản**. Khoá phòng phải được chuyển an toàn sang thiết bị mới. Cần thiết kế kỹ trước khi làm.

## Giai đoạn 3: Tính năng nâng cao (tuỳ chọn) ⬜

- ⬜ **Gọi thoại / video**: WebRTC, Durable Object làm signaling, TURN qua Cloudflare Calls
- ⬜ **Tìm kiếm toàn bộ lịch sử**: tìm trên máy sau khi giải mã, vì máy chủ không đọc được nội dung
- ⬜ **Bình chọn, ghim tin, nhắc lịch**: thêm loại sự kiện mới
- ⬜ **Trợ lý AI trong phòng** (tóm tắt, dịch) bằng Workers AI. Cần người trong phòng đồng ý, vì AI phải đọc nội dung
- ⬜ **Trang quản trị**: thống kê phòng, người dùng, dung lượng

## Làm song song: nền tảng kỹ thuật

- ✅ CI: lint, kiểm tra kiểu, unit test, e2e, build
- ⬜ **Deploy tự động**: thêm secret `CLOUDFLARE_API_TOKEN` và `CLOUDFLARE_ACCOUNT_ID` vào GitHub. Hiện CI bỏ qua bước deploy, phải deploy tay bằng `npm run deploy`
- ⬜ **Nâng giới hạn lưu trữ**: chuyển ảnh/tệp sang **R2** (miễn phí 10GB) để giữ lâu hơn và nhiều hơn mức hiện tại (40MB ảnh, 200MB tệp mỗi phòng)
- ⬜ **Tên miền riêng** (ví dụ `chatnhanh.vn`), khoảng 250–400 nghìn đồng/năm
- ⬜ **Theo dõi lỗi và lượng dùng**: cảnh báo khi gần chạm giới hạn gói miễn phí
- ⬜ **Chống spam, lạm dụng**: giới hạn theo tài khoản, chặn link độc hại

## Chờ quyết định ❓

- ❓ **Chuyển repo sang private**: trang chuyển hướng ở địa chỉ GitHub Pages cũ sẽ ngừng chạy
- ❓ **Lưu dữ liệu ở D1** (cơ sở dữ liệu dạng bảng): nên làm cùng phần tài khoản ở giai đoạn 2
- ❓ **Thời gian giữ phòng**: hiện tự xoá phòng sau 30 ngày không ai dùng, giữ khoảng 2000 sự kiện gần nhất mỗi phòng

## Chi phí dự kiến

- Giai đoạn 1–2 với vài chục đến vài trăm người dùng: **miễn phí** (Workers, Durable Objects, D1, R2 đều có gói free).
- Khi vượt giới hạn: gói Workers Paid **5 USD/tháng**, đủ cho hàng nghìn người.
