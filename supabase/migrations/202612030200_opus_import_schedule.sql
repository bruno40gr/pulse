BEGIN;

CREATE TABLE IF NOT EXISTS public.opus_import_schedules (
  tenant_id uuid PRIMARY KEY REFERENCES public.tenants(id) ON DELETE CASCADE,
  enabled boolean NOT NULL DEFAULT false,
  frequency text NOT NULL DEFAULT 'twice_daily'
    CHECK (frequency IN ('interval', 'daily', 'twice_daily', 'custom')),
  interval_hours integer CHECK (interval_hours IS NULL OR interval_hours BETWEEN 1 AND 24),
  times jsonb NOT NULL DEFAULT '["14:05","21:05"]'::jsonb,
  timezone text NOT NULL DEFAULT 'America/Los_Angeles',
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT opus_import_schedules_times_array CHECK (jsonb_typeof(times) = 'array'),
  CONSTRAINT opus_import_schedules_interval_required CHECK (frequency <> 'interval' OR interval_hours IS NOT NULL)
);

ALTER TABLE public.opus_import_schedules ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.opus_import_schedules FROM anon, authenticated;
GRANT ALL ON public.opus_import_schedules TO service_role;

COMMENT ON TABLE public.opus_import_schedules
  IS 'Tenant-level schedule for the durable Opus import agent. Times are local wall times in timezone.';

COMMIT;
