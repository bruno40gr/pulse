BEGIN;

-- The owner removed the reviewed calendar policy gate. Native enrollment must
-- validate the real school and schedule without requiring or inventing policy.
DO $preflight$
BEGIN
  IF to_regprocedure('public.validate_operational_setup(uuid,jsonb)') IS NULL
     OR to_regprocedure('public.create_native_enrollment(uuid,uuid,text,jsonb)') IS NULL
     OR to_regprocedure('public.validate_operational_reservations_before_admin(uuid,uuid)') IS NULL THEN
    RAISE EXCEPTION 'Installed native enrollment functions required' USING ERRCODE='55000';
  END IF;
END;
$preflight$;

DO $validate$
DECLARE d text; o text;
BEGIN
  d := pg_get_functiondef('public.validate_operational_setup(uuid,jsonb)'::regprocedure);
  IF d LIKE '%IF jsonb_typeof(p_setup->''calendarPolicy'')=''array'' AND jsonb_array_length(p_setup->''calendarPolicy'')=1 THEN%' THEN RETURN; END IF;
  o := d;
  d := replace(d,
    'IF jsonb_typeof(p_setup->''calendarPolicy'') IS DISTINCT FROM ''array'' OR jsonb_array_length(p_setup->''calendarPolicy'')<>1 THEN RAISE EXCEPTION ''Calendar review required''; END IF;',
    'IF jsonb_typeof(p_setup->''calendarPolicy'')=''array'' AND jsonb_array_length(p_setup->''calendarPolicy'')=1 THEN');
  IF d = o THEN RAISE EXCEPTION 'Expected calendar policy gate not found'; END IF;
  d := replace(d, E'END LOOP;\nEND;\n$function$', E'END LOOP;\nEND IF;\nEND;\n$function$');
  EXECUTE d;
END;
$validate$;

DO $create$
DECLARE d text; o text;
BEGIN
  d := pg_get_functiondef('public.create_native_enrollment(uuid,uuid,text,jsonb)'::regprocedure);
  IF d LIKE '%IF policy IS NOT NULL THEN policy:=jsonb_set%' THEN RETURN; END IF;
  o := d;
  d := replace(d, 'policy:=jsonb_set(policy,', 'IF policy IS NOT NULL THEN policy:=jsonb_set(policy,');
  d := replace(d, 'jsonb_build_object(''series_id'',series,''service_id'',lesson->>''service_id'',''required_people'',2)));', 'jsonb_build_object(''series_id'',series,''service_id'',lesson->>''service_id'',''required_people'',2))); END IF;');
  d := replace(d, 'setup:=jsonb_set(setup,', 'IF policy IS NOT NULL THEN setup:=jsonb_set(setup,');
  d := replace(d, 'to_jsonb(policy::text));', 'to_jsonb(policy::text)); END IF;');
  IF d = o THEN RAISE EXCEPTION 'Expected native enrollment policy writes not found'; END IF;
  EXECUTE d;
END;
$create$;

DO $reservations$
DECLARE d text; o text;
BEGIN
  d := pg_get_functiondef('public.validate_operational_reservations_before_admin(uuid,uuid)'::regprocedure);
  IF d LIKE '%IF policy IS NOT NULL THEN SELECT x INTO item%' THEN RETURN; END IF;
  o := d;
  d := replace(d,
    'SELECT x INTO item FROM jsonb_array_elements(policy->''series'') x WHERE x->>''series_id''=p_series::text;',
    'IF policy IS NOT NULL THEN SELECT x INTO item FROM jsonb_array_elements(policy->''series'') x WHERE x->>''series_id''=p_series::text;');
  d := replace(d,
    'occupants:=(item->>''required_people'')::int;service:=item->>''service_id'';',
    E'occupants:=(item->>''required_people'')::int;service:=item->>''service_id'';\nELSE\n SELECT count(*)+1 INTO occupants FROM public.operational_calendar_series_students m WHERE m.tenant_id=p_tenant AND m.series_id=p_series AND m.left_on IS NULL;\n SELECT e.instrument INTO service FROM public.enrollments e WHERE e.tenant_id=p_tenant AND e.id=s.enrollment_id;\n IF service IS NULL OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(setup->''services'') x WHERE x#>>''{values,name}''=service) THEN RAISE EXCEPTION ''Verified service and total occupants required''; END IF;\nEND IF;');
  d := replace(d, 'IF nullif(policy->>', 'IF policy IS NOT NULL AND (nullif(policy->>');
  d := replace(d, '(policy->>''commitments_reviewed_through'')::date THEN', '(policy->>''commitments_reviewed_through'')::date) THEN');
  d := replace(d, 'jsonb_array_elements(policy->''blocks'')', 'jsonb_array_elements(coalesce(policy->''blocks'',''[]''::jsonb))');
  IF d = o THEN RAISE EXCEPTION 'Expected reservation policy checks not found'; END IF;
  EXECUTE d;
END;
$reservations$;

COMMIT;
