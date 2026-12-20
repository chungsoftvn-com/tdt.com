# Booking P0 v2 – Runbook triển khai production (chuẩn bị, CHƯA chạy)

Trạng thái: gói chuẩn bị. Không merge, không deploy khi chưa đủ 5 điều kiện ở mục 1.

## 1. Điều kiện bắt buộc trước khi chạy
1. Chạy `PRODUCTION_SCHEMA_PREFLIGHT.sql` (chỉ đọc) trên Supabase production; cột `public.bookings` khớp bản giả định `staging_00` (22 cột Worker ghi).
2. Có bản sao lưu `public.bookings` (xuất CSV từ Table Editor hoặc `pg_dump`) và bản sao Worker `site-admin-worker` phiên bản `955000b0` (mã SHA-256 `a56ba776a3faa5c051284762a14d86c9939cf68632ef16f00b4d8629a8a6eb12`).
3. Quyền triển khai Worker production và quyền áp migration (người sở hữu tài khoản).
4. `GA4_API_SECRET` production do chủ tài khoản đặt; `GA4_MEASUREMENT_ID` production `G-RE7QFZYFN2` chỉ dùng khi đã duyệt, không dùng booking thử.
5. Chốt phương án bật v2 trên website (mục 4): `PR #32` hiện chỉ cho form v2 chạy trên host staging, không tự bật trên production.

## 2. Thứ tự (mỗi bước có điểm dừng)
1. Sao lưu (mục 1.2).
2. Migration, theo đúng thứ tự: `TodayTourist_P0_Booking_Backend.sql` → `TodayTourist_P0_Booking_RPC_v4.sql` → `TodayTourist_P0_Booking_Completion_Trigger.sql`. Chỉ tạo schema `todaytourist_booking_p0`, không sửa `public.bookings`. Booking v1 không bị ảnh hưởng.
3. Worker: gộp patch C03 và C08 vào mã production (`worker/C03_INTEGRATION.diff`, `worker/C08_serviceOf_one_line.diff`), đặt biến `BOOKING_V2_ENABLED=0` (mặc định tắt), deploy. Kiểm tra booking v1 vẫn 201.
4. Bật `BOOKING_V2_ENABLED=1` cùng `BOOKING_V2_RPC=create_booking_v2`, `BOOKING_V2_SCHEMA=todaytourist_booking_p0`; thử 1 booking có đánh dấu TEST, GA4 DebugView chỉ khi dùng stream thử.
5. Website: chỉ khi mục 4 đã chốt.

## 3. Rollback
- Worker: bật lại version `955000b0` ở 100% (Dashboard → Deployments), hoặc đặt `BOOKING_V2_ENABLED=0`. Cả hai về ngay Booking v1.
- DB: `ROLLBACK.sql` (chỉ xóa schema P0; không đụng `public.bookings`).
- Website: revert merge commit (chờ build GitHub Pages xong mới đẩy tiếp).
- Điều kiện rollback ngay: lỗi 5xx liên tục ở `/api/bookings`, booking không vào `public.bookings`, bản ghi trùng, PII xuất hiện trong GA4.

## 4. Điểm cần quyết định
`site/src/lib/booking-stage.js` chặn endpoint production (`site-admin-worker…`) cho giao thức v2. Muốn form production dùng v2 cần một thay đổi riêng, có duyệt; PR này không làm việc đó.

## 5. Phục hồi conversion `pending`
- DB có `recover_booking_conversions(site)` (pending quá 5 phút, sending quá 10 phút → uncertain). Worker chưa có Cron gọi hàm này; hiện chỉ gửi lại (replay 200) mới phát lại conversion pending. Mất conversion chỉ ảnh hưởng đo GA4, không mất booking.
