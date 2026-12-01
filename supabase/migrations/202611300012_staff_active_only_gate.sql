BEGIN;

-- Pending a-la-carte requests are not teaching commitments. Staff settings may
-- be saved while those requests await scheduling; active lessons still require
-- a series or shared roster seat.
DO $preflight$
BEGIN
  IF to_regprocedure('public.save_staff_work_settings(uuid,uuid,text,bigint,uuid,jsonb)') IS NULL THEN
    RAISE EXCEPTION 'Installed staff settings function required' USING ERRCODE='55000';
  END IF;
END;
$preflight$;

DO $patch$
DECLARE
  definition text;
  original text;
BEGIN
  definition := pg_get_functiondef('public.save_staff_work_settings(uuid,uuid,text,bigint,uuid,jsonb)'::regprocedure);
  IF definition LIKE '%coalesce(e.custom_fields->>''status'',''active'') = ''active''%' THEN
    RETURN;
  END IF;
  original := definition;
  definition := replace(
    definition,
    'AND lower(coalesce(e.status,''active'')) NOT IN (''cancelled'',''canceled'',''inactive'',''ended'',''archived'')',
    'AND lower(coalesce(e.status,''active'')) = ''active'' AND coalesce(e.custom_fields->>''status'',''active'') = ''active'''
  );
  IF definition = original THEN
    RAISE EXCEPTION 'Expected staff commitment clause not found';
  END IF;
  EXECUTE definition;
END;
$patch$;

COMMIT;
