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

## 4. Công tắc bật/tắt v2 (mặc định TẮT cả ba)
| Lớp | Công tắc | Bật | Tắt / rollback về v1 |
|---|---|---|---|
| Worker | `BOOKING_V2_ENABLED` | `1` | `0` (form v2 nhận 503, không tạo booking trùng) |
| Website | biến build `PUBLIC_LEAD_PROTOCOL=v2` **và** `PUBLIC_BOOKING_V2_PRODUCTION=1` | build với cả hai | build không có hai biến, hoặc revert commit; chờ GitHub Pages build xong |
| Phục hồi | `BOOKING_RECOVERY_ENABLED=1` + `BOOKING_RECOVERY_SITES=todaytourist` + Cron | bật sau khi v2 chạy ổn | `BOOKING_RECOVERY_ENABLED=0` hoặc xóa Cron |

Thứ tự bật: DB migration → Worker (v2 tắt) → `BOOKING_V2_ENABLED=1` → build website v2 → thử 1 booking TEST → bật phục hồi.
Thứ tự rollback (ngược lại): website về v1 trước (khách gửi lại qua v1), rồi `BOOKING_V2_ENABLED=0`; nếu cần, Worker về `955000b0`. Tắt Worker v2 khi form v2 còn chạy sẽ khiến khách thấy lỗi kèm nút Gọi/Zalo (không mất booking đã nhận).
Mặc định build thường là v1; đã kiểm build mặc định cho HTML trang thuê xe giống bản C10 và sitemap giống `main`.
Chưa thử form v2 gửi tới Worker production (chưa có quyền, không dùng dữ liệu thật).

## 5. Phục hồi conversion `pending` (C11)
- Mã: `worker/recovery.js`; test `worker/recovery-tests.mjs` (11 ca đạt trên PostgreSQL local, bộ gửi GA4 giả lập).
- Cron gọi `handleScheduled(env)`: lấy tối đa 25 dòng pending quá 5 phút từ RPC `recover_booking_conversions`, gửi qua dispatcher cũ (claim có điều kiện → không gửi trùng khi Cron chạy song song hoặc khách gửi lại). `sending` kẹt >10 phút → `uncertain`, không gửi lại.
- Cấu hình GA4 sai môi trường/thiếu → không claim, giữ pending.
- Gắn vào Worker (khi được duyệt deploy): thêm `import { handleScheduled } from './recovery.js'` và trong `export default` thêm `async scheduled(event, env, ctx) { ctx.waitUntil(handleScheduled(env)); }`; thêm Cron Trigger `*/10 * * * *`.
- Không có Cron thì conversion pending chỉ được phát lại khi khách gửi lại. Mất conversion chỉ ảnh hưởng đo GA4, không mất booking.
