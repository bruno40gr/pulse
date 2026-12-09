BEGIN;

-- A single event owns its sessions and roster. Room reservations are independent
-- of instructor assignments, including events that will be staffed later.
CREATE TABLE public.operational_event_sessions (
  tenant_id uuid NOT NULL,
  event_id uuid NOT NULL,
  id text NOT NULL CHECK (length(trim(id)) BETWEEN 1 AND 200),
  name text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 200),
  capacity integer NOT NULL CHECK (capacity BETWEEN 1 AND 5000),
  PRIMARY KEY (tenant_id,event_id,id),
  FOREIGN KEY (tenant_id,event_id) REFERENCES public.operational_events(tenant_id,id)
);
CREATE TABLE public.operational_event_session_rooms (
  tenant_id uuid NOT NULL,
  event_id uuid NOT NULL,
  session_id text NOT NULL,
  room_id text NOT NULL CHECK (length(trim(room_id)) BETWEEN 1 AND 200),
  PRIMARY KEY (tenant_id,event_id,session_id,room_id),
  FOREIGN KEY (tenant_id,event_id,session_id) REFERENCES public.operational_event_sessions(tenant_id,event_id,id)
);
ALTER TABLE public.operational_event_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.operational_event_session_rooms ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.operational_event_sessions,public.operational_event_session_rooms FROM PUBLIC,anon,authenticated,service_role;

ALTER TABLE public.operational_event_drafts ADD COLUMN booked_event_id uuid,
  ADD FOREIGN KEY (tenant_id,booked_event_id) REFERENCES public.operational_events(tenant_id,id),
  ADD CHECK (booked_event_id IS NULL OR booked_event_id=id);

-- Every distinct reserved room/date, including pre-session bookings. Shared
-- rooms between simultaneous sessions reserve the room once for the event.
CREATE VIEW public.operational_event_room_slots AS
  SELECT e.id,e.tenant_id,e.location_id,r.room_id,e.starts_at,e.duration_minutes,o.date
  FROM public.operational_events e
  JOIN public.operational_event_occurrences o ON o.tenant_id=e.tenant_id AND o.event_id=e.id
  CROSS JOIN LATERAL (
    SELECT sr.room_id FROM public.operational_event_session_rooms sr WHERE sr.tenant_id=e.tenant_id AND sr.event_id=e.id
    UNION SELECT e.room_id WHERE NOT EXISTS (SELECT 1 FROM public.operational_event_sessions s WHERE s.tenant_id=e.tenant_id AND s.event_id=e.id)
  ) r
  WHERE e.status='scheduled' AND o.status='scheduled';
REVOKE ALL ON public.operational_event_room_slots FROM PUBLIC,anon,authenticated,service_role;

-- Extend the installed authority; retain closure/freeze/lesson/duty checks.
DO $$
DECLARE definition text:=pg_get_functiondef('public.validate_operational_event_rooms(uuid,uuid)'::regprocedure);
  old_slots text:=$old$SELECT e.*,o.date FROM public.operational_events e JOIN public.operational_event_occurrences o ON o.tenant_id=e.tenant_id AND o.event_id=e.id
    WHERE e.tenant_id=p_tenant AND o.status='scheduled' AND e.status='scheduled' AND (p_event IS NULL OR e.id=p_event)$old$;
  old_conflicts text:=$old$SELECT 1 FROM public.operational_events e JOIN public.operational_event_occurrences o ON o.tenant_id=e.tenant_id AND o.event_id=e.id
      WHERE e.tenant_id=p_tenant AND e.id<>slot.id AND e.status='scheduled' AND o.status='scheduled' AND o.date=slot.date$old$;
BEGIN
  IF strpos(definition,old_slots)=0 OR strpos(definition,old_conflicts)=0 THEN RAISE EXCEPTION 'Unexpected event room validator predecessor'; END IF;
  definition:=replace(definition,old_slots,'SELECT e.* FROM public.operational_event_room_slots e WHERE e.tenant_id=p_tenant AND (p_event IS NULL OR e.id=p_event)');
  definition:=replace(definition,old_conflicts,'SELECT 1 FROM public.operational_event_room_slots e WHERE e.tenant_id=p_tenant AND e.id<>slot.id AND e.date=slot.date');
  definition:=replace(definition,'tsrange(o.date+e.starts_at,o.date+e.starts_at+e.duration_minutes','tsrange(e.date+e.starts_at,e.date+e.starts_at+e.duration_minutes');
  EXECUTE definition;
END;
$$;

-- A booked configuration cannot remain an editable unbooked draft.
DO $$
DECLARE definition text:=pg_get_functiondef('public.manage_operational_event_draft(uuid,uuid,text,uuid,jsonb,bigint)'::regprocedure);
BEGIN
  IF strpos(definition,'IF coalesce(previous.revision,0)<>p_revision THEN')=0 THEN RAISE EXCEPTION 'Unexpected event draft predecessor'; END IF;
  definition:=replace(definition,'WHERE d.tenant_id=p_tenant)', 'WHERE d.tenant_id=p_tenant AND d.booked_event_id IS NULL)');
  definition:=replace(definition,'IF coalesce(previous.revision,0)<>p_revision THEN',
    'IF previous.booked_event_id IS NOT NULL THEN RAISE EXCEPTION USING ERRCODE=''P0003'',MESSAGE=''Event already booked''; END IF; IF coalesce(previous.revision,0)<>p_revision THEN');
  EXECUTE definition;
END;
$$;

CREATE FUNCTION public.book_operational_event_draft(p_tenant uuid,p_actor uuid,p_auth_source text,
  p_id uuid,p_state jsonb,p_revision bigint)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE setup jsonb; saved_type jsonb; location jsonb; activity jsonb; room_name text; selected_room jsonb;
  previous public.operational_event_drafts; saved jsonb; event public.operational_events;
  first_date date; last_date date; offered date[]; starting time; finishing time; duration integer;
  room_names jsonb; teacher jsonb; instructor uuid; total_capacity integer; session_capacity integer;
  names text[]:=ARRAY['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
BEGIN
  PERFORM public.lock_operational_event_schedule(p_tenant,p_actor,p_auth_source);
  PERFORM pg_advisory_xact_lock(hashtextextended(p_tenant::text||':'||p_id::text,0));
  SELECT * INTO previous FROM public.operational_event_drafts WHERE tenant_id=p_tenant AND id=p_id FOR UPDATE;
  IF previous.booked_event_id IS NOT NULL THEN
    -- Retrying an identical completion after a lost response is harmless. Any
    -- other attempt must reopen the authoritative record rather than overwrite.
    IF previous.revision=p_revision+1 AND previous.state=p_state THEN
      SELECT * INTO event FROM public.operational_events WHERE tenant_id=p_tenant AND id=p_id;
      RETURN jsonb_build_object('event',to_jsonb(event)-'tenant_id','revision',previous.revision);
    END IF;
    RAISE EXCEPTION USING ERRCODE='P0003',MESSAGE='Event already booked';
  END IF;
  IF p_revision IS NULL OR p_revision<0 OR coalesce(previous.revision,0)<>p_revision THEN
    RAISE EXCEPTION USING ERRCODE='P0003',MESSAGE='Draft changed; reopen before booking';
  END IF;
  IF p_state IS NULL OR jsonb_typeof(p_state)<>'object' OR p_state->>'id' IS DISTINCT FROM p_id::text
    OR p_state->'published' IS DISTINCT FROM 'false'::jsonb OR octet_length(p_state::text)>8000000
    OR length(trim(coalesce(p_state->>'name',''))) NOT BETWEEN 1 AND 200
    OR jsonb_typeof(p_state->'activities') IS DISTINCT FROM 'array'
  THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Invalid event configuration'; END IF;
  IF jsonb_array_length(p_state->'activities') NOT BETWEEN 1 AND 100
    OR EXISTS (SELECT 1 FROM jsonb_array_elements(p_state->'activities') a GROUP BY a->>'id' HAVING count(*)>1)
  THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Choose distinct event sessions'; END IF;
  SELECT state->'setup' INTO setup FROM public.academy_workspaces WHERE tenant_id=p_tenant;
  SELECT t->'values' INTO STRICT saved_type FROM jsonb_array_elements(setup->'eventTypes') t
    WHERE t->>'id'=p_state->>'typeId' AND t#>>'{values,enabled}'='Yes';
  SELECT l INTO STRICT location FROM jsonb_array_elements(setup->'locations') l WHERE l#>>'{values,name}'=p_state->>'location';
  IF nullif(trim(saved_type->>'name'),'') IS NULL OR (saved_type->>'requiresStaff'='Yes' AND coalesce(saved_type->>'minimumStaff','') !~ '^[1-9][0-9]{0,2}$')
  THEN RAISE EXCEPTION USING ERRCODE='P0004',MESSAGE='Review the configured event type'; END IF;
  IF coalesce(p_state->>'start','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' OR coalesce(p_state->>'end','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
    OR coalesce(p_state#>>'{dailySchedule,from}','') !~ '^([01][0-9]|2[0-3]):(00|30)$'
    OR coalesce(p_state#>>'{dailySchedule,to}','') !~ '^([01][0-9]|2[0-3]):(00|30)$'
    OR jsonb_typeof(p_state#>'{dailySchedule,days}') IS DISTINCT FROM 'array'
  THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Choose event dates and Calendar times'; END IF;
  first_date:=(p_state->>'start')::date; last_date:=(p_state->>'end')::date;
  starting:=(p_state#>>'{dailySchedule,from}')::time; finishing:=(p_state#>>'{dailySchedule,to}')::time;
  duration:=extract(epoch FROM finishing-starting)::int/60;
  IF last_date NOT BETWEEN first_date AND first_date+364 OR starting<time '06:00' OR finishing>time '22:00' OR duration NOT BETWEEN 30 AND 960
    OR EXISTS (SELECT 1 FROM jsonb_array_elements_text(p_state#>'{dailySchedule,days}') d WHERE NOT d=ANY(names))
    OR EXISTS (SELECT 1 FROM jsonb_array_elements_text(p_state#>'{dailySchedule,days}') d GROUP BY d HAVING count(*)>1)
  THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Choose valid schedule weekdays and Calendar times'; END IF;
  SELECT array_agg(d::date ORDER BY d) INTO offered FROM generate_series(first_date::timestamp,last_date::timestamp,interval '1 day') d
    WHERE p_state#>'{dailySchedule,days}' ? names[extract(dow FROM d)::int+1];
  IF coalesce(cardinality(offered),0)=0 OR (p_state->>'scheduleMode'='single' AND
    (first_date<>last_date OR jsonb_array_length(p_state#>'{dailySchedule,days}')<>1))
  THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Choose at least one offered date'; END IF;

  -- Whole-event enrollment requires a place in every simultaneous session.
  -- Session-specific enrollment will use each saved session capacity separately.
  SELECT min((a->>'capacity')::int) INTO total_capacity FROM jsonb_array_elements(p_state->'activities') a;
  INSERT INTO public.operational_events(id,tenant_id,name,event_type_id,event_type_name,location_id,room_id,
    starts_on,through_date,starts_at,duration_minutes,capacity,notes,minimum_staff)
  VALUES(p_id,p_tenant,trim(p_state->>'name'),p_state->>'typeId',saved_type->>'name',location->>'id','',
    first_date,last_date,starting,duration,total_capacity,left(coalesce(p_state->>'description',''),2000),
    CASE WHEN saved_type->>'requiresStaff'='Yes' THEN (saved_type->>'minimumStaff')::int ELSE 0 END);
  INSERT INTO public.operational_event_occurrences(tenant_id,event_id,date) SELECT p_tenant,p_id,d FROM unnest(offered) d;
  FOR activity IN SELECT a FROM jsonb_array_elements(p_state->'activities') a LOOP
    IF length(trim(coalesce(activity->>'id',''))) NOT BETWEEN 1 AND 200 OR length(trim(coalesce(activity->>'name',''))) NOT BETWEEN 1 AND 200
      OR jsonb_typeof(activity->'capacity') IS DISTINCT FROM 'number' OR coalesce(activity->>'capacity','') !~ '^[1-9][0-9]{0,3}$'
      OR nullif(trim(activity->>'schedule'),'') IS NOT NULL
    THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Review session name, capacity and schedule'; END IF;
    session_capacity:=(activity->>'capacity')::int;
    INSERT INTO public.operational_event_sessions(tenant_id,event_id,id,name,capacity)
    VALUES(p_tenant,p_id,activity->>'id',trim(activity->>'name'),session_capacity);
    room_names:=CASE WHEN activity->'multipleRooms'='true'::jsonb AND jsonb_array_length(coalesce(activity->'rooms','[]'))>0
      THEN activity->'rooms' ELSE jsonb_build_array(activity->>'room') END;
    IF jsonb_array_length(room_names) NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Choose session rooms'; END IF;
    FOR room_name IN SELECT jsonb_array_elements_text(room_names) LOOP
      SELECT r INTO STRICT selected_room FROM jsonb_array_elements(location->'rooms') r WHERE r->>'name'=room_name AND nullif(trim(room_name),'') IS NOT NULL;
      INSERT INTO public.operational_event_session_rooms(tenant_id,event_id,session_id,room_id) VALUES(p_tenant,p_id,activity->>'id',selected_room->>'id');
    END LOOP;
  END LOOP;
  UPDATE public.operational_events SET room_id=(SELECT min(room_id) FROM public.operational_event_session_rooms WHERE tenant_id=p_tenant AND event_id=p_id)
    WHERE tenant_id=p_tenant AND id=p_id;
  PERFORM public.validate_operational_event_rooms(p_tenant,p_id);
  FOR activity IN SELECT a FROM jsonb_array_elements(p_state->'activities') a WHERE nullif(a->>'teacher','') IS NOT NULL LOOP
    SELECT t INTO STRICT teacher FROM jsonb_array_elements(setup->'teachers') t WHERE t#>>'{values,name}'=activity->>'teacher';
    instructor:=(teacher->>'id')::uuid;
    -- The existing staffing authority validates active school membership,
    -- availability, lessons/duties and all selected event occurrences.
    IF NOT EXISTS (SELECT 1 FROM public.operational_admin_assignments a WHERE a.tenant_id=p_tenant AND a.event_id=p_id AND a.person_id=instructor) THEN
      PERFORM public.manage_operational_event_staffing(p_tenant,p_actor,p_auth_source,p_id,instructor,
        (SELECT staffing_revision FROM public.operational_events WHERE tenant_id=p_tenant AND id=p_id),'assign');
    END IF;
  END LOOP;
  saved:=public.manage_operational_event_draft(p_tenant,p_actor,p_auth_source,p_id,p_state,p_revision);
  UPDATE public.operational_event_drafts SET booked_event_id=p_id WHERE tenant_id=p_tenant AND id=p_id;
  SELECT * INTO event FROM public.operational_events WHERE tenant_id=p_tenant AND id=p_id;
  INSERT INTO public.operational_event_changes(tenant_id,event_id,actor_membership_id,auth_source,reason,after_image)
  VALUES(p_tenant,p_id,p_actor,p_auth_source,'Event booked from complete editor',to_jsonb(event));
  RETURN jsonb_build_object('event',to_jsonb(event)-'tenant_id','revision',(saved->>'revision')::bigint);
EXCEPTION WHEN no_data_found OR too_many_rows THEN
  IF SQLERRM IN ('query returned no rows','query returned more than one row') THEN
    RAISE EXCEPTION USING ERRCODE='P0004',MESSAGE='Choose unique configured event, location, room and staff selections';
  END IF;
  RAISE;
END;
$$;
REVOKE ALL ON FUNCTION public.book_operational_event_draft(uuid,uuid,text,uuid,jsonb,bigint) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.book_operational_event_draft(uuid,uuid,text,uuid,jsonb,bigint) TO service_role;
COMMIT;