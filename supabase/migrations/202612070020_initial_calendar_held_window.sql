BEGIN;

-- UNAPPLIED, private integration. Zero lessons is valid only when authoritative
-- holds explain EVERY scheduled date. No booking/availability claim is made.
CREATE OR REPLACE FUNCTION public.initial_calendar_window_held(p_tenant uuid,p_proposal jsonb)
RETURNS boolean LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
DECLARE l public.operational_enrollment_lifecycles; d timestamp; total integer:=0;
  wall_start timestamp; duration integer;
BEGIN
  LOCK TABLE public.operational_enrollment_lifecycles IN SHARE MODE;
  SELECT * INTO l FROM public.operational_enrollment_lifecycles
    WHERE tenant_id=p_tenant AND enrollment_id=(p_proposal->>'enrollment_id')::uuid;
  IF NOT FOUND OR (p_proposal->>'starts_on')::date<l.starts_on OR
    (l.ends_on IS NOT NULL AND (p_proposal->>'through_date')::date>l.ends_on)
    THEN RETURN false; END IF;
  duration:=(p_proposal->>'duration_minutes')::int;
  FOR d IN SELECT x FROM generate_series((p_proposal->>'starts_on')::date::timestamp,
    (p_proposal->>'through_date')::date::timestamp,interval '1 day') x
    WHERE extract(dow FROM x)::int=(p_proposal->>'weekday')::int
  LOOP
    total:=total+1;
    wall_start:=d::date+(p_proposal->>'lesson_time')::time;
    -- Reuses digest/timezone checks, and separately requires a hold rather than
    -- accepting any other reason a candidate may be ineligible.
    IF public.initial_calendar_date_eligible(p_tenant,l.enrollment_id,wall_start,duration)
      OR NOT l.holds && tsmultirange(tsrange(wall_start,wall_start+duration*interval '1 minute','[)'))
      THEN RETURN false; END IF;
  END LOOP;
  RETURN total>0;
END;
$$;

DO $$
DECLARE definition text; needle text;
BEGIN
  definition:=pg_get_functiondef('public.provision_operational_calendar_before_pupil_binding(uuid,uuid,text,uuid,jsonb)'::regprocedure);
  needle:='IF NOT EXISTS(SELECT 1 FROM public.operational_calendar_occurrences WHERE series_id=series) THEN RAISE EXCEPTION ''Provisioning requires at least one occurrence''; END IF;';
  IF (length(definition)-length(replace(definition,needle,'')))/length(needle)<>1
    THEN RAISE EXCEPTION 'Unexpected empty initial window boundary'; END IF;
  EXECUTE replace(definition,needle,replace(needle,' THEN RAISE', ' AND NOT public.initial_calendar_window_held(p_tenant,p_proposal) THEN RAISE'));

  definition:=pg_get_functiondef('public.preview_operational_calendar_provision(uuid,uuid,text,uuid,jsonb)'::regprocedure);
  needle:='SELECT jsonb_agg(x-''id'' ORDER BY x->>''original_date'') INTO occurrences';
  IF (length(definition)-length(replace(definition,needle,'')))/length(needle)<>1
    THEN RAISE EXCEPTION 'Unexpected initial preview occurrence aggregation'; END IF;
  EXECUTE replace(definition,needle,'SELECT coalesce(jsonb_agg(x-''id'' ORDER BY x->>''original_date''),''[]''::jsonb) INTO occurrences');

  definition:=pg_get_functiondef('public.save_initial_calendar_recurrence(uuid,uuid,text,uuid,text,jsonb,boolean,text)'::regprocedure);
  needle:='''blocked_reason'',NULL,''lifecycle_revision'',l.revision);';
  IF (length(definition)-length(replace(definition,needle,'')))/length(needle)<>1
    THEN RAISE EXCEPTION 'Unexpected initial recurrence receipt boundary'; END IF;
  EXECUTE replace(definition,needle,'''blocked_reason'',NULL,''lifecycle_revision'',l.revision,
    ''initial_window_state'',CASE WHEN public.initial_calendar_window_held(p_tenant,p_proposal) THEN ''held_no_bookings'' ELSE ''lessons_booked'' END);');
END;
$$;
REVOKE ALL ON FUNCTION public.initial_calendar_window_held(uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;
COMMIT;