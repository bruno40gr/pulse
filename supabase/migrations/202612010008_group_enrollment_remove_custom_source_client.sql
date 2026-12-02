BEGIN;
DO $$
DECLARE d text; original text;
BEGIN
  d := pg_get_functiondef('public.create_native_group_enrollment(uuid,uuid,text,jsonb)'::regprocedure);
  original := d;
  d := replace(d, ',''source_client_id'',''native:group:''||operation::text||'':''||enrollment::text', '');
  IF d = original THEN RAISE EXCEPTION 'Expected group custom source field not found'; END IF;
  EXECUTE d;
END $$;
COMMIT;
