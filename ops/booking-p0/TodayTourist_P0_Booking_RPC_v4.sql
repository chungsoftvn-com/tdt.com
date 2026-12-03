-- Apply after TodayTourist_P0_Booking_Backend.sql (SHA-256 c6f78f08a6e2938665c5926bc11df72041e0408e6c847761f254fdeaba77f662).
BEGIN;

ALTER TABLE todaytourist_booking_p0.conversions
  ADD COLUMN ga_client_id text CHECK (ga_client_id ~ '^[0-9]{1,20}\.[0-9]{1,20}$'),
  ADD COLUMN service text CHECK (service ~ '^[a-z0-9][a-z0-9_-]{0,59}$'),
  ADD COLUMN updated_at timestamptz;
-- Rows created before the client ID column cannot be recovered by the dispatcher.
UPDATE todaytourist_booking_p0.conversions
   SET updated_at = created_at,
       status = CASE WHEN status = 'pending' THEN 'skipped' ELSE status END;
ALTER TABLE todaytourist_booking_p0.conversions
  ALTER COLUMN updated_at SET DEFAULT pg_catalog.clock_timestamp(),
  ALTER COLUMN updated_at SET NOT NULL,
  ADD CONSTRAINT pending_conversion_requires_client_id
    CHECK (status <> 'pending' OR ga_client_id IS NOT NULL);

CREATE INDEX conversions_recovery_idx
  ON todaytourist_booking_p0.conversions (site_id, status, updated_at)
  WHERE status IN ('pending', 'sending');

CREATE FUNCTION todaytourist_booking_p0.track_conversion_transition()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF NOT ((OLD.status = 'pending' AND NEW.status IN ('sending', 'skipped'))
          OR (OLD.status = 'sending' AND NEW.status IN ('sent', 'uncertain'))) THEN
      RAISE EXCEPTION 'Invalid conversion transition' USING ERRCODE = '22023';
    END IF;
    NEW.updated_at := pg_catalog.clock_timestamp();
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER track_conversion_transition
BEFORE UPDATE OF status ON todaytourist_booking_p0.conversions
FOR EACH ROW EXECUTE FUNCTION todaytourist_booking_p0.track_conversion_transition();

CREATE FUNCTION todaytourist_booking_p0.create_booking_v2(
    p_site_id text,
    p_request_id uuid,
    p_fingerprint text,
    p_booking jsonb,
    p_conversion_status text,
    p_ga_client_id text DEFAULT NULL,
    p_service text DEFAULT NULL
)
RETURNS TABLE(outcome text, booking_id text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  claimed uuid;
  existing_fingerprint bytea;
  existing_ref text;
  fingerprint_bytes bytea;
  fields jsonb;
  booking public.bookings%ROWTYPE;
  client_id text;
  service_name text;
BEGIN
  IF p_site_id IS NULL OR p_site_id !~ '^[a-z0-9][a-z0-9_-]{0,62}$'
      OR p_request_id IS NULL
      OR p_fingerprint IS NULL OR p_fingerprint !~ '^[0-9a-f]{64}$'
      OR jsonb_typeof(p_booking) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'Invalid booking RPC input' USING ERRCODE = '22023';
  END IF;
  fingerprint_bytes := decode(p_fingerprint, 'hex');
  INSERT INTO todaytourist_booking_p0.requests (site_id, request_id, payload_fingerprint)
    VALUES (p_site_id, p_request_id, fingerprint_bytes)
    ON CONFLICT (site_id, request_id) DO NOTHING RETURNING request_id INTO claimed;

  IF claimed IS NULL THEN
    SELECT r.payload_fingerprint, r.booking_ref INTO existing_fingerprint, existing_ref
      FROM todaytourist_booking_p0.requests AS r
      WHERE r.site_id = p_site_id AND r.request_id = p_request_id;
    IF NOT FOUND OR nullif(btrim(existing_ref), '') IS NULL THEN
      RAISE EXCEPTION 'Committed booking reference unavailable' USING ERRCODE = '55000';
    END IF;
    IF existing_fingerprint IS DISTINCT FROM fingerprint_bytes THEN
      RETURN QUERY SELECT 'conflict'::text, NULL::text;
      RETURN;
    END IF;
    RETURN QUERY SELECT 'replayed'::text, existing_ref;
    RETURN;
  END IF;

  SELECT coalesce(jsonb_object_agg(k, nullif(regexp_replace(v, '^[[:space:]]+|[[:space:]]+$', '', 'g'), '')), '{}'::jsonb)
    INTO fields FROM jsonb_each_text(p_booking) AS t(k, v)
    WHERE k IN ('name', 'phone', 'email', 'dia_chi', 'tour_slug', 'tour_name', 'loai_tour',
                'loai_diem_den', 'khu_vuc', 'noi_khoi_hanh', 'noi_den', 'noi_den_khac', 'departure',
                'ngay_khoi_hanh', 'ngay_ve', 'departure_date', 'nguoi_lon', 'tre_em', 'em_be',
                'guests', 'yeu_cau_khac', 'note');
  booking := jsonb_populate_record(NULL::public.bookings, fields);
  IF nullif(fields->>'name', '') IS NULL OR (fields->>'phone') IS NULL
      OR char_length(regexp_replace(fields->>'phone', '[^0-9]', '', 'g')) NOT BETWEEN 9 AND 12 THEN
    RAISE EXCEPTION 'Invalid booking contact' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.bookings (
    site_id, name, phone, email, dia_chi, tour_slug, tour_name, loai_tour, loai_diem_den, khu_vuc,
    noi_khoi_hanh, noi_den, noi_den_khac, departure, ngay_khoi_hanh, ngay_ve,
    departure_date, nguoi_lon, tre_em, em_be, guests, yeu_cau_khac, note, status, created_at
  ) VALUES (
    p_site_id, booking.name, booking.phone, booking.email, booking.dia_chi, booking.tour_slug,
    booking.tour_name, booking.loai_tour, booking.loai_diem_den, booking.khu_vuc, booking.noi_khoi_hanh,
    booking.noi_den, booking.noi_den_khac, booking.departure, booking.ngay_khoi_hanh, booking.ngay_ve,
    booking.departure_date, booking.nguoi_lon, booking.tre_em, booking.em_be, booking.guests,
    booking.yeu_cau_khac, booking.note, 'new', pg_catalog.clock_timestamp()
  ) RETURNING id::text INTO existing_ref;
  IF nullif(btrim(existing_ref), '') IS NULL THEN
    RAISE EXCEPTION 'Booking insert did not return a reference' USING ERRCODE = '55000';
  END IF;

  UPDATE todaytourist_booking_p0.requests SET booking_ref = existing_ref
    WHERE site_id = p_site_id AND request_id = p_request_id;

  client_id := CASE WHEN p_conversion_status = 'pending'
                       AND p_ga_client_id ~ '^[0-9]{1,20}\.[0-9]{1,20}$' THEN p_ga_client_id END;
  -- The unchanged v4a-final forwards tour_slug in p_booking but omits p_service.
  service_name := substring(fields->>'tour_slug' FROM '^dich-vu-([a-z0-9][a-z0-9_-]{0,59})$');
  IF service_name IS NULL AND p_service ~ '^[a-z0-9][a-z0-9_-]{0,59}$' THEN
    service_name := p_service;
  END IF;
  INSERT INTO todaytourist_booking_p0.conversions
    (site_id, request_id, event_name, status, ga_client_id, service)
    VALUES (p_site_id, p_request_id, 'generate_lead',
            CASE WHEN client_id IS NOT NULL THEN 'pending' ELSE 'skipped' END,
            client_id, service_name);

  RETURN QUERY SELECT 'created'::text, existing_ref;
END;
$$;

CREATE FUNCTION todaytourist_booking_p0.recover_booking_conversions(p_site_id text)
RETURNS TABLE(request_id uuid, ga_client_id text, service text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF p_site_id IS NULL OR p_site_id !~ '^[a-z0-9][a-z0-9_-]{0,62}$' THEN
    RAISE EXCEPTION 'Invalid booking site' USING ERRCODE = '22023';
  END IF;
  UPDATE todaytourist_booking_p0.conversions AS c
     SET status = 'uncertain'
   WHERE c.site_id = p_site_id AND c.status = 'sending'
     AND c.updated_at < pg_catalog.clock_timestamp() - interval '10 minutes';
  RETURN QUERY
    SELECT c.request_id, c.ga_client_id, c.service
    FROM todaytourist_booking_p0.conversions AS c
    WHERE c.site_id = p_site_id AND c.status = 'pending' AND c.ga_client_id IS NOT NULL
      AND c.updated_at < pg_catalog.clock_timestamp() - interval '5 minutes'
    ORDER BY c.updated_at, c.request_id
    LIMIT 25;
END;
$$;

REVOKE ALL ON SCHEMA todaytourist_booking_p0 FROM PUBLIC, anon, authenticated;
REVOKE ALL ON ALL TABLES IN SCHEMA todaytourist_booking_p0 FROM PUBLIC, anon, authenticated;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA todaytourist_booking_p0 FROM PUBLIC, anon, authenticated;

GRANT USAGE ON SCHEMA todaytourist_booking_p0 TO service_role;
GRANT EXECUTE ON FUNCTION todaytourist_booking_p0.create_booking_v2(text, uuid, text, jsonb, text, text, text)
  TO service_role;
GRANT EXECUTE ON FUNCTION todaytourist_booking_p0.recover_booking_conversions(text) TO service_role;
GRANT SELECT, UPDATE (status) ON todaytourist_booking_p0.conversions TO service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;
