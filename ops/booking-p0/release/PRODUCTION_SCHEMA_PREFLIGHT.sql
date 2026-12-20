-- CHỈ ĐỌC (SELECT). Chạy trên Supabase PRODUCTION của TodayTourist (SQL Editor) TRƯỚC khi áp migration.
-- Không INSERT/UPDATE/DELETE/DDL. Không chứa khóa hay dữ liệu khách. Gửi kết quả 4 bảng cho Claude đối chiếu.
set transaction read only;

-- 1) Cột của public.bookings (Worker v1 và RPC v2 ghi vào đây). Cần khớp 22 cột Worker production ghi.
select ordinal_position, column_name, data_type, is_nullable, column_default
from information_schema.columns
where table_schema = 'public' and table_name = 'bookings'
order by ordinal_position;

-- 2) Ràng buộc, khóa, trigger trên public.bookings.
select conname, contype, pg_get_constraintdef(oid) as def
from pg_constraint where conrelid = 'public.bookings'::regclass order by conname;
select tgname, pg_get_triggerdef(oid) as def
from pg_trigger where tgrelid = 'public.bookings'::regclass and not tgisinternal order by tgname;

-- 3) Schema P0 chưa tồn tại (kết quả phải rỗng) và quy mô bảng.
select nspname from pg_namespace where nspname = 'todaytourist_booking_p0';
select count(*) as so_booking, min(created_at) as som_nhat, max(created_at) as moi_nhat from public.bookings;

-- 4) RLS và quyền của service_role trên public.bookings.
select relrowsecurity, relforcerowsecurity from pg_class where oid = 'public.bookings'::regclass;
select grantee, privilege_type from information_schema.role_table_grants
where table_schema = 'public' and table_name = 'bookings' and grantee in ('service_role','anon','authenticated') order by 1,2;
