BEGIN;

ALTER TABLE public.tenant_settings
  ADD COLUMN IF NOT EXISTS brand_source text CHECK (char_length(brand_source) <= 2048),
  ADD COLUMN IF NOT EXISTS brand_writing_examples text CHECK (char_length(brand_writing_examples) <= 10000);

ALTER TABLE public.tenant_brand_references
  ADD COLUMN IF NOT EXISTS observations text NOT NULL DEFAULT '' CHECK (char_length(observations) <= 4000);

CREATE TABLE IF NOT EXISTS public.brand_analysis_daily (
  day date NOT NULL,
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  requests integer NOT NULL DEFAULT 1 CHECK (requests BETWEEN 1 AND 10),
  PRIMARY KEY (day, tenant_id)
);
ALTER TABLE public.brand_analysis_daily ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.brand_analysis_daily FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.reserve_brand_analysis(p_tenant uuid)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  utc_day date := (pg_catalog.now() AT TIME ZONE 'UTC')::date;
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('brand-analysis:' || utc_day::text, 0));
  IF (SELECT COALESCE(SUM(requests), 0) FROM public.brand_analysis_daily WHERE day = utc_day) >= 50 THEN
    RETURN false;
  END IF;
  INSERT INTO public.brand_analysis_daily AS usage (day, tenant_id)
  VALUES (utc_day, p_tenant)
  ON CONFLICT (day, tenant_id) DO UPDATE SET requests = usage.requests + 1 WHERE usage.requests < 10;
  RETURN FOUND;
END;
$$;
REVOKE ALL ON FUNCTION public.reserve_brand_analysis(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_brand_analysis(uuid) TO service_role;

COMMIT;
