BEGIN;

-- UNAPPLIED. Filter before INSERT, reservation checks and receipts, not after.
-- Legacy enrollment without lifecycle evidence retains its existing bounded
-- behavior. The private ongoing writer independently REQUIRES that evidence.
CREATE OR REPLACE FUNCTION public.initial_calendar_date_eligible(
  p_tenant uuid,p_enrollment uuid,p_wall_start timestamp,p_duration integer)
RETURNS boolean LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
DECLARE l public.operational_enrollment_lifecycles; e public.enrollments; zone text;
BEGIN
  LOCK TABLE public.operational_enrollment_lifecycles IN SHARE MODE;
  SELECT * INTO l FROM public.operational_enrollment_lifecycles
    WHERE tenant_id=p_tenant AND enrollment_id=p_enrollment;
  IF NOT FOUND THEN RETURN true; END IF;
  SELECT * INTO e FROM public.enrollments WHERE tenant_id=p_tenant AND id=p_enrollment;
  SELECT state#>>'{setup,school,0,values,timezone}' INTO zone
    FROM public.academy_workspaces WHERE tenant_id=p_tenant;
  IF e.id IS NULL OR l.enrollment_sha256 IS DISTINCT FROM encode(sha256(convert_to(to_jsonb(e)::text,'UTF8')),'hex')
    OR l.timezone IS DISTINCT FROM zone
    THEN RAISE EXCEPTION 'Current enrollment lifecycle evidence required'; END IF;
  IF p_wall_start IS NULL OR NOT isfinite(p_wall_start) OR p_duration IS NULL OR p_duration NOT BETWEEN 1 AND 720
    THEN RAISE EXCEPTION 'Valid initial lesson interval required'; END IF;
  RETURN p_wall_start::date>=l.starts_on AND (l.ends_on IS NULL OR p_wall_start::date<=l.ends_on)
    AND NOT l.holds && tsmultirange(tsrange(p_wall_start,p_wall_start+p_duration*interval '1 minute','[)'));
END;
$$;

-- Guard predecessor shape rather than copying a writer and losing intervening
-- source, qualification, exact approval, Admin/rest or reservation checks.
DO $$
DECLARE definition text; needle text; replacement text;
BEGIN
  definition:=pg_get_functiondef('public.provision_operational_calendar_before_pupil_binding(uuid,uuid,text,uuid,jsonb)'::regprocedure);
  needle:=E'FROM generate_series(start_date::timestamp,end_date::timestamp,interval ''1 day'') d WHERE extract(dow FROM d)::int=(p_proposal->>''weekday'')::int;';
  IF (length(definition)-length(replace(definition,needle,'')))/length(needle)<>1
    THEN RAISE EXCEPTION 'Unexpected initial occurrence generation boundary'; END IF;
  replacement:=replace(needle,';',E'\n      AND public.initial_calendar_date_eligible(p_tenant,enrollment.id,d::date+(p_proposal->>''lesson_time'')::time,(p_proposal->>''duration_minutes'')::int);');
  EXECUTE replace(definition,needle,replacement);

  definition:=pg_get_functiondef('public.save_initial_calendar_recurrence(uuid,uuid,text,uuid,text,jsonb,boolean,text)'::regprocedure);
  needle:=E'  -- Fail closed until initial materialization can omit held dates BEFORE the\n  -- existing reservation validator/receipt. Never book held lessons then delete.\n  IF EXISTS(SELECT 1 FROM generate_series((p_proposal->>''starts_on'')::date::timestamp,\n    (p_proposal->>''through_date'')::date::timestamp,interval ''1 day'') d\n    WHERE extract(dow FROM d)::int=(p_proposal->>''weekday'')::int\n      AND l.holds && tsmultirange(tsrange(d::date+(p_proposal->>''lesson_time'')::time,\n        d::date+(p_proposal->>''lesson_time'')::time+(p_proposal->>''duration_minutes'')::int*interval ''1 minute'',''[)'')))\n    THEN RAISE EXCEPTION ''Initial hold materialization requires reconciliation''; END IF;';
  IF (length(definition)-length(replace(definition,needle,'')))/length(needle)<>1
    THEN RAISE EXCEPTION 'Unexpected initial hold guard'; END IF;
  EXECUTE replace(definition,needle,'  -- Held dates are filtered before insertion by the shared reservation writer.');
END;
$$;
REVOKE ALL ON FUNCTION public.initial_calendar_date_eligible(uuid,uuid,timestamp,integer)
  FROM PUBLIC,anon,authenticated,service_role;
COMMIT;