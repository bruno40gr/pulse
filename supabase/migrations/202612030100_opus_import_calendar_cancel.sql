BEGIN;

-- Cancel the remaining operational schedule for an enrollment that is ending.
-- This is intentionally narrow: the caller supplies the enrollment and the
-- first wall date that should no longer run. The function is service-role only.
CREATE OR REPLACE FUNCTION public.cancel_stale_enrollment_calendar(
  p_tenant uuid,
  p_enrollment uuid,
  p_cancel_from timestamp,
  p_reason text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  effective_from timestamp;
  series_ids uuid[];
  series_count integer := 0;
  cancelled_count integer := 0;
BEGIN
  IF p_tenant IS NULL OR p_enrollment IS NULL OR p_cancel_from IS NULL
     OR length(trim(coalesce(p_reason, ''))) NOT BETWEEN 1 AND 2000 THEN
    RAISE EXCEPTION 'Invalid calendar cancellation request';
  END IF;

  LOCK TABLE public.operational_calendar_series,
             public.operational_calendar_occurrences
    IN SHARE ROW EXCLUSIVE MODE;

  SELECT coalesce(min(cancel_from), p_cancel_from), array_agg(id)
    INTO effective_from, series_ids
    FROM public.operational_calendar_series
   WHERE tenant_id = p_tenant
     AND enrollment_id = p_enrollment;

  IF series_ids IS NULL THEN
    RETURN jsonb_build_object(
      'enrollment_id', p_enrollment,
      'cancel_from', p_cancel_from,
      'series_count', 0,
      'occurrences_cancelled', 0
    );
  END IF;

  UPDATE public.operational_calendar_series
     SET cancel_from = least(coalesce(cancel_from, effective_from), p_cancel_from),
         revision = revision + 1
   WHERE tenant_id = p_tenant
     AND id = ANY(series_ids);

  GET DIAGNOSTICS series_count = ROW_COUNT;

  UPDATE public.operational_calendar_occurrences
     SET status = 'cancelled'
   WHERE series_id = ANY(series_ids)
     AND status = 'confirmed'
     AND wall_start >= least(coalesce(effective_from, p_cancel_from), p_cancel_from);

  GET DIAGNOSTICS cancelled_count = ROW_COUNT;

  RETURN jsonb_build_object(
    'enrollment_id', p_enrollment,
    'cancel_from', least(coalesce(effective_from, p_cancel_from), p_cancel_from),
    'reason', left(trim(p_reason), 2000),
    'series_count', series_count,
    'occurrences_cancelled', cancelled_count
  );
END;
$$;

COMMENT ON FUNCTION public.cancel_stale_enrollment_calendar(uuid, uuid, timestamp, text)
  IS 'Cancel future confirmed occurrences and set series cancel_from when an enrollment is ended by the Opus importer.';

REVOKE ALL ON FUNCTION public.cancel_stale_enrollment_calendar(uuid, uuid, timestamp, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_stale_enrollment_calendar(uuid, uuid, timestamp, text)
  TO service_role;

COMMIT;
