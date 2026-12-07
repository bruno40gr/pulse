BEGIN;

-- UNAPPLIED. Explicit saved onboarding policy only; no default/live conversion.
-- A hold reserves the regular resource pattern, not a fake confirmed lesson.
CREATE OR REPLACE FUNCTION public.calendar_freeze_slot_conflict(
  p_tenant uuid,p_series uuid,p_teacher uuid,p_location text,p_room text,
  p_start timestamp,p_end timestamp,p_zone text)
RETURNS boolean LANGUAGE plpgsql STABLE SET search_path=pg_catalog,public AS $$
DECLARE setup jsonb; choice text; s record; seg record; d date; wall timestamp; ending timestamp;
BEGIN
  IF p_start IS NULL OR p_end IS NULL OR NOT isfinite(p_start) OR NOT isfinite(p_end)
    OR p_end<=p_start OR p_end-p_start>interval '1 day'
    THEN RAISE EXCEPTION 'Finite booking interval required'; END IF;
  SELECT state->'setup' INTO setup FROM public.academy_workspaces WHERE tenant_id=p_tenant;
  IF NOT EXISTS(SELECT 1 FROM public.operational_enrollment_lifecycles l
    WHERE l.tenant_id=p_tenant AND l.holds && tsmultirange(tsrange(p_start,p_end,'[)'))) THEN RETURN false; END IF;
  -- Never guess which policy wins, or silently treat absent policy as release.
  IF jsonb_array_length(setup->'policies') IS DISTINCT FROM 1 THEN RAISE EXCEPTION 'Reviewed freeze slot policy required'; END IF;
  choice:=setup#>>'{policies,0,values,pauseSlot}';
  IF choice IS NULL OR choice NOT IN ('Hold the slot','Release the slot') THEN RAISE EXCEPTION 'Reviewed freeze slot policy required'; END IF;
  IF choice='Release the slot' THEN RETURN false; END IF;
  FOR s IN SELECT cs.*,l.holds,l.ends_on,l.starts_on AS lifecycle_start,
      EXISTS(SELECT 1 FROM public.operational_calendar_recurrences r WHERE r.series_id=cs.id) AS ongoing
    FROM public.operational_calendar_series cs JOIN public.operational_enrollment_lifecycles l
      ON l.tenant_id=cs.tenant_id AND l.enrollment_id=cs.enrollment_id
    WHERE cs.tenant_id=p_tenant AND cs.id IS DISTINCT FROM p_series
      AND l.holds && tsmultirange(tsrange(p_start,p_end,'[)'))
  LOOP
    IF s.timezone IS DISTINCT FROM p_zone THEN RAISE EXCEPTION 'Mixed school timezones require review'; END IF;
    FOR d IN SELECT x::date FROM generate_series(p_start::date::timestamp,p_end::date::timestamp,interval '1 day') x LOOP
      IF d<greatest(s.starts_on,s.lifecycle_start) OR (s.ends_on IS NOT NULL AND d>s.ends_on)
        OR (NOT s.ongoing AND d>s.through_date) THEN CONTINUE; END IF;
      SELECT * INTO seg FROM public.operational_calendar_segments WHERE series_id=s.id AND effective_from<=d ORDER BY effective_from DESC LIMIT 1;
      IF seg.series_id IS NULL OR extract(dow FROM d)::int<>seg.weekday THEN CONTINUE; END IF;
      wall:=d+seg.lesson_time; ending:=wall+seg.duration_minutes*interval '1 minute';
      IF s.cancel_from IS NOT NULL AND ending>s.cancel_from THEN CONTINUE; END IF;
      -- Explicit moved/manual exceptions retain their original correction.
      IF EXISTS(SELECT 1 FROM public.operational_calendar_occurrences o
        WHERE o.series_id=s.id AND o.original_date=d AND o.is_exception) THEN CONTINUE; END IF;
      IF (seg.teacher_person_id=p_teacher OR (seg.location=p_location AND seg.room=p_room)
          OR EXISTS(SELECT 1 FROM public.operational_calendar_series candidate WHERE candidate.id=p_series AND candidate.tenant_id=p_tenant AND candidate.student_id=s.student_id))
        AND s.holds && tsmultirange(tsrange(wall,ending,'[)'))
        AND tsrange(wall,ending,'[)') && tsrange(p_start,p_end,'[)') THEN RETURN true; END IF;
    END LOOP;
  END LOOP;
  RETURN false;
END;
$$;

CREATE OR REPLACE FUNCTION public.validate_calendar_freeze_slots(p_tenant uuid)
RETURNS void LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
DECLARE o record; setup jsonb; policy jsonb; b jsonb; binding record;
  s record; h tsrange; d date; seg record; wall timestamp; ending timestamp; days_checked integer:=0;
BEGIN
  IF NOT EXISTS(SELECT 1 FROM public.operational_enrollment_lifecycles WHERE tenant_id=p_tenant AND holds<>'{}'::tsmultirange) THEN RETURN; END IF;
  SELECT state->'setup' INTO setup FROM public.academy_workspaces WHERE tenant_id=p_tenant;
  IF jsonb_array_length(setup->'policies') IS DISTINCT FROM 1
    OR coalesce(setup#>>'{policies,0,values,pauseSlot}','') NOT IN ('Hold the slot','Release the slot')
    THEN RAISE EXCEPTION 'Reviewed freeze slot policy required'; END IF;
  IF setup#>>'{policies,0,values,pauseSlot}'='Release the slot' THEN RETURN; END IF;
  -- All-held schedules still compete with one another, even with zero lessons.
  -- Bound review work and refuse oversized evidence rather than silently omit it.
  FOR s IN SELECT cs.*,l.holds,l.starts_on AS lifecycle_start,l.ends_on,
      EXISTS(SELECT 1 FROM public.operational_calendar_recurrences r WHERE r.series_id=cs.id) AS ongoing
    FROM public.operational_calendar_series cs JOIN public.operational_enrollment_lifecycles l
      ON l.tenant_id=cs.tenant_id AND l.enrollment_id=cs.enrollment_id
    WHERE cs.tenant_id=p_tenant AND l.holds<>'{}'::tsmultirange
  LOOP
    FOR h IN SELECT x FROM unnest(s.holds) x LOOP
      IF lower_inf(h) OR upper_inf(h) OR NOT isfinite(lower(h)) OR NOT isfinite(upper(h))
        OR upper(h)-lower(h)>interval '3660 days' THEN RAISE EXCEPTION 'Freeze slot review exceeds validation horizon'; END IF;
      FOR d IN SELECT x::date FROM generate_series(greatest(lower(h)::date,s.starts_on,s.lifecycle_start)::timestamp,
        least(upper(h)::date,coalesce(s.ends_on,upper(h)::date),CASE WHEN s.ongoing THEN upper(h)::date ELSE s.through_date END)::timestamp,interval '1 day') x LOOP
        days_checked:=days_checked+1;
        IF days_checked>20000 THEN RAISE EXCEPTION 'Freeze slot review exceeds validation horizon'; END IF;
        SELECT * INTO seg FROM public.operational_calendar_segments WHERE series_id=s.id AND effective_from<=d ORDER BY effective_from DESC LIMIT 1;
        IF seg.series_id IS NULL OR extract(dow FROM d)::int<>seg.weekday THEN CONTINUE; END IF;
        wall:=d+seg.lesson_time; ending:=wall+seg.duration_minutes*interval '1 minute';
        IF (s.cancel_from IS NOT NULL AND ending>s.cancel_from) OR NOT h && tsrange(wall,ending,'[)')
          OR EXISTS(SELECT 1 FROM public.operational_calendar_occurrences x WHERE x.series_id=s.id AND x.original_date=d AND x.is_exception) THEN CONTINUE; END IF;
        IF public.calendar_freeze_slot_conflict(p_tenant,s.id,seg.teacher_person_id,seg.location,seg.room,wall,ending,s.timezone)
          THEN RAISE EXCEPTION 'Frozen regular slots overlap'; END IF;
      END LOOP;
    END LOOP;
  END LOOP;
  FOR o IN SELECT x.*,cs.timezone FROM public.operational_calendar_occurrences x
    JOIN public.operational_calendar_series cs ON cs.id=x.series_id AND cs.tenant_id=x.tenant_id
    WHERE x.tenant_id=p_tenant AND x.status='confirmed'
  LOOP
    IF public.calendar_freeze_slot_conflict(p_tenant,o.series_id,o.teacher_person_id,o.location,o.room,o.wall_start,o.wall_start+o.duration_minutes*interval '1 minute',o.timezone)
      THEN RAISE EXCEPTION 'Booking conflicts with a frozen regular slot'; END IF;
  END LOOP;
  FOR o IN SELECT a.*,x.date FROM public.operational_admin_assignments a
    JOIN public.operational_admin_occurrences x ON x.assignment_id=a.id AND x.tenant_id=a.tenant_id
    WHERE a.tenant_id=p_tenant AND x.status='confirmed'
  LOOP
    SELECT * INTO binding FROM public.operational_resource_bindings WHERE tenant_id=p_tenant AND location_id=o.location_id AND room_id=o.room_id;
    IF public.calendar_freeze_slot_conflict(p_tenant,NULL,o.person_id,binding.calendar_location,binding.calendar_room,o.date+o.starts_at,o.date+o.starts_at+o.duration_minutes*interval '1 minute',setup#>>'{school,0,values,timezone}')
      THEN RAISE EXCEPTION 'Admin conflicts with a frozen regular slot'; END IF;
  END LOOP;
  policy:=(setup#>>'{calendarPolicy,0,values,policy}')::jsonb;
  FOR b IN SELECT x FROM jsonb_array_elements(policy->'blocks') x LOOP
    IF NOT isfinite((b->>'start')::timestamp) OR NOT isfinite((b->>'end')::timestamp)
      OR (b->>'end')::timestamp-(b->>'start')::timestamp>interval '3660 days'
      THEN RAISE EXCEPTION 'Freeze slot review exceeds validation horizon'; END IF;
    -- External blocks may span many days; check one day at a time.
    FOR o IN SELECT greatest(x,(b->>'start')::timestamp) AS start_at,least(x+interval '1 day',(b->>'end')::timestamp) AS end_at
      FROM generate_series(date_trunc('day',(b->>'start')::timestamp),(b->>'end')::timestamp,interval '1 day') x
    LOOP
      IF o.start_at>=o.end_at THEN CONTINUE; END IF;
      SELECT * INTO binding FROM public.operational_resource_bindings WHERE tenant_id=p_tenant AND location_id=b->>'location_id' AND room_id=b->>'room_id';
      IF public.calendar_freeze_slot_conflict(p_tenant,NULL,nullif(b->>'teacher_person_id','')::uuid,binding.calendar_location,binding.calendar_room,o.start_at,o.end_at,setup#>>'{school,0,values,timezone}')
        THEN RAISE EXCEPTION 'External reservation conflicts with a frozen regular slot'; END IF;
    END LOOP;
  END LOOP;
END;
$$;

-- Existing writers serialize through the shared calendar/workspace locks.
-- All ordinary, recurring, Admin and settings validation paths call this wrapper.
DO $rename$ BEGIN IF to_regprocedure('public.validate_operational_admin(uuid)') IS NOT NULL AND to_regprocedure('public.validate_operational_admin_before_freeze(uuid)') IS NULL THEN ALTER FUNCTION public.validate_operational_admin(uuid) RENAME TO validate_operational_admin_before_freeze; END IF; END $rename$;
CREATE OR REPLACE FUNCTION public.validate_operational_admin(p_tenant uuid)
RETURNS void LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN
  PERFORM public.validate_operational_admin_before_freeze(p_tenant);
  PERFORM public.validate_calendar_freeze_slots(p_tenant);
END;
$$;
REVOKE ALL ON FUNCTION public.calendar_freeze_slot_conflict(uuid,uuid,uuid,text,text,timestamp,timestamp,text),
  public.validate_calendar_freeze_slots(uuid),public.validate_operational_admin(uuid),public.validate_operational_admin_before_freeze(uuid)
  FROM PUBLIC,anon,authenticated,service_role;

-- Preserve the generator's bounded failure vocabulary for this new conflict.
DO $$
DECLARE definition text; needle text;
BEGIN
  definition:=pg_get_functiondef('public.materialize_calendar_recurrence(uuid,uuid,date)'::regprocedure);
  needle:='WHEN ''Calendar resource overlap'' THEN ''conflict''';
  IF (length(definition)-length(replace(definition,needle,'')))/length(needle)<>1
    THEN RAISE EXCEPTION 'Unexpected recurrence conflict classifier'; END IF;
  EXECUTE replace(definition,needle,needle||E'\n      WHEN ''Booking conflicts with a frozen regular slot'' THEN ''conflict''');
END;
$$;
COMMIT;