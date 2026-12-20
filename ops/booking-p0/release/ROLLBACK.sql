-- ROLLBACK Booking v2 trên DB. Chỉ chạy khi cần hoàn tác và đã dừng Worker v2 (đặt BOOKING_V2_ENABLED=0 hoặc quay Worker về 955000b0).
-- Migration P0 chỉ THÊM schema todaytourist_booking_p0; không sửa public.bookings. Booking đã tạo nằm ở public.bookings và KHÔNG bị xóa.
-- Bước 0: xuất bản sao trước khi hoàn tác (CSV của todaytourist_booking_p0.requests và conversions) để đối soát.
BEGIN;
DROP TRIGGER IF EXISTS booking_completed_before_commit ON todaytourist_booking_p0.requests;
DROP SCHEMA IF EXISTS todaytourist_booking_p0 CASCADE;
COMMIT;
