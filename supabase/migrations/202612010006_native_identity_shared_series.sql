BEGIN;

-- A group enrollment has one shared calendar series with multiple enrollment
-- identities. Keep one identity per enrollment, but allow the series to repeat.
ALTER TABLE public.native_enrollment_identities
  DROP CONSTRAINT IF EXISTS native_enrollment_identities_series_id_key;

CREATE UNIQUE INDEX IF NOT EXISTS native_enrollment_identities_tenant_series_enrollment_key
  ON public.native_enrollment_identities (tenant_id, series_id, enrollment_id);

COMMIT;
