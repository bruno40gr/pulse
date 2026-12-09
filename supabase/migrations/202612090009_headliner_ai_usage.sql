BEGIN;

CREATE TABLE public.headliner_ai_limits (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  global_monthly_micros bigint NOT NULL CHECK (global_monthly_micros BETWEEN 0 AND 1000000000000),
  school_monthly_micros bigint NOT NULL CHECK (school_monthly_micros BETWEEN 0 AND 1000000000000),
  daily_suggestions integer NOT NULL CHECK (daily_suggestions BETWEEN 0 AND 1000),
  daily_edits integer NOT NULL CHECK (daily_edits BETWEEN 0 AND 1000)
);
INSERT INTO public.headliner_ai_limits VALUES (true, 25000000, 5000000, 10, 10);

CREATE TABLE public.headliner_ai_school_limits (
  tenant_id uuid PRIMARY KEY REFERENCES public.tenants(id) ON DELETE CASCADE,
  monthly_micros bigint CHECK (monthly_micros BETWEEN 0 AND 1000000000000),
  daily_suggestions integer CHECK (daily_suggestions BETWEEN 0 AND 1000),
  daily_edits integer CHECK (daily_edits BETWEEN 0 AND 1000)
);

ALTER TABLE public.headliner_flyer_attempts
  ADD COLUMN provider text NOT NULL DEFAULT 'openai',
  ADD COLUMN request_id uuid,
  ADD COLUMN retry_of uuid,
  ADD COLUMN provider_request_id text CHECK (char_length(provider_request_id) <= 200),
  ADD COLUMN provider_status integer CHECK (provider_status BETWEEN 100 AND 599),
  ADD COLUMN rate_card text NOT NULL DEFAULT 'pilot-reservation',
  ADD COLUMN reserved_micros bigint NOT NULL DEFAULT 0 CHECK (reserved_micros BETWEEN 0 AND 1000000000),
  ADD COLUMN estimated_micros bigint CHECK (estimated_micros BETWEEN 0 AND 1000000000),
  ADD COLUMN dispatched_at timestamptz,
  ADD COLUMN settled_at timestamptz,
  ADD FOREIGN KEY (tenant_id, retry_of) REFERENCES public.headliner_flyer_attempts(tenant_id, id) ON DELETE SET NULL (retry_of),
  ADD UNIQUE (tenant_id, request_id);
UPDATE public.headliner_flyer_attempts
   SET reserved_micros = CASE operation WHEN 'edit' THEN 300000 ELSE 15000 END;
CREATE INDEX headliner_ai_global_period ON public.headliner_flyer_attempts(created_at);
CREATE INDEX headliner_ai_draft_attempts ON public.headliner_flyer_attempts(tenant_id, draft_id, created_at);

CREATE TABLE public.headliner_flyer_first_exports (
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  draft_id uuid NOT NULL,
  first_export_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, draft_id)
);
CREATE INDEX headliner_ai_export_period ON public.headliner_flyer_first_exports(tenant_id, first_export_at);

ALTER TABLE public.headliner_ai_limits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.headliner_ai_school_limits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.headliner_flyer_first_exports ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.headliner_ai_limits, public.headliner_ai_school_limits, public.headliner_flyer_first_exports FROM PUBLIC, anon, authenticated;
GRANT SELECT, UPDATE ON public.headliner_ai_limits TO service_role;
GRANT SELECT, INSERT, UPDATE ON public.headliner_ai_school_limits TO service_role;
GRANT SELECT, INSERT ON public.headliner_flyer_first_exports TO service_role;

CREATE FUNCTION public.authorize_headliner_ai(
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

  IF p_operation = 'edit' THEN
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

-- A branch running the original pilot endpoint during deployment uses the same spending limits.
CREATE OR REPLACE FUNCTION public.reserve_headliner_flyer_attempt(
  p_tenant uuid, p_actor uuid, p_draft uuid, p_operation text, p_model text, p_source uuid
) RETURNS uuid
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE receipt jsonb;
BEGIN
  receipt := authorize_headliner_ai(p_tenant, p_actor, p_draft, gen_random_uuid(), NULL,
    p_operation, 'openai', p_model, 'pilot-reservation', CASE p_operation WHEN 'edit' THEN 300000 ELSE 15000 END, p_source);
  IF receipt->>'status' = 'source_unavailable' THEN
    RAISE EXCEPTION 'Student photo unavailable' USING ERRCODE = 'P0787';
  END IF;
  RETURN (receipt->>'attemptId')::uuid;
END;
$$;

CREATE FUNCTION public.headliner_ai_monthly_usage(p_tenant uuid) RETURNS jsonb
LANGUAGE sql STABLE SET search_path = public AS $$
  WITH periods AS (
    SELECT date_trunc('month', now(), 'UTC') AS month_start
  ), school_attempts AS (
    SELECT a.* FROM headliner_flyer_attempts a, periods p WHERE a.tenant_id = p_tenant AND a.created_at >= p.month_start
  ), totals AS (
    SELECT count(*) FILTER (WHERE operation = 'suggest') AS suggestions,
      count(*) FILTER (WHERE operation = 'edit') AS edits,
      count(*) FILTER (WHERE retry_of IS NOT NULL) AS retries,
      count(*) FILTER (WHERE estimated_micros IS NULL) AS unpriced,
      COALESCE(sum(estimated_micros), 0) AS estimated_micros,
      COALESCE(sum(reserved_micros) FILTER (WHERE estimated_micros IS NULL), 0) AS reserved_micros
    FROM school_attempts
  ), first_exports AS (
    SELECT e.* FROM headliner_flyer_first_exports e, periods p WHERE e.tenant_id = p_tenant AND e.first_export_at >= p.month_start
  ), finished AS (
    SELECT count(DISTINCT e.draft_id) AS exported,
      count(*) FILTER (WHERE a.id IS NOT NULL AND a.estimated_micros IS NULL) AS unpriced,
      COALESCE(sum(a.estimated_micros), 0) AS estimated_micros
    FROM first_exports e LEFT JOIN headliner_flyer_attempts a
      ON a.tenant_id = e.tenant_id AND a.draft_id = e.draft_id AND a.created_at <= e.first_export_at
  )
  SELECT jsonb_build_object(
    'monthStart', p.month_start, 'allowanceMicros', COALESCE(school.monthly_micros, limits.school_monthly_micros),
    'suggestions', t.suggestions, 'edits', t.edits, 'retries', t.retries, 'unpriced', t.unpriced,
    'estimatedMicros', t.estimated_micros, 'reservedMicros', t.reserved_micros,
    'remainingMicros', GREATEST(0, COALESCE(school.monthly_micros, limits.school_monthly_micros) - t.estimated_micros - t.reserved_micros),
    'exported', f.exported, 'costPerExportMicros', CASE WHEN f.exported > 0 AND f.unpriced = 0
      THEN round(f.estimated_micros::numeric / f.exported)::bigint ELSE NULL END
  )
  FROM periods p CROSS JOIN totals t CROSS JOIN finished f CROSS JOIN headliner_ai_limits limits
  LEFT JOIN headliner_ai_school_limits school ON school.tenant_id = p_tenant
  WHERE limits.singleton;
$$;

REVOKE ALL ON FUNCTION public.authorize_headliner_ai(uuid,uuid,uuid,uuid,uuid,text,text,text,text,bigint,uuid),
  public.headliner_ai_monthly_usage(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.authorize_headliner_ai(uuid,uuid,uuid,uuid,uuid,text,text,text,text,bigint,uuid),
  public.headliner_ai_monthly_usage(uuid) TO service_role;
NOTIFY pgrst, 'reload schema';
COMMIT;
