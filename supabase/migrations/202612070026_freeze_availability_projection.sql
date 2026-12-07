BEGIN;

-- UNAPPLIED. Advisory occupancy only: never create lessons or attendance.
CREATE OR REPLACE FUNCTION public.calendar_freeze_held_slots(p_tenant uuid,p_from date,p_through date)
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path=pg_catalog,public AS $$
DECLARE setup jsonb; s record; h tsrange; d date; seg record;
  wall timestamp; ending timestamp; result jsonb:='[]'; checked integer:=0;
BEGIN
  IF p_from IS NULL OR p_through IS NULL OR NOT isfinite(p_from) OR NOT isfinite(p_through)
    OR p_through<p_from OR p_through-p_from>3660 THEN RAISE EXCEPTION 'Freeze availability horizon requires review'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.operational_enrollment_lifecycles WHERE tenant_id=p_tenant AND holds<>'{}'::tsmultirange) THEN RETURN result; END IF;
  SELECT state->'setup' INTO setup FROM public.academy_workspaces WHERE tenant_id=p_tenant;
  IF jsonb_array_length(setup->'policies') IS DISTINCT FROM 1
    OR coalesce(setup#>>'{policies,0,values,pauseSlot}','') NOT IN ('Hold the slot','Release the slot')
    THEN RAISE EXCEPTION 'Reviewed freeze slot policy required'; END IF;
  IF setup#>>'{policies,0,values,pauseSlot}'='Release the slot' THEN RETURN result; END IF;
  FOR s IN SELECT cs.*,l.holds,l.starts_on AS lifecycle_start,l.ends_on,
      EXISTS(SELECT 1 FROM public.operational_calendar_recurrences r WHERE r.series_id=cs.id) AS ongoing
    FROM public.operational_calendar_series cs JOIN public.operational_enrollment_lifecycles l
      ON l.tenant_id=cs.tenant_id AND l.enrollment_id=cs.enrollment_id
    WHERE cs.tenant_id=p_tenant AND l.holds && tsmultirange(tsrange(p_from::timestamp,(p_through+1)::timestamp,'[)'))
    ORDER BY cs.id
  LOOP
    IF s.timezone IS DISTINCT FROM setup#>>'{school,0,values,timezone}' THEN RAISE EXCEPTION 'Mixed school timezones require review'; END IF;
    FOR h IN SELECT x FROM unnest(s.holds) x LOOP
      IF lower_inf(h) OR upper_inf(h) OR NOT isfinite(lower(h)) OR NOT isfinite(upper(h))
        THEN RAISE EXCEPTION 'Normalized freeze interval required'; END IF;
      FOR d IN SELECT x::date FROM generate_series(
        greatest(p_from,lower(h)::date,s.starts_on,s.lifecycle_start)::timestamp,
        least(p_through,upper(h)::date,coalesce(s.ends_on,p_through),CASE WHEN s.ongoing THEN p_through ELSE s.through_date END)::timestamp,
        interval '1 day') x LOOP
        checked:=checked+1;
        IF checked>20000 THEN RAISE EXCEPTION 'Freeze availability horizon requires review'; END IF;
        SELECT * INTO seg FROM public.operational_calendar_segments WHERE series_id=s.id AND effective_from<=d ORDER BY effective_from DESC LIMIT 1;
        IF seg.series_id IS NULL OR extract(dow FROM d)::int<>seg.weekday THEN CONTINUE; END IF;
        wall:=d+seg.lesson_time; ending:=wall+seg.duration_minutes*interval '1 minute';
        IF (s.cancel_from IS NOT NULL AND ending>s.cancel_from) OR NOT h && tsrange(wall,ending,'[)')
          OR EXISTS(SELECT 1 FROM public.operational_calendar_occurrences o WHERE o.series_id=s.id AND o.original_date=d AND o.is_exception) THEN CONTINUE; END IF;
        result:=result||jsonb_build_array(jsonb_build_object('series_id',s.id,'teacher_person_id',seg.teacher_person_id,
          'wall_start',wall,'duration_minutes',seg.duration_minutes,'location',seg.location,'room',seg.room));
      END LOOP;
    END LOOP;
  END LOOP;
  -- Disjoint intraday holds can overlap the same weekly slot. Reserve it once.
  RETURN coalesce((SELECT jsonb_agg(v ORDER BY v->>'wall_start',v->>'series_id') FROM (SELECT DISTINCT value AS v FROM jsonb_array_elements(result)) q),'[]'::jsonb);
END;
$$;

DO $rename$ BEGIN IF to_regprocedure('public.native_enrollment_inputs(uuid,uuid,text)') IS NOT NULL AND to_regprocedure('public.native_enrollment_inputs_before_freeze(uuid,uuid,text)') IS NULL THEN ALTER FUNCTION public.native_enrollment_inputs(uuid,uuid,text) RENAME TO native_enrollment_inputs_before_freeze; END IF; END $rename$;
CREATE OR REPLACE FUNCTION public.native_enrollment_inputs(p_tenant uuid,p_actor uuid,p_auth_source text)
RETURNS jsonb LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
DECLARE inputs jsonb; policy jsonb;
BEGIN
  -- Retain existing authorization, locks, tenant bounds and input validation.
  inputs:=public.native_enrollment_inputs_before_freeze(p_tenant,p_actor,p_auth_source);
  policy:=(inputs#>>'{school,setup,calendarPolicy,0,values,policy}')::jsonb;
  RETURN inputs||jsonb_build_object('held_slots',public.calendar_freeze_held_slots(p_tenant,
    (policy->>'commitments_reviewed_from')::date,(policy->>'commitments_reviewed_through')::date));
END;
$$;
REVOKE ALL ON FUNCTION public.calendar_freeze_held_slots(uuid,date,date),
  public.native_enrollment_inputs_before_freeze(uuid,uuid,text),public.native_enrollment_inputs(uuid,uuid,text)
  FROM PUBLIC,anon,authenticated,service_role;
COMMIT;