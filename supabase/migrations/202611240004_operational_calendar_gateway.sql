BEGIN;

-- Unapplied runtime prerequisite. The trusted server supplies verified identity;
-- browser roles have no access. Internal writers/tables remain ungranted.
CREATE FUNCTION public.operational_calendar_gateway(
  p_tenant uuid, p_actor uuid, p_auth_source text, p_action text,
  p_series uuid DEFAULT NULL, p_revision bigint DEFAULT NULL,
  p_reason text DEFAULT NULL, p_scope text DEFAULT NULL,
  p_patch jsonb DEFAULT NULL, p_preview_fingerprint text DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE result jsonb;
BEGIN
  IF p_auth_source IS NULL OR p_auth_source NOT IN ('supabase','legacy') OR NOT EXISTS (
    SELECT 1 FROM public.tenant_memberships m JOIN public.roles r ON r.id = m.role_id AND r.tenant_id = m.tenant_id
    WHERE m.id = p_actor AND m.tenant_id = p_tenant AND r.key = 'owner'
      AND ((p_auth_source = 'supabase' AND m.status = 'active') OR
        (p_auth_source = 'legacy' AND m.legacy_access_enabled IS TRUE AND m.status IN ('unclaimed','invited','active')))
  ) THEN RAISE EXCEPTION 'Calendar owner authorization required'; END IF;
  IF p_action = 'list' THEN
    IF (SELECT count(*) FROM public.operational_calendar_series WHERE tenant_id = p_tenant) > 500 THEN
      RAISE EXCEPTION 'Calendar scope exceeds review limit'; END IF;
    SELECT coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'source_subscription_id', s.source_subscription_id,
      'source_client_id', s.source_client_id, 'timezone', s.timezone, 'starts_on', s.starts_on,
      'through_date', s.through_date) ORDER BY s.source_subscription_id), '[]'::jsonb)
      INTO result FROM public.operational_calendar_series s WHERE s.tenant_id = p_tenant;
    RETURN result;
  ELSIF p_action = 'read' THEN
    RETURN public.read_operational_calendar_series(p_tenant, p_actor, p_auth_source, p_series);
  ELSIF p_action = 'review_lifecycle' THEN
    RETURN public.read_operational_calendar_series(p_tenant, p_actor, p_auth_source, p_series, true);
  ELSIF p_action = 'preview' THEN
    RETURN public.preview_operational_calendar_correction(p_tenant, p_actor, p_auth_source, p_series,
      p_revision, p_reason, p_scope, p_patch);
  ELSIF p_action = 'apply' THEN
    RETURN public.apply_operational_calendar_correction(p_tenant, p_actor, p_auth_source, p_series,
      p_revision, p_reason, p_scope, p_patch, p_preview_fingerprint);
  END IF;
  RAISE EXCEPTION 'Explicit calendar action required';
END;
$$;
REVOKE ALL ON FUNCTION public.operational_calendar_gateway(uuid,uuid,text,text,uuid,bigint,text,text,jsonb,text)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.operational_calendar_gateway(uuid,uuid,text,text,uuid,bigint,text,text,jsonb,text) TO service_role;

-- Fail closed on nonexistent/ambiguous local times, including DST folds/gaps.
-- Derive offsets from the surrounding 72 hours rather than assuming a one-hour
-- transition. No workstation timezone is involved.
CREATE FUNCTION public.operational_calendar_unique_instant(p_wall timestamp, p_zone text)
RETURNS timestamptz LANGUAGE plpgsql STABLE SET search_path = pg_catalog, public AS $$
DECLARE matches integer; instant timestamptz;
BEGIN
  WITH offsets AS (
    SELECT DISTINCT (sample AT TIME ZONE p_zone) - (sample AT TIME ZONE 'UTC') AS delta
    FROM generate_series((p_wall AT TIME ZONE p_zone) - interval '36 hours',
      (p_wall AT TIME ZONE p_zone) + interval '36 hours', interval '1 hour') sample
  ), candidates AS (
    SELECT (p_wall - delta) AT TIME ZONE 'UTC' AS value FROM offsets
  ) SELECT count(*), min(value) INTO matches, instant FROM candidates WHERE value AT TIME ZONE p_zone = p_wall;
  IF matches <> 1 THEN RAISE EXCEPTION 'Ambiguous or nonexistent calendar wall time'; END IF;
  RETURN instant;
END;
$$;
CREATE FUNCTION public.validate_operational_calendar_wall_time() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
DECLARE zone text; start_instant timestamptz; end_instant timestamptz;
BEGIN
  SELECT timezone INTO zone FROM public.operational_calendar_series WHERE id = NEW.series_id AND tenant_id = NEW.tenant_id;
  IF zone IS NULL THEN RAISE EXCEPTION 'Calendar series unavailable'; END IF;
  start_instant := public.operational_calendar_unique_instant(NEW.wall_start, zone);
  end_instant := public.operational_calendar_unique_instant(NEW.wall_start + NEW.duration_minutes * interval '1 minute', zone);
  IF end_instant - start_instant <> NEW.duration_minutes * interval '1 minute' THEN
    RAISE EXCEPTION 'Calendar occurrence crosses timezone transition'; END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER operational_calendar_wall_time BEFORE INSERT OR UPDATE ON public.operational_calendar_occurrences
  FOR EACH ROW EXECUTE FUNCTION public.validate_operational_calendar_wall_time();
REVOKE ALL ON FUNCTION public.operational_calendar_unique_instant(timestamp,text),
  public.validate_operational_calendar_wall_time() FROM PUBLIC, anon, authenticated, service_role;
COMMIT;