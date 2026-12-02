BEGIN;
DO $$
DECLARE d text; original text;
BEGIN
  d := pg_get_functiondef('public.create_native_group_enrollment(uuid,uuid,text,jsonb)'::regprocedure);
  original := d;
  d := replace(d, 'native_group_enrollment_v1', 'native_enrollment_v1');
  d := replace(d, ',''subscription_id'',''native:group:''||operation::text||'':''||enrollment::text', '');
  d := replace(d, '''native:group:''||operation::text,''native:group:''||operation::text,(SELECT custom_fields->>''external_id'' FROM public.people WHERE id=group_teacher AND tenant_id=p_tenant)', '''native:enrollment:''||member_ids[1]::text,''native:person:''||(SELECT st.person_id::text FROM public.students st WHERE st.id=member_student_ids[1] AND st.tenant_id=p_tenant),''native:person:''||group_teacher::text');
  d := replace(d, 'e.custom_fields->>''subscription_id'',e.custom_fields->>''source_client_id''', 'coalesce(e.custom_fields->>''subscription_id'',''native:group:''||operation::text||'':''||e.id::text),coalesce(e.custom_fields->>''source_client_id'',''native:group:''||operation::text||'':''||e.id::text)');
  IF d = original THEN RAISE EXCEPTION 'Expected group source block not found'; END IF;
  EXECUTE d;
END $$;
COMMIT;
