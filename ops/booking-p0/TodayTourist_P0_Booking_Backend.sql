-- Bản thảo cho staging. Chỉ chạy sau khi đối chiếu schema và quyền của Worker.
-- Bảng bookings hiện có và API GET /bookings tiếp tục dùng cấu trúc hiện tại.

BEGIN;

CREATE SCHEMA todaytourist_booking_p0;
REVOKE ALL ON SCHEMA todaytourist_booking_p0 FROM PUBLIC;

CREATE TABLE todaytourist_booking_p0.requests (
    site_id text NOT NULL CHECK (site_id <> ''),
    request_id uuid NOT NULL,
    payload_fingerprint bytea NOT NULL CHECK (octet_length(payload_fingerprint) = 32),
    booking_ref text CHECK (booking_ref <> ''),
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (site_id, request_id),
    UNIQUE (site_id, booking_ref)
);

CREATE TABLE todaytourist_booking_p0.conversions (
    site_id text NOT NULL,
    request_id uuid NOT NULL,
    event_name text NOT NULL CHECK (event_name = 'generate_lead'),
    status text NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'sending', 'sent', 'uncertain', 'skipped')),
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (site_id, request_id, event_name),
    FOREIGN KEY (site_id, request_id)
        REFERENCES todaytourist_booking_p0.requests (site_id, request_id)
);

CREATE FUNCTION todaytourist_booking_p0.check_booking_completed()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM todaytourist_booking_p0.requests AS r
        WHERE r.site_id = NEW.site_id AND r.request_id = NEW.request_id
          AND (r.booking_ref IS NULL OR NOT EXISTS (
              SELECT 1 FROM todaytourist_booking_p0.conversions AS c
              WHERE c.site_id = r.site_id AND c.request_id = r.request_id
                AND c.event_name = 'generate_lead'
          ))
    ) THEN
        RAISE EXCEPTION 'Booking request needs a booking link and conversion record before commit'
            USING ERRCODE = '23514';
    END IF;
    RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER booking_completed_before_commit
AFTER INSERT OR UPDATE ON todaytourist_booking_p0.requests
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION todaytourist_booking_p0.check_booking_completed();

REVOKE ALL ON ALL TABLES IN SCHEMA todaytourist_booking_p0 FROM PUBLIC;
REVOKE ALL ON FUNCTION todaytourist_booking_p0.check_booking_completed() FROM PUBLIC;

COMMIT;

-- Ghép Worker vào API hiện có sau khi xác minh kiểu khóa và quyền của bookings.
-- 1. Chỉ dùng cho POST v2. Lấy site_id từ phạm vi Worker xác thực, không lấy
--    từ JSON khách gửi. Kiểm request_id UUID. Tính SHA-256 của dữ liệu nghiệp vụ
--    đã chuẩn hóa, gồm tuyến, xe, ngày, điểm đón, số người và thông tin liên hệ.
--    Bỏ các trường tự sinh, thời gian ghi, mã yêu cầu và attribution khi băm.
-- 2. Trong một giao dịch READ COMMITTED hoặc một RPC thực hiện cùng giao dịch:
--    INSERT INTO todaytourist_booking_p0.requests
--        (site_id, request_id, payload_fingerprint) VALUES ($1, $2, $3)
--    ON CONFLICT (site_id, request_id) DO NOTHING RETURNING request_id;
-- 3. Nếu không có hàng mới, dùng một câu SELECT riêng ngay sau INSERT để đọc
--    bản ghi vừa commit. So fingerprint. Khớp trả booking_ref cũ. Khác trả 409.
--    Giữ payload gốc, không UPDATE bookings và không tạo lại sự kiện.
-- 4. Nếu thắng INSERT, gọi logic lưu bookings sẵn có trong cùng giao dịch,
--    ghi booking_ref bằng khóa thật và INSERT một hàng conversions. Nếu không
--    đủ điều kiện đo, ghi status skipped. Nếu lỗi ở bất kỳ bước nào, rollback.
--    Không tách ba thao tác commit thành các lệnh HTTP Supabase độc lập.
-- 5. Chỉ gửi ACK v2 sau commit: ok:true, committed:true, request_id và booking_id.
--    Mới trả 201. Replay trả 200 và cùng booking_id. 409 không ghi đè.
-- 6. Chỉ Worker phát generate_lead khi bật v2. Claim pending -> sending bằng
--    cập nhật có điều kiện. Nếu chưa rõ GA4 đã nhận, đánh dấu uncertain để đối
--    chiếu, không retry mù. Không đưa PII vào GA4, không giả định GA4 tự gộp.
-- 7. Booking cũ và form đặt tour cũ không cần backfill. Khi phát hành phải giữ
--    xử lý được các request_id v2 còn chờ. Khi rollback không xóa sổ request,
--    hàng chờ hoặc booking. Không tạo thêm kênh thông báo.
