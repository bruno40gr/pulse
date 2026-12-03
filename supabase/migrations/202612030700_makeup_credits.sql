BEGIN;

-- A credit owed for one missed or cancelled lesson, under the school's own policy.
-- `policy_source` records whether the terms came from a configured policy record or
-- from the documented defaults, so a school running on defaults can see that.
CREATE TABLE IF NOT EXISTS public.makeup_credits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  student_id uuid NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  enrollment_id uuid REFERENCES public.enrollments(id) ON DELETE SET NULL,
  source_occurrence_id uuid,
  source_series_id uuid,
  source_change_id uuid,
  reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 1 AND 2000),
  policy_source text NOT NULL CHECK (policy_source IN ('policy', 'default')),
  notice_hours integer NOT NULL CHECK (notice_hours BETWEEN 0 AND 720),
  status text NOT NULL CHECK (status IN ('available', 'booked', 'used', 'expired', 'forfeited')),
  earned_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz,
  booked_occurrence_id uuid
);

-- One credit per missed lesson, so a retried cancellation cannot mint a second.
CREATE UNIQUE INDEX IF NOT EXISTS makeup_credits_source_occurrence
  ON public.makeup_credits (tenant_id, source_occurrence_id)
  WHERE source_occurrence_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS makeup_credits_student_status
  ON public.makeup_credits (tenant_id, student_id, status, earned_at DESC);

ALTER TABLE public.makeup_credits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.makeup_credits FROM PUBLIC;
DO $grants$
BEGIN
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN EXECUTE 'REVOKE ALL ON public.makeup_credits FROM anon'; END IF;
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN EXECUTE 'REVOKE ALL ON public.makeup_credits FROM authenticated'; END IF;
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN EXECUTE 'GRANT ALL ON public.makeup_credits TO service_role'; END IF;
END $grants$;

-- The school's terms, or the documented defaults when it has not set any.
-- Defaults: 24 hours notice, a makeup with sufficient notice, none when late, six
-- months expiry. `expiry_months = 0` means a credit never lapses.
CREATE OR REPLACE FUNCTION public.school_makeup_policy(p_tenant uuid)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = pg_catalog, public AS $fn$
  WITH policy_record AS (
    SELECT value AS policy FROM public.academy_workspaces w, jsonb_array_elements(coalesce(w.state->'setup'->'policies', '[]'::jsonb)) value
    WHERE w.tenant_id = p_tenant LIMIT 1
  ), policy_values AS (
    SELECT (SELECT policy->'values' FROM policy_record) AS v
  )
  SELECT jsonb_build_object(
    'source', CASE WHEN (SELECT policy FROM policy_record) IS NULL THEN 'default' ELSE 'policy' END,
    'notice_hours', coalesce(nullif(regexp_replace(coalesce(v->>'notice', ''), '[^0-9]', '', 'g'), '')::int, 24),
    'timely', lower(coalesce(nullif(btrim(coalesce(v->>'timely', '')), ''), 'issue a makeup')),
    'late', lower(coalesce(nullif(btrim(coalesce(v->>'late', '')), ''), 'no makeup')),
    'expiry_months', coalesce(nullif(regexp_replace(coalesce(v->>'expiry', ''), '[^0-9]', '', 'g'), '')::int, 6)
  )
  FROM policy_values;
$fn$;

DO $grants$
BEGIN
  EXECUTE 'REVOKE ALL ON FUNCTION public.school_makeup_policy(uuid) FROM PUBLIC';
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN EXECUTE 'REVOKE ALL ON FUNCTION public.school_makeup_policy(uuid) FROM anon'; END IF;
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN EXECUTE 'REVOKE ALL ON FUNCTION public.school_makeup_policy(uuid) FROM authenticated'; END IF;
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.school_makeup_policy(uuid) TO service_role'; END IF;
END $grants$;

COMMENT ON TABLE public.makeup_credits
  IS 'A makeup owed for one missed or cancelled lesson. Never reduces an invoice; a credit is an extra lesson.';

COMMIT;
