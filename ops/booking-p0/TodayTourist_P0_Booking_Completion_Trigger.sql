-- Apply after TodayTourist_P0_Booking_RPC_v4.sql.
-- The deferred trigger runs at commit, after the booking RPC has returned.
-- Keep the trusted migration owner. Both booking tables are schema-qualified
-- in the trigger body, and temporary objects are searched last.
BEGIN;

ALTER FUNCTION todaytourist_booking_p0.check_booking_completed()
  SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp;

REVOKE ALL ON FUNCTION todaytourist_booking_p0.check_booking_completed()
  FROM PUBLIC, anon, authenticated, service_role;

COMMIT;
