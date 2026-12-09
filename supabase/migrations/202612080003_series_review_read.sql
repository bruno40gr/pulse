-- Admin duties cannot be scheduled until every existing session series has been reviewed, and the
-- review needs each series' service. That mapping lives in operational_calendar_series, which is sealed
-- from every role, so nothing in the app can read it either:
--
--   write_operational_admin -> 'Existing teaching commitments require reconciliation before Admin scheduling'
--
-- This exposes one read-only, owner-gated function. It returns the series rows that the review needs and
-- nothing else. No table grant, no policy, no write. Callers are authorised by the same membership check
-- the rest of the operational surface uses.
--
-- The row is returned whole as jsonb on purpose: the column set is not re-declared here, so this cannot
-- drift from the table, and a future column needs no migration.

CREATE OR REPLACE FUNCTION public.operational_series_review(p_tenant uuid, p_actor uuid, p_auth_source text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $review$
DECLARE result jsonb;
BEGIN
  PERFORM public.operational_onboarding_owner(p_tenant, p_actor, p_auth_source);
  SELECT coalesce(jsonb_agg(to_jsonb(s) - 'tenant_id' ORDER BY s.id), '[]'::jsonb)
    INTO result
    FROM public.operational_calendar_series s
   WHERE s.tenant_id = p_tenant;
  RETURN result;
END
$review$;

REVOKE ALL ON FUNCTION public.operational_series_review(uuid, uuid, text) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.operational_series_review(uuid, uuid, text) TO service_role;

DO $verify$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'operational_series_review' AND p.prosecdef
  ) THEN
    RAISE EXCEPTION 'operational_series_review did not install as SECURITY DEFINER';
  END IF;
END
$verify$;
