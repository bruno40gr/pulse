BEGIN;

-- Scope the legacy membership-delete guard to the band being left. The first
-- version checked every band-linked series for the person, so leaving one band
-- could be blocked by another band's lessons. Ambiguous band/group enrollments
-- without a band identity remain conservatively blocked.
CREATE OR REPLACE FUNCTION public.require_removed_member_calendar_review()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public AS $$
DECLARE
  leaving_band text := lower(trim(coalesce(OLD.band_name, '')));
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.students st
    JOIN public.operational_calendar_series s
      ON s.student_id = st.id AND s.tenant_id = st.tenant_id
    JOIN public.enrollments e
      ON e.id = s.enrollment_id AND e.tenant_id = s.tenant_id
    WHERE st.person_id = OLD.person_id
      AND st.tenant_id = OLD.tenant_id
      AND (
        lower(trim(coalesce(e.custom_fields->>'band_name', e.session_name, ''))) = leaving_band
        OR (
          nullif(trim(coalesce(e.custom_fields->>'band_name', '')), '') IS NULL
          AND e.service_type IN ('band', 'group')
        )
      )
      AND (
        s.cancel_from IS NULL
        OR EXISTS (
          SELECT 1
          FROM public.operational_calendar_occurrences o
          WHERE o.series_id = s.id
            AND o.status = 'confirmed'
            AND o.wall_start >= s.cancel_from
        )
      )
  ) THEN
    RAISE EXCEPTION 'Calendar cancellation review required before removing membership';
  END IF;
  RETURN OLD;
END;
$$;

COMMENT ON FUNCTION public.require_removed_member_calendar_review() IS
  'Blocks removal only when the membership band has unresolved calendar series; ambiguous band enrollments remain blocked.';
REVOKE ALL ON FUNCTION public.require_removed_member_calendar_review() FROM PUBLIC, anon, authenticated, service_role;

COMMIT;
