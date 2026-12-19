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

## Giai đoạn 2: Tài khoản và đa thiết bị ✅

- ✅ **Tài khoản**: đăng nhập Google, lưu ở **D1**. Vẫn dùng được không cần tài khoản như trước
- ✅ **Đồng bộ nhiều thiết bị**: danh sách phòng nằm trong tài khoản. Thiết bị mới được thiết bị cũ duyệt (đối chiếu mã 6 số), hoặc mở bằng **mã khôi phục**
- ✅ **Hồ sơ**: tên, ảnh đại diện (lưu trong D1, ảnh nhỏ 192px), danh sách thiết bị đang đăng nhập, đăng xuất từ xa
- ✅ **Chat riêng 1–1**: bấm vào một người bạn để mở phòng riêng
- ✅ **Bạn bè**: kết bạn bằng email, thêm bạn vào phòng không cần gửi link
- ✅ **Quản trị phòng**: chủ phòng (người tạo, hoặc nhận quyền nếu phòng chưa có chủ), mời người ra khỏi phòng, đổi link mời
- ⏭ **Phòng có mật khẩu**: bỏ. Link mời đã chứa khoá bí mật nên đã đóng vai trò mật khẩu, và "đổi link mời" thay cho việc đổi mật khẩu

Giữ **mã hoá đầu-cuối khi có tài khoản**: máy chủ không có khoá nào để đọc tin nhắn hay danh sách phòng.
- Mỗi tài khoản có một **khoá tài khoản** chỉ nằm trên thiết bị. Danh sách phòng được khoá bằng nó trước khi gửi lên D1.
- Mỗi người có một cặp khoá ECDH. Lời mời vào phòng được khoá cho đúng người nhận.
- Mời người ra = chuyển phòng sang khoá mới (link mới). Người ở lại nhận khoá mới qua lời mời đã khoá; người bị mời ra và người chỉ có link cũ ở lại phòng cũ. Lịch sử cũ ở lại phòng cũ.

## Giai đoạn 3: Tính năng nâng cao (tuỳ chọn) ⬜

- ⬜ **Gọi thoại / video**: WebRTC, Durable Object làm signaling, TURN qua Cloudflare Calls
- ⬜ **Tìm kiếm toàn bộ lịch sử**: tìm trên máy sau khi giải mã, vì máy chủ không đọc được nội dung
- ⬜ **Bình chọn, ghim tin, nhắc lịch**: thêm loại sự kiện mới
- ⬜ **Trợ lý AI trong phòng** (tóm tắt, dịch) bằng Workers AI. Cần người trong phòng đồng ý, vì AI phải đọc nội dung
- ⬜ **Trang quản trị**: thống kê phòng, người dùng, dung lượng

## Làm song song: nền tảng kỹ thuật

- ✅ CI: lint, kiểm tra kiểu, unit test, e2e, build
- ✅ **Deploy tự động**: mỗi lần push lên `main`, nếu kiểm tra đạt thì GitHub Actions tự deploy lên Cloudflare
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
