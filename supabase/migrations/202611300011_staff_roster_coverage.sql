BEGIN;

-- A shared roster seat is a real schedule for that enrolment. Staff settings
-- must accept it as coverage instead of requiring the enrolment to own a series.
DO $preflight$
BEGIN
  IF to_regprocedure('public.save_staff_work_settings(uuid,uuid,text,bigint,uuid,jsonb)') IS NULL
     OR to_regclass('public.operational_calendar_series_students') IS NULL THEN
    RAISE EXCEPTION 'Installed staff settings and shared roster required' USING ERRCODE='55000';
  END IF;
END;
$preflight$;

DO $patch$
DECLARE
  definition text;
  original text;
BEGIN
  definition := pg_get_functiondef('public.save_staff_work_settings(uuid,uuid,text,bigint,uuid,jsonb)'::regprocedure);
  IF definition LIKE '%operational_calendar_series_students%' THEN
    RETURN;
  END IF;
  original := definition;
  definition := replace(
    definition,
    'AND NOT EXISTS(SELECT 1 FROM public.operational_calendar_series s WHERE s.tenant_id=p_tenant AND s.enrollment_id=e.id))',
    'AND NOT EXISTS(SELECT 1 FROM public.operational_calendar_series s WHERE s.tenant_id=p_tenant AND s.enrollment_id=e.id) AND NOT EXISTS(SELECT 1 FROM public.operational_calendar_series_students m WHERE m.tenant_id=p_tenant AND m.enrollment_id=e.id AND m.left_on IS NULL))'
  );
  IF definition = original THEN
    RAISE EXCEPTION 'Expected staff coverage clause not found';
  END IF;
  EXECUTE definition;
END;
$patch$;

COMMIT;
