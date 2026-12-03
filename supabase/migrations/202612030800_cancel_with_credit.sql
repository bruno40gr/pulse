BEGIN;

-- Cancel one lesson and record the makeup the school's own policy says is owed.
-- Additive on purpose: the gateway keeps authorization and the preview fingerprint,
-- the existing correction function is untouched, and nothing is overloaded.
CREATE OR REPLACE FUNCTION public.cancel_lesson_with_credit(
  p_tenant uuid, p_actor uuid, p_auth_source text, p_series uuid,
  p_revision bigint, p_reason text, p_patch jsonb, p_preview_fingerprint text
) RETURNS jsonb LANGUAGE plpgsql SET search_path = pg_catalog, public AS $fn$
DECLARE
  applied jsonb;
  s public.operational_calendar_series;
  o public.operational_calendar_occurrences;
  policy jsonb;
  notice integer;
  outcome text;
  owed boolean;
  hours_ahead numeric;
  credit uuid;
  expiry timestamptz;
BEGIN
  IF p_patch->>'status' IS DISTINCT FROM 'cancelled' THEN
    RAISE EXCEPTION 'Credit recording requires a cancellation';
  END IF;

  -- Authorization, revision guard and preview-fingerprint check all happen here.
  applied := public.operational_calendar_gateway(
    p_tenant, p_actor, p_auth_source, 'apply', p_series, p_revision, p_reason, 'occurrence', p_patch, p_preview_fingerprint);

  SELECT * INTO s FROM public.operational_calendar_series WHERE id = p_series AND tenant_id = p_tenant;
  IF NOT FOUND THEN RAISE EXCEPTION 'Calendar series unavailable'; END IF;
  SELECT * INTO o FROM public.operational_calendar_occurrences
    WHERE id = (p_patch->>'occurrence_id')::uuid AND tenant_id = p_tenant AND series_id = p_series;
  IF NOT FOUND THEN RAISE EXCEPTION 'Lesson not found'; END IF;

  policy := public.school_makeup_policy(p_tenant);
  notice := coalesce((policy->>'notice_hours')::int, 24);
  hours_ahead := extract(epoch FROM (o.wall_start - (now() AT TIME ZONE s.timezone))) / 3600;

  IF hours_ahead >= notice THEN outcome := policy->>'timely'; ELSE outcome := policy->>'late'; END IF;
  owed := outcome = 'issue a makeup';

  IF owed THEN
    expiry := CASE WHEN coalesce((policy->>'expiry_months')::int, 6) = 0 THEN NULL
                   ELSE now() + make_interval(months => coalesce((policy->>'expiry_months')::int, 6)) END;
    INSERT INTO public.makeup_credits(
      tenant_id, student_id, enrollment_id, source_occurrence_id, source_series_id,
      reason, policy_source, notice_hours, status, expires_at)
    VALUES(p_tenant, s.student_id, s.enrollment_id, o.id, s.id,
      btrim(p_reason), policy->>'source', notice, 'available', expiry)
    ON CONFLICT DO NOTHING
    RETURNING id INTO credit;
  END IF;

  RETURN jsonb_build_object(
    'result', applied,
    'makeup', jsonb_build_object(
      'owed', owed,
      'outcome', outcome,
      'notice_hours', notice,
      'hours_ahead', round(hours_ahead, 2),
      'policy_source', policy->>'source',
      'expiry_months', coalesce((policy->>'expiry_months')::int, 6),
      'credit_id', credit
    ));
END;
$fn$;

DO $grants$
BEGIN
  EXECUTE 'REVOKE ALL ON FUNCTION public.cancel_lesson_with_credit(uuid,uuid,text,uuid,bigint,text,jsonb,text) FROM PUBLIC';
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN EXECUTE 'REVOKE ALL ON FUNCTION public.cancel_lesson_with_credit(uuid,uuid,text,uuid,bigint,text,jsonb,text) FROM anon'; END IF;
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN EXECUTE 'REVOKE ALL ON FUNCTION public.cancel_lesson_with_credit(uuid,uuid,text,uuid,bigint,text,jsonb,text) FROM authenticated'; END IF;
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.cancel_lesson_with_credit(uuid,uuid,text,uuid,bigint,text,jsonb,text) TO service_role'; END IF;
END $grants$;

COMMENT ON FUNCTION public.cancel_lesson_with_credit(uuid,uuid,text,uuid,bigint,text,jsonb,text)
  IS 'Cancels one lesson through the calendar gateway and records the makeup credit the school policy says is owed. Never alters an invoice.';

COMMIT;
