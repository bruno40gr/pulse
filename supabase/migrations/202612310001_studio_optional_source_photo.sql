-- Allow Studio AI image generation with no library student photo source (direct uploads,
-- Solid, and Vector graphic layouts). When p_source is supplied, student photo consent and
-- placement checks continue to run unchanged.
CREATE OR REPLACE FUNCTION public.authorize_headliner_ai(
  p_tenant uuid, p_actor uuid, p_draft uuid, p_request uuid, p_retry uuid,
  p_operation text, p_provider text, p_model text, p_rate_card text, p_reservation bigint, p_source uuid
) RETURNS jsonb
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  attempt headliner_flyer_attempts%ROWTYPE;
  limits headliner_ai_limits%ROWTYPE;
  school headliner_ai_school_limits%ROWTYPE;
  global_spend bigint;
  school_spend bigint;
  daily_limit integer;
  time_now timestamptz;
  month_start timestamptz;
  day_start timestamptz;
BEGIN
  IF p_request IS NULL OR p_reservation IS NULL OR p_reservation < 1 OR p_reservation > 1000000000
    OR p_operation NOT IN ('suggest', 'edit') OR p_provider IS DISTINCT FROM 'openai' THEN
    RAISE EXCEPTION 'Invalid Headliner AI reservation' USING ERRCODE = '22023';
  END IF;

  -- One lock covers admission across all schools and configuration changes to the global row.
  SELECT * INTO STRICT limits FROM headliner_ai_limits WHERE singleton FOR UPDATE;
  time_now := clock_timestamp();
  month_start := date_trunc('month', time_now, 'UTC');
  day_start := date_trunc('day', time_now, 'UTC');
  SELECT * INTO attempt FROM headliner_flyer_attempts WHERE tenant_id = p_tenant AND request_id = p_request;
  IF FOUND THEN
    IF attempt.actor_id <> p_actor OR attempt.draft_id <> p_draft OR attempt.operation <> p_operation THEN
      RETURN jsonb_build_object('status', 'conflict');
    END IF;
    RETURN jsonb_build_object('status', 'duplicate', 'attemptId', attempt.id, 'result',
      CASE WHEN attempt.result = 'pending' AND attempt.created_at < time_now - interval '5 minutes' THEN 'unknown' ELSE attempt.result END);
  END IF;

  IF p_retry IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM headliner_flyer_attempts WHERE tenant_id = p_tenant AND id = p_retry AND actor_id = p_actor
      AND draft_id = p_draft AND operation = p_operation
      AND (result = 'failed' OR (result = 'pending' AND created_at < time_now - interval '5 minutes'))
      AND source_photo_id IS NOT DISTINCT FROM p_source
  ) THEN RETURN jsonb_build_object('status', 'invalid_retry'); END IF;

  SELECT * INTO school FROM headliner_ai_school_limits WHERE tenant_id = p_tenant FOR SHARE;
  daily_limit := CASE WHEN p_operation = 'edit' THEN COALESCE(school.daily_edits, limits.daily_edits)
                     ELSE COALESCE(school.daily_suggestions, limits.daily_suggestions) END;
  IF (SELECT count(*) FROM headliner_flyer_attempts WHERE tenant_id = p_tenant AND operation = p_operation AND created_at >= day_start) >= daily_limit
  THEN RETURN jsonb_build_object('status', 'school_daily'); END IF;

  SELECT COALESCE(sum(COALESCE(estimated_micros, reserved_micros)), 0),
    COALESCE(sum(COALESCE(estimated_micros, reserved_micros)) FILTER (WHERE tenant_id = p_tenant), 0)
  INTO global_spend, school_spend
  FROM headliner_flyer_attempts WHERE created_at >= month_start;
  IF school_spend + p_reservation > COALESCE(school.monthly_micros, limits.school_monthly_micros)
  THEN RETURN jsonb_build_object('status', 'school_monthly'); END IF;
  IF global_spend + p_reservation > limits.global_monthly_micros
  THEN RETURN jsonb_build_object('status', 'global_monthly'); END IF;

  IF p_operation = 'edit' AND p_source IS NOT NULL THEN
    PERFORM lock_student_photo_sources(p_tenant, p_source);
    IF cardinality(student_photo_effective_uses(p_tenant, p_source)) = 0
    THEN RETURN jsonb_build_object('status', 'source_unavailable'); END IF;
  END IF;

  UPDATE headliner_flyer_attempts SET photo_preview = NULL
    WHERE tenant_id = p_tenant AND created_at < time_now - interval '30 minutes' AND photo_preview IS NOT NULL;
  INSERT INTO headliner_flyer_attempts
    (tenant_id, actor_id, draft_id, request_id, retry_of, operation, model, provider, rate_card, reserved_micros, source_photo_id, created_at)
  VALUES (p_tenant, p_actor, p_draft, p_request, p_retry, p_operation, p_model, p_provider, p_rate_card, p_reservation, p_source, time_now)
  RETURNING * INTO attempt;
  RETURN jsonb_build_object('status', 'reserved', 'attemptId', attempt.id);
END;
$$;
