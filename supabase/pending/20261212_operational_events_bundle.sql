-- Operational events: tables, sessions, participants and attendance.
-- Run once in the ODEON MAIN SQL editor when the CLI path is unavailable.
-- One transaction: if any statement fails, nothing is applied.
begin;

-- ===== 202612090008_operational_event_drafts =====
-- Drafts retain the existing editor's complete configuration. They do not reserve
-- rooms, enroll participants, publish pages, create invoices or collect payments.
CREATE TABLE public.operational_event_drafts (
  tenant_id uuid NOT NULL REFERENCES public.tenants(id),
  id uuid NOT NULL,
  revision bigint NOT NULL CHECK (revision >= 1),
  state jsonb NOT NULL CHECK (jsonb_typeof(state)='object' AND octet_length(state::text)<=8000000),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid NOT NULL REFERENCES public.tenant_memberships(id),
  PRIMARY KEY (tenant_id,id),
  CHECK (state->>'id'=id::text AND state->'published'='false'::jsonb)
);
CREATE TABLE public.operational_event_draft_changes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  draft_id uuid NOT NULL,
  revision bigint NOT NULL,
  actor_membership_id uuid NOT NULL REFERENCES public.tenant_memberships(id),
  auth_source text NOT NULL CHECK (auth_source IN ('supabase','legacy')),
  changed_at timestamptz NOT NULL DEFAULT now(),
  before_image jsonb,
  after_image jsonb NOT NULL,
  FOREIGN KEY (tenant_id,draft_id) REFERENCES public.operational_event_drafts(tenant_id,id)
);
ALTER TABLE public.operational_event_drafts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.operational_event_draft_changes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.operational_event_drafts,public.operational_event_draft_changes FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.manage_operational_event_draft(p_tenant uuid,p_actor uuid,p_auth_source text,
  p_id uuid DEFAULT NULL,p_state jsonb DEFAULT NULL,p_revision bigint DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE previous public.operational_event_drafts; saved public.operational_event_drafts;
BEGIN
  PERFORM public.operational_enrollment_member(p_tenant,p_actor,p_auth_source);
  IF NOT EXISTS (SELECT 1 FROM public.tenant_memberships m JOIN public.roles r ON r.id=m.role_id AND r.tenant_id=m.tenant_id
    WHERE m.tenant_id=p_tenant AND m.id=p_actor AND (r.key='owner' OR EXISTS (
      SELECT 1 FROM public.role_permissions rp JOIN public.permissions p ON p.id=rp.permission_id
      WHERE rp.role_id=r.id AND p.key='scheduling.manage')))
  THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='Scheduling permission required'; END IF;
  IF p_state IS NULL THEN
    IF p_id IS NULL THEN
      RETURN jsonb_build_object('drafts',coalesce((SELECT jsonb_agg(jsonb_build_object(
        'id',d.id,'name',d.state->>'name','revision',d.revision,'updated_at',d.updated_at,'workflow',d.state->'workflow') ORDER BY d.updated_at DESC,d.id)
        FROM public.operational_event_drafts d WHERE d.tenant_id=p_tenant),'[]'::jsonb));
    END IF;
    SELECT * INTO saved FROM public.operational_event_drafts WHERE tenant_id=p_tenant AND id=p_id;
    IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='P0002',MESSAGE='Draft unavailable'; END IF;
    RETURN to_jsonb(saved)-'tenant_id'-'updated_by';
  END IF;
  IF p_id IS NULL OR p_revision IS NULL OR p_revision<0 OR jsonb_typeof(p_state)<>'object'
    OR p_state->>'id' IS DISTINCT FROM p_id::text OR p_state->'published' IS DISTINCT FROM 'false'::jsonb
    OR octet_length(p_state::text)>8000000
  THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Invalid event draft'; END IF;
  -- Serialize first saves too; no last-writer-wins creation race.
  PERFORM pg_advisory_xact_lock(hashtextextended(p_tenant::text||':'||p_id::text,0));
  SELECT * INTO previous FROM public.operational_event_drafts WHERE tenant_id=p_tenant AND id=p_id FOR UPDATE;
  IF coalesce(previous.revision,0)<>p_revision THEN
    RAISE EXCEPTION USING ERRCODE='P0003',MESSAGE='Draft changed; reopen before saving';
  END IF;
  INSERT INTO public.operational_event_drafts(tenant_id,id,revision,state,updated_by)
    VALUES(p_tenant,p_id,p_revision+1,p_state,p_actor)
    ON CONFLICT (tenant_id,id) DO UPDATE SET revision=EXCLUDED.revision,state=EXCLUDED.state,updated_by=p_actor,updated_at=now()
    RETURNING * INTO saved;
  INSERT INTO public.operational_event_draft_changes(tenant_id,draft_id,revision,actor_membership_id,auth_source,before_image,after_image)
    VALUES(p_tenant,p_id,saved.revision,p_actor,p_auth_source,previous.state,saved.state);
  RETURN to_jsonb(saved)-'tenant_id'-'updated_by';
END;
$$;
REVOKE ALL ON FUNCTION public.manage_operational_event_draft(uuid,uuid,text,uuid,jsonb,bigint) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.manage_operational_event_draft(uuid,uuid,text,uuid,jsonb,bigint) TO service_role;

-- ===== 202612090009_operational_event_sessions =====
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

-- ===== 202612090010_operational_event_participant_actions =====
-- Empty room selections explicitly mean assignment later. Selected rooms retain
-- the existing transaction-wide conflict validation and rollback behavior.
DO $$
DECLARE definition text:=pg_get_functiondef('public.book_operational_event_draft(uuid,uuid,text,uuid,jsonb,bigint)'::regprocedure);
BEGIN
  IF strpos(definition,'FOR room_name IN SELECT jsonb_array_elements_text(room_names) LOOP')=0 THEN
    RAISE EXCEPTION 'Unexpected event booking predecessor';
  END IF;
  definition:=replace(definition,'FOR room_name IN SELECT jsonb_array_elements_text(room_names) LOOP',
    'FOR room_name IN SELECT value FROM jsonb_array_elements_text(room_names) WHERE value<>'''' LOOP');
  definition:=replace(definition,'SET room_id=(SELECT min(room_id) FROM public.operational_event_session_rooms WHERE tenant_id=p_tenant AND event_id=p_id)',
    'SET room_id=coalesce((SELECT min(room_id) FROM public.operational_event_session_rooms WHERE tenant_id=p_tenant AND event_id=p_id),'''')');
  EXECUTE definition;
END;
$$;

-- Extend the existing roster transaction, keeping its access, locking and
-- capacity authority. Removal affects the registration only, never the person.
DO $$
DECLARE definition text:=pg_get_functiondef('public.operational_event_roster(uuid,uuid,text,uuid,uuid,text)'::regprocedure);
  marker text:='  SELECT coalesce(jsonb_agg(';
  removed text:=$body$
    IF p_status='removed' THEN
      DELETE FROM public.operational_event_students
      WHERE tenant_id=p_tenant AND event_id=p_event AND student_id=p_student;
      RETURN public.operational_event_roster(p_tenant,p_actor,p_auth_source,p_event);
    END IF;
$body$;
  opportunity text:=$body$
  IF p_student IS NOT NULL AND p_status IN ('prospect','interested') THEN
    -- One open opportunity per person/event, independent of lesson enrollment
    -- and unrelated open inquiries. The event row lock serializes retries.
    IF NOT EXISTS (SELECT 1 FROM public.lead_intakes l JOIN public.students s
      ON s.tenant_id=l.tenant_id AND s.person_id=l.person_id
      WHERE s.tenant_id=p_tenant AND s.id=p_student
        AND l.payload->>'event_id'=p_event::text
        AND l.status NOT IN ('won','lost','ghosted_us','ghosted','spam')) THEN
      INSERT INTO public.lead_intakes(tenant_id,person_id,contact_id,intake_type,source_system,source_form,service_label,payload)
      SELECT p_tenant,p.id,NULL,'service_inquiry','pulse-manual','contact-event-opportunity',v_event.name,
        jsonb_build_object('student_name',trim(concat_ws(' ',p.first_name,p.last_name)),
          'service_type','event','event_id',p_event,'event_name',v_event.name,'opportunity_origin','staff_initiated')
      FROM public.students s JOIN public.people p ON p.tenant_id=s.tenant_id AND p.id=s.person_id
      WHERE s.tenant_id=p_tenant AND s.id=p_student;
      IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='P0002',MESSAGE='Student identity unavailable'; END IF;
    END IF;
  END IF;
$body$;
BEGIN
  IF strpos(definition,marker)=0 OR strpos(definition,'    SELECT status INTO v_previous')=0 THEN
    RAISE EXCEPTION 'Unexpected event roster predecessor';
  END IF;
  definition:=replace(definition,'''waitlisted'', ''confirmed'') THEN','''waitlisted'', ''confirmed'', ''removed'') THEN');
  definition:=replace(definition,'    SELECT status INTO v_previous',removed||'    SELECT status INTO v_previous');
  EXECUTE replace(definition,marker,opportunity||marker);
END;
$$;

-- ===== 202612090011_operational_event_editing =====
-- Reuse the installed booking authority, including its room, date and teacher
-- checks. Only a booked configuration at the expected revision may be replaced.
DO $$
DECLARE definition text:=pg_get_functiondef('public.book_operational_event_draft(uuid,uuid,text,uuid,jsonb,bigint)'::regprocedure);
  first_marker text:='  IF previous.booked_event_id IS NOT NULL THEN';
  last_marker text:='  IF p_revision IS NULL';
  save_marker text:='  saved:=public.manage_operational_event_draft(p_tenant,p_actor,p_auth_source,p_id,p_state,p_revision);';
  marker text;
BEGIN
  -- Every replacement is mandatory and unique. A changed predecessor must stop
  -- installation rather than silently omit capacity, staffing or audit safety.
  FOREACH marker IN ARRAY ARRAY[
    'FUNCTION public.book_operational_event_draft(',first_marker,last_marker,save_marker,
    '  INSERT INTO public.operational_events(id,tenant_id,name,event_type_id,event_type_name,location_id,room_id,',
    'CASE WHEN saved_type->>''requiresStaff''=''Yes'' THEN (saved_type->>''minimumStaff'')::int ELSE 0 END);',
    '  FOR activity IN SELECT a FROM jsonb_array_elements(p_state->''activities'') a WHERE nullif(a->>''teacher'','''') IS NOT NULL LOOP',
    '''Event booked from complete editor'',to_jsonb(event)',
    'FOR room_name IN SELECT value FROM jsonb_array_elements_text(room_names) WHERE value<>'''' LOOP',
    'SET room_id=coalesce((SELECT min(room_id) FROM public.operational_event_session_rooms WHERE tenant_id=p_tenant AND event_id=p_id),'''')'
  ] LOOP
    IF (length(definition)-length(replace(definition,marker,'')))/length(marker)<>1 THEN
      RAISE EXCEPTION 'Unexpected event booking predecessor: required fragment missing or repeated';
    END IF;
  END LOOP;
  IF strpos(definition,first_marker)>=strpos(definition,last_marker) THEN
    RAISE EXCEPTION 'Unexpected event booking predecessor: invalid marker order';
  END IF;
  definition:=replace(definition,'FUNCTION public.book_operational_event_draft(', 'FUNCTION public.update_operational_event_configuration(');
  definition:=substr(definition,1,strpos(definition,first_marker)-1)||$body$
  IF previous.booked_event_id IS DISTINCT FROM p_id THEN
    RAISE EXCEPTION USING ERRCODE='P0002',MESSAGE='Saved event configuration unavailable';
  END IF;
  SELECT * INTO event FROM public.operational_events WHERE tenant_id=p_tenant AND id=p_id FOR UPDATE;
  IF event.status IS DISTINCT FROM 'scheduled' THEN
    RAISE EXCEPTION USING ERRCODE='P0003',MESSAGE='Event is no longer scheduled';
  END IF;
$body$||substr(definition,strpos(definition,last_marker));
  definition:=replace(definition,'  INSERT INTO public.operational_events(id,tenant_id,name,event_type_id,event_type_name,location_id,room_id,', $body$
  IF total_capacity < (SELECT count(*) FROM public.operational_event_students WHERE tenant_id=p_tenant AND event_id=p_id AND status='confirmed') THEN
    RAISE EXCEPTION USING ERRCODE='P0004',MESSAGE='Capacity cannot be lower than the confirmed participant count.';
  END IF;
  DELETE FROM public.operational_event_session_rooms WHERE tenant_id=p_tenant AND event_id=p_id;
  DELETE FROM public.operational_event_sessions WHERE tenant_id=p_tenant AND event_id=p_id;
  DELETE FROM public.operational_event_occurrences WHERE tenant_id=p_tenant AND event_id=p_id;
  INSERT INTO public.operational_events(id,tenant_id,name,event_type_id,event_type_name,location_id,room_id,
$body$);
  definition:=replace(definition, 'CASE WHEN saved_type->>''requiresStaff''=''Yes'' THEN (saved_type->>''minimumStaff'')::int ELSE 0 END);', $body$
    CASE WHEN saved_type->>'requiresStaff'='Yes' THEN (saved_type->>'minimumStaff')::int ELSE 0 END)
  ON CONFLICT (id) DO UPDATE SET name=excluded.name,event_type_id=excluded.event_type_id,event_type_name=excluded.event_type_name,
    location_id=excluded.location_id,room_id=excluded.room_id,starts_on=excluded.starts_on,through_date=excluded.through_date,
    starts_at=excluded.starts_at,duration_minutes=excluded.duration_minutes,capacity=excluded.capacity,notes=excluded.notes,
    revision=operational_events.revision+1;
$body$);
  -- Staffing managed separately remains assigned. Move its occurrences with the
  -- event and revalidate every active assignment before committing anything.
  definition:=replace(definition,'  FOR activity IN SELECT a FROM jsonb_array_elements(p_state->''activities'') a WHERE nullif(a->>''teacher'','''') IS NOT NULL LOOP', $body$
  FOR teacher IN SELECT jsonb_build_object('id',a.id,'before',public.operational_admin_image(p_tenant,a.id))
    FROM public.operational_admin_assignments a WHERE a.tenant_id=p_tenant AND a.event_id=p_id
      AND EXISTS (SELECT 1 FROM public.operational_admin_occurrences o WHERE o.tenant_id=p_tenant AND o.assignment_id=a.id AND o.status='confirmed') LOOP
    UPDATE public.operational_admin_assignments SET location_id=location->>'id',responsibility_id=p_state->>'typeId',
      responsibility_name=p_state->>'name',starts_on=first_date,through_date=last_date,starts_at=starting,
      duration_minutes=duration,revision=revision+1 WHERE tenant_id=p_tenant AND id=(teacher->>'id')::uuid;
    DELETE FROM public.operational_admin_occurrences WHERE tenant_id=p_tenant AND assignment_id=(teacher->>'id')::uuid;
    INSERT INTO public.operational_admin_occurrences(tenant_id,assignment_id,date)
      SELECT p_tenant,(teacher->>'id')::uuid,d FROM unnest(offered) d;
    INSERT INTO public.operational_admin_changes(tenant_id,assignment_id,actor_membership_id,auth_source,reason,before_image,after_image)
      VALUES(p_tenant,(teacher->>'id')::uuid,p_actor,p_auth_source,'Updated event schedule',teacher->'before',public.operational_admin_image(p_tenant,(teacher->>'id')::uuid));
  END LOOP;
  PERFORM public.validate_operational_admin(p_tenant);
  UPDATE public.operational_events SET staffing_revision=staffing_revision+1 WHERE tenant_id=p_tenant AND id=p_id;
  FOR activity IN SELECT a FROM jsonb_array_elements(p_state->'activities') a WHERE nullif(a->>'teacher','') IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(previous.state->'activities') old WHERE old->>'teacher'=a->>'teacher') LOOP
$body$);
  definition:=replace(definition,save_marker,$body$
  UPDATE public.operational_event_drafts SET state=p_state,revision=revision+1,updated_at=now(),updated_by=p_actor
    WHERE tenant_id=p_tenant AND id=p_id;
  INSERT INTO public.operational_event_draft_changes(tenant_id,draft_id,revision,actor_membership_id,auth_source,before_image,after_image)
    VALUES(p_tenant,p_id,p_revision+1,p_actor,p_auth_source,previous.state,p_state);
  saved:=jsonb_build_object('revision',p_revision+1);
$body$);
  definition:=replace(definition,'''Event booked from complete editor'',to_jsonb(event)',
    '''Updated saved event configuration'',to_jsonb(event)');
  EXECUTE definition;
END;
$$;
REVOKE ALL ON FUNCTION public.update_operational_event_configuration(uuid,uuid,text,uuid,jsonb,bigint) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.update_operational_event_configuration(uuid,uuid,text,uuid,jsonb,bigint) TO service_role;

-- Exercise the exact writer in a subtransaction and always roll it back. This
-- check leaves no draft, audit, staffing or reservation writes behind.
CREATE OR REPLACE FUNCTION public.check_operational_event_configuration(p_tenant uuid,p_actor uuid,p_auth_source text,
  p_id uuid,p_state jsonb,p_revision bigint,p_editing boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
  BEGIN
    IF p_editing THEN
      PERFORM public.update_operational_event_configuration(p_tenant,p_actor,p_auth_source,p_id,p_state,p_revision);
    ELSE
      PERFORM public.book_operational_event_draft(p_tenant,p_actor,p_auth_source,p_id,p_state,p_revision);
    END IF;
    RAISE EXCEPTION USING ERRCODE='P0099',MESSAGE='Rollback availability check';
  EXCEPTION WHEN SQLSTATE 'P0099' THEN RETURN jsonb_build_object('available',true);
  END;
END;
$$;
REVOKE ALL ON FUNCTION public.check_operational_event_configuration(uuid,uuid,text,uuid,jsonb,bigint,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.check_operational_event_configuration(uuid,uuid,text,uuid,jsonb,bigint,boolean) TO service_role;

-- ===== 202612100001_operational_event_participation =====
ALTER TABLE public.operational_event_students
  DROP CONSTRAINT operational_event_students_status_check,
  ADD CONSTRAINT operational_event_students_status_check CHECK (status IN
    ('prospect','interested','waitlisted','confirmed','awaiting_approval','awaiting_payment','cancelled')),
  ADD COLUMN session_id text,
  ADD COLUMN attended boolean NOT NULL DEFAULT false,
  ADD CONSTRAINT operational_event_students_session_fk FOREIGN KEY (tenant_id,event_id,session_id)
    REFERENCES public.operational_event_sessions(tenant_id,event_id,id) DEFERRABLE INITIALLY DEFERRED,
  ADD CONSTRAINT operational_event_students_attendance_check CHECK (NOT attended OR status='confirmed');

CREATE TABLE public.operational_event_messages (
  tenant_id uuid NOT NULL,
  event_id uuid NOT NULL,
  message text NOT NULL CHECK (length(message)<=20000),
  revision bigint NOT NULL CHECK (revision>=1),
  updated_by uuid NOT NULL REFERENCES public.tenant_memberships(id),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id,event_id),
  FOREIGN KEY (tenant_id,event_id) REFERENCES public.operational_events(tenant_id,id)
);
ALTER TABLE public.operational_event_messages ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.operational_event_messages FROM PUBLIC,anon,authenticated,service_role;

-- One serialized authority for registration, session capacity, attendance and
-- unsent participant messages. Whole-event registrations occupy every session.
CREATE FUNCTION public.manage_operational_event_participation(
  p_tenant uuid,p_actor uuid,p_auth_source text,p_event uuid,p_changes jsonb DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE
  event public.operational_events;
  previous public.operational_event_students;
  student uuid;
  registration text;
  session text;
  checked_in boolean;
  target record;
  occupied bigint;
  is_full boolean:=false;
  students jsonb;
  sessions jsonb;
  message public.operational_event_messages;
BEGIN
  PERFORM public.operational_enrollment_member(p_tenant,p_actor,p_auth_source);
  IF NOT EXISTS (SELECT 1 FROM public.tenant_memberships m JOIN public.roles r ON r.id=m.role_id AND r.tenant_id=m.tenant_id
    WHERE m.tenant_id=p_tenant AND m.id=p_actor AND (r.key='owner' OR (
      EXISTS (SELECT 1 FROM public.role_permissions rp JOIN public.permissions p ON p.id=rp.permission_id WHERE rp.role_id=r.id AND p.key='scheduling.manage')
      AND EXISTS (SELECT 1 FROM public.role_permissions rp JOIN public.permissions p ON p.id=rp.permission_id WHERE rp.role_id=r.id AND p.key='contacts.read')))) THEN
    RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='Scheduling and student access required';
  END IF;
  IF p_changes IS NOT NULL AND current_setting('transaction_isolation')<>'read committed' THEN
    RAISE EXCEPTION 'Event enrollment requires read committed isolation';
  END IF;
  SELECT * INTO event FROM public.operational_events WHERE tenant_id=p_tenant AND id=p_event FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='P0002',MESSAGE='Event unavailable'; END IF;
  IF p_changes IS NOT NULL THEN
    IF event.status<>'scheduled' THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='This event is cancelled'; END IF;
    IF jsonb_typeof(p_changes)<>'object' THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Invalid participant change'; END IF;
    IF p_changes->>'action'='message' THEN
      IF jsonb_typeof(p_changes->'message') IS DISTINCT FROM 'string' OR length(p_changes->>'message')>20000
        OR jsonb_typeof(p_changes->'revision') IS DISTINCT FROM 'number' THEN
        RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Invalid message draft';
      END IF;
      SELECT * INTO message FROM public.operational_event_messages WHERE tenant_id=p_tenant AND event_id=p_event;
      IF (p_changes->>'revision')::bigint<>coalesce(message.revision,0) THEN
        RAISE EXCEPTION USING ERRCODE='P0003',MESSAGE='The message draft has changed. Reload it before saving.';
      END IF;
      INSERT INTO public.operational_event_messages(tenant_id,event_id,message,revision,updated_by)
      VALUES(p_tenant,p_event,p_changes->>'message',1,p_actor)
      ON CONFLICT(tenant_id,event_id) DO UPDATE SET message=EXCLUDED.message,
        revision=operational_event_messages.revision+1,updated_by=p_actor,updated_at=now();
    ELSIF p_changes->>'action'='participant' THEN
      student:=(p_changes->>'student_id')::uuid;
      IF NOT EXISTS(SELECT 1 FROM public.students WHERE tenant_id=p_tenant AND id=student) THEN
        RAISE EXCEPTION USING ERRCODE='P0002',MESSAGE='Student unavailable';
      END IF;
      SELECT * INTO previous FROM public.operational_event_students WHERE tenant_id=p_tenant AND event_id=p_event AND student_id=student;
      registration:=coalesce(p_changes->>'status',previous.status,'confirmed');
      IF registration='prospect' THEN registration:='interested'; END IF;
      IF registration NOT IN ('interested','waitlisted','confirmed','awaiting_approval','awaiting_payment','cancelled','removed') THEN
        RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Choose a participant status';
      END IF;
      IF registration='removed' THEN
        DELETE FROM public.operational_event_students WHERE tenant_id=p_tenant AND event_id=p_event AND student_id=student;
      ELSE
        session:=CASE WHEN p_changes ? 'session_id' THEN p_changes->>'session_id' ELSE previous.session_id END;
        IF session IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.operational_event_sessions WHERE tenant_id=p_tenant AND event_id=p_event AND id=session) THEN
          RAISE EXCEPTION USING ERRCODE='P0002',MESSAGE='Session unavailable';
        END IF;
        IF p_changes ? 'attended' AND jsonb_typeof(p_changes->'attended') IS DISTINCT FROM 'boolean' THEN
          RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Invalid attendance';
        END IF;
        checked_in:=CASE WHEN registration='confirmed' THEN coalesce((p_changes->>'attended')::boolean,previous.attended,false) ELSE false END;
        IF registration<>'confirmed' AND p_changes->>'attended'='true' THEN
          RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='Only confirmed participants can check in';
        END IF;
        IF registration IN ('confirmed','waitlisted') THEN
          FOR target IN
            SELECT s.id,s.capacity FROM public.operational_event_sessions s
            WHERE s.tenant_id=p_tenant AND s.event_id=p_event AND (session IS NULL OR s.id=session)
            UNION ALL SELECT NULL,event.capacity WHERE NOT EXISTS(
              SELECT 1 FROM public.operational_event_sessions s WHERE s.tenant_id=p_tenant AND s.event_id=p_event)
          LOOP
            SELECT count(*) INTO occupied FROM public.operational_event_students r
            WHERE r.tenant_id=p_tenant AND r.event_id=p_event AND r.student_id<>student AND r.status='confirmed'
              AND (target.id IS NULL OR r.session_id IS NULL OR r.session_id=target.id);
            is_full:=is_full OR occupied>=target.capacity;
          END LOOP;
          IF registration='confirmed' AND is_full THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='This event is full'; END IF;
          IF registration='waitlisted' AND NOT is_full AND NOT (previous.status='waitlisted' AND previous.session_id IS NOT DISTINCT FROM session) THEN
            RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='A spot is available';
          END IF;
        END IF;
        INSERT INTO public.operational_event_students(tenant_id,event_id,student_id,added_by_membership_id,status,session_id,attended,waitlisted_at)
        VALUES(p_tenant,p_event,student,p_actor,registration,session,checked_in,
          CASE WHEN registration='waitlisted' THEN coalesce(previous.waitlisted_at,clock_timestamp()) END)
        ON CONFLICT(tenant_id,event_id,student_id) DO UPDATE SET status=EXCLUDED.status,session_id=EXCLUDED.session_id,
          attended=EXCLUDED.attended,waitlisted_at=EXCLUDED.waitlisted_at;
        IF registration='interested' AND NOT EXISTS(
          SELECT 1 FROM public.lead_intakes l JOIN public.students s ON s.tenant_id=l.tenant_id AND s.person_id=l.person_id
          WHERE s.tenant_id=p_tenant AND s.id=student AND l.payload->>'event_id'=p_event::text
            AND l.status NOT IN ('won','lost','ghosted_us','ghosted','spam')) THEN
          INSERT INTO public.lead_intakes(tenant_id,person_id,contact_id,intake_type,source_system,source_form,service_label,payload)
          SELECT p_tenant,p.id,NULL,'service_inquiry','pulse-manual','contact-event-opportunity',event.name,
            jsonb_build_object('student_name',trim(concat_ws(' ',p.first_name,p.last_name)),
              'service_type','event','event_id',p_event,'event_name',event.name,'opportunity_origin','staff_initiated')
          FROM public.students s JOIN public.people p ON p.tenant_id=s.tenant_id AND p.id=s.person_id
          WHERE s.tenant_id=p_tenant AND s.id=student;
          IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='P0002',MESSAGE='Student identity unavailable'; END IF;
        END IF;
      END IF;
    ELSE RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Invalid participant action';
    END IF;
  END IF;
  SELECT coalesce(jsonb_agg(jsonb_build_object('student_id',s.id,'person_id',p.id,'first_name',p.first_name,'last_name',p.last_name,
    'status',r.status,'waitlisted_at',r.waitlisted_at,'session_id',r.session_id,'attended',r.attended)
    ORDER BY r.waitlisted_at NULLS LAST,p.last_name,p.first_name,s.id),'[]'::jsonb) INTO students
  FROM public.operational_event_students r JOIN public.students s ON s.tenant_id=r.tenant_id AND s.id=r.student_id
  LEFT JOIN public.people p ON p.tenant_id=s.tenant_id AND p.id=s.person_id WHERE r.tenant_id=p_tenant AND r.event_id=p_event;
  SELECT coalesce(jsonb_agg(jsonb_build_object('id',s.id,'name',s.name,'capacity',s.capacity,'confirmed',
    (SELECT count(*) FROM public.operational_event_students r WHERE r.tenant_id=p_tenant AND r.event_id=p_event
      AND r.status='confirmed' AND (r.session_id IS NULL OR r.session_id=s.id))) ORDER BY s.name,s.id),'[]'::jsonb) INTO sessions
  FROM public.operational_event_sessions s WHERE s.tenant_id=p_tenant AND s.event_id=p_event;
  SELECT * INTO message FROM public.operational_event_messages WHERE tenant_id=p_tenant AND event_id=p_event;
  RETURN jsonb_build_object('event',to_jsonb(event)-'tenant_id','students',students,'sessions',sessions,
    'message',coalesce(message.message,(SELECT d.state->>'message' FROM public.operational_event_drafts d WHERE d.tenant_id=p_tenant AND d.id=p_event),''),'message_revision',coalesce(message.revision,0));
END;
$$;
REVOKE ALL ON FUNCTION public.manage_operational_event_participation(uuid,uuid,text,uuid,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.manage_operational_event_participation(uuid,uuid,text,uuid,jsonb) TO service_role;

-- Preserve all existing callers; there is no legacy writer that bypasses seats.
CREATE OR REPLACE FUNCTION public.operational_event_roster(p_tenant uuid,p_actor uuid,p_auth_source text,p_event uuid,
  p_student uuid DEFAULT NULL,p_status text DEFAULT 'confirmed') RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
  SELECT public.manage_operational_event_participation(p_tenant,p_actor,p_auth_source,p_event,
    CASE WHEN p_student IS NOT NULL THEN jsonb_build_object('action','participant','student_id',p_student,'status',p_status) END);
$$;

-- Configuration edits retain assigned session IDs and their occupied seats.
-- The original whole-event minimum no longer bounds disjoint session rosters.
DO $$
DECLARE definition text:=pg_get_functiondef('public.update_operational_event_configuration(uuid,uuid,text,uuid,jsonb,bigint)'::regprocedure);
  marker text:=$old$  IF total_capacity < (SELECT count(*) FROM public.operational_event_students WHERE tenant_id=p_tenant AND event_id=p_id AND status='confirmed') THEN
    RAISE EXCEPTION USING ERRCODE='P0004',MESSAGE='Capacity cannot be lower than the confirmed participant count.';
  END IF;$old$;
BEGIN
  IF strpos(definition,marker)=0 THEN RAISE EXCEPTION 'Unexpected event configuration predecessor'; END IF;
  EXECUTE replace(definition,marker,$new$
  IF EXISTS (SELECT 1 FROM public.operational_event_students r WHERE r.tenant_id=p_tenant AND r.event_id=p_id AND r.session_id IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(p_state->'activities') a WHERE a->>'id'=r.session_id)) THEN
    RAISE EXCEPTION USING ERRCODE='P0004',MESSAGE='Reassign participants before removing their session.';
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(p_state->'activities') a WHERE (a->>'capacity')::integer <
    (SELECT count(*) FROM public.operational_event_students r WHERE r.tenant_id=p_tenant AND r.event_id=p_id AND r.status='confirmed'
      AND (r.session_id IS NULL OR r.session_id=a->>'id'))) THEN
    RAISE EXCEPTION USING ERRCODE='P0004',MESSAGE='Capacity cannot be lower than the confirmed participant count.';
  END IF;
$new$);
END;
$$;

-- ===== 202612100002_operational_event_seats =====
-- Private helper. Callers hold the event lock; reads never cause promotions.
-- Missing settings preserve existing schools' manual-promotion behavior.
CREATE FUNCTION public.promote_operational_event_waitlist(p_tenant uuid,p_event uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE event public.operational_events; candidate record;
BEGIN
  SELECT * INTO event FROM public.operational_events WHERE tenant_id=p_tenant AND id=p_event FOR UPDATE;
  IF event.status IS DISTINCT FROM 'scheduled' OR NOT EXISTS (
    SELECT 1 FROM public.academy_workspaces w,
      LATERAL jsonb_array_elements(coalesce(w.state#>'{setup,eventTypes}','[]'::jsonb)) t
    WHERE w.tenant_id=p_tenant AND t->>'id'=event.event_type_id AND t#>>'{values,autoPromoteWaitlist}'='Yes'
  ) THEN RETURN; END IF;
  FOR candidate IN SELECT * FROM public.operational_event_students
    WHERE tenant_id=p_tenant AND event_id=p_event AND status='waitlisted'
    ORDER BY waitlisted_at NULLS LAST,student_id
  LOOP
    IF NOT EXISTS (
      SELECT 1 FROM public.operational_event_sessions s
      WHERE s.tenant_id=p_tenant AND s.event_id=p_event AND (candidate.session_id IS NULL OR s.id=candidate.session_id)
        AND s.capacity <= (SELECT count(*) FROM public.operational_event_students r
          WHERE r.tenant_id=p_tenant AND r.event_id=p_event AND r.status='confirmed'
            AND (r.session_id IS NULL OR r.session_id=s.id))
    ) AND (EXISTS(SELECT 1 FROM public.operational_event_sessions WHERE tenant_id=p_tenant AND event_id=p_event)
      OR event.capacity > (SELECT count(*) FROM public.operational_event_students WHERE tenant_id=p_tenant AND event_id=p_event AND status='confirmed')) THEN
      UPDATE public.operational_event_students SET status='confirmed',waitlisted_at=NULL,attended=false
      WHERE tenant_id=p_tenant AND event_id=p_event AND student_id=candidate.student_id;
    END IF;
  END LOOP;
END;
$$;
REVOKE ALL ON FUNCTION public.promote_operational_event_waitlist(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.manage_operational_event_participation(
  p_tenant uuid,p_actor uuid,p_auth_source text,p_event uuid,p_changes jsonb DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE
  event public.operational_events;
  previous public.operational_event_students;
  student uuid;
  registration text;
  session text;
  checked_in boolean;
  target record;
  occupied bigint;
  is_full boolean:=false;
  students jsonb;
  sessions jsonb;
  message public.operational_event_messages;
BEGIN
  PERFORM public.operational_enrollment_member(p_tenant,p_actor,p_auth_source);
  IF NOT EXISTS (SELECT 1 FROM public.tenant_memberships m JOIN public.roles r ON r.id=m.role_id AND r.tenant_id=m.tenant_id
    WHERE m.tenant_id=p_tenant AND m.id=p_actor AND (r.key='owner' OR (
      EXISTS (SELECT 1 FROM public.role_permissions rp JOIN public.permissions p ON p.id=rp.permission_id WHERE rp.role_id=r.id AND p.key='scheduling.manage')
      AND EXISTS (SELECT 1 FROM public.role_permissions rp JOIN public.permissions p ON p.id=rp.permission_id WHERE rp.role_id=r.id AND p.key='contacts.read')))) THEN
    RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='Scheduling and student access required';
  END IF;
  IF p_changes IS NOT NULL AND current_setting('transaction_isolation')<>'read committed' THEN
    RAISE EXCEPTION 'Event enrollment requires read committed isolation';
  END IF;
  SELECT * INTO event FROM public.operational_events WHERE tenant_id=p_tenant AND id=p_event FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='P0002',MESSAGE='Event unavailable'; END IF;
  IF p_changes IS NOT NULL THEN
    IF event.status<>'scheduled' THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='This event is cancelled'; END IF;
    IF jsonb_typeof(p_changes)<>'object' THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Invalid participant change'; END IF;
    IF p_changes->>'action'='message' THEN
      IF jsonb_typeof(p_changes->'message') IS DISTINCT FROM 'string' OR length(p_changes->>'message')>20000
        OR jsonb_typeof(p_changes->'revision') IS DISTINCT FROM 'number' THEN
        RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Invalid message draft';
      END IF;
      SELECT * INTO message FROM public.operational_event_messages WHERE tenant_id=p_tenant AND event_id=p_event;
      IF (p_changes->>'revision')::bigint<>coalesce(message.revision,0) THEN
        RAISE EXCEPTION USING ERRCODE='P0003',MESSAGE='The message draft has changed. Reload it before saving.';
      END IF;
      INSERT INTO public.operational_event_messages(tenant_id,event_id,message,revision,updated_by)
      VALUES(p_tenant,p_event,p_changes->>'message',1,p_actor)
      ON CONFLICT(tenant_id,event_id) DO UPDATE SET message=EXCLUDED.message,
        revision=operational_event_messages.revision+1,updated_by=p_actor,updated_at=now();
    ELSIF p_changes->>'action'='participant' THEN
      PERFORM public.promote_operational_event_waitlist(p_tenant,p_event);
      student:=(p_changes->>'student_id')::uuid;
      IF NOT EXISTS(SELECT 1 FROM public.students WHERE tenant_id=p_tenant AND id=student) THEN
        RAISE EXCEPTION USING ERRCODE='P0002',MESSAGE='Student unavailable';
      END IF;
      SELECT * INTO previous FROM public.operational_event_students WHERE tenant_id=p_tenant AND event_id=p_event AND student_id=student;
      registration:=coalesce(p_changes->>'status',previous.status,'confirmed');
      IF registration='prospect' THEN registration:='interested'; END IF;
      IF registration NOT IN ('interested','waitlisted','confirmed','awaiting_approval','awaiting_payment','cancelled','removed') THEN
        RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Choose a participant status';
      END IF;
      IF registration='removed' THEN
        DELETE FROM public.operational_event_students WHERE tenant_id=p_tenant AND event_id=p_event AND student_id=student;
      ELSE
        session:=CASE WHEN p_changes ? 'session_id' THEN p_changes->>'session_id' ELSE previous.session_id END;
        IF session IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.operational_event_sessions WHERE tenant_id=p_tenant AND event_id=p_event AND id=session) THEN
          RAISE EXCEPTION USING ERRCODE='P0002',MESSAGE='Session unavailable';
        END IF;
        IF p_changes ? 'attended' AND jsonb_typeof(p_changes->'attended') IS DISTINCT FROM 'boolean' THEN
          RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Invalid attendance';
        END IF;
        checked_in:=CASE WHEN registration='confirmed' THEN coalesce((p_changes->>'attended')::boolean,previous.attended,false) ELSE false END;
        IF registration<>'confirmed' AND p_changes->>'attended'='true' THEN
          RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='Only confirmed participants can check in';
        END IF;
        IF registration IN ('confirmed','waitlisted') THEN
          FOR target IN
            SELECT s.id,s.capacity FROM public.operational_event_sessions s
            WHERE s.tenant_id=p_tenant AND s.event_id=p_event AND (session IS NULL OR s.id=session)
            UNION ALL SELECT NULL,event.capacity WHERE NOT EXISTS(
              SELECT 1 FROM public.operational_event_sessions s WHERE s.tenant_id=p_tenant AND s.event_id=p_event)
          LOOP
            SELECT count(*) INTO occupied FROM public.operational_event_students r
            WHERE r.tenant_id=p_tenant AND r.event_id=p_event AND r.student_id<>student AND r.status='confirmed'
              AND (target.id IS NULL OR r.session_id IS NULL OR r.session_id=target.id);
            is_full:=is_full OR occupied>=target.capacity;
          END LOOP;
          registration:=CASE WHEN is_full THEN 'waitlisted' ELSE 'confirmed' END;
          IF registration='waitlisted' THEN checked_in:=false; END IF;
        END IF;
        INSERT INTO public.operational_event_students(tenant_id,event_id,student_id,added_by_membership_id,status,session_id,attended,waitlisted_at)
        VALUES(p_tenant,p_event,student,p_actor,registration,session,checked_in,
          CASE WHEN registration='waitlisted' THEN CASE WHEN previous.status='waitlisted' AND previous.session_id IS NOT DISTINCT FROM session THEN previous.waitlisted_at ELSE clock_timestamp() END END)
        ON CONFLICT(tenant_id,event_id,student_id) DO UPDATE SET status=EXCLUDED.status,session_id=EXCLUDED.session_id,
          attended=EXCLUDED.attended,waitlisted_at=EXCLUDED.waitlisted_at;
        IF registration='interested' AND NOT EXISTS(
          SELECT 1 FROM public.lead_intakes l JOIN public.students s ON s.tenant_id=l.tenant_id AND s.person_id=l.person_id
          WHERE s.tenant_id=p_tenant AND s.id=student AND l.payload->>'event_id'=p_event::text
            AND l.status NOT IN ('won','lost','ghosted_us','ghosted','spam')) THEN
          INSERT INTO public.lead_intakes(tenant_id,person_id,contact_id,intake_type,source_system,source_form,service_label,payload)
          SELECT p_tenant,p.id,NULL,'service_inquiry','pulse-manual','contact-event-opportunity',event.name,
            jsonb_build_object('student_name',trim(concat_ws(' ',p.first_name,p.last_name)),
              'service_type','event','event_id',p_event,'event_name',event.name,'opportunity_origin','staff_initiated')
          FROM public.students s JOIN public.people p ON p.tenant_id=s.tenant_id AND p.id=s.person_id
          WHERE s.tenant_id=p_tenant AND s.id=student;
          IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='P0002',MESSAGE='Student identity unavailable'; END IF;
        END IF;
      END IF;
      PERFORM public.promote_operational_event_waitlist(p_tenant,p_event);
    ELSE RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Invalid participant action';
    END IF;
  END IF;
  SELECT coalesce(jsonb_agg(jsonb_build_object('student_id',s.id,'person_id',p.id,'first_name',p.first_name,'last_name',p.last_name,
    'status',r.status,'waitlisted_at',r.waitlisted_at,'session_id',r.session_id,'attended',r.attended)
    ORDER BY CASE r.status WHEN 'confirmed' THEN 0 WHEN 'waitlisted' THEN 2 ELSE 1 END,r.waitlisted_at NULLS LAST,p.last_name,p.first_name,s.id),'[]'::jsonb) INTO students
  FROM public.operational_event_students r JOIN public.students s ON s.tenant_id=r.tenant_id AND s.id=r.student_id
  LEFT JOIN public.people p ON p.tenant_id=s.tenant_id AND p.id=s.person_id WHERE r.tenant_id=p_tenant AND r.event_id=p_event;
  SELECT coalesce(jsonb_agg(jsonb_build_object('id',s.id,'name',s.name,'capacity',s.capacity,'confirmed',
    (SELECT count(*) FROM public.operational_event_students r WHERE r.tenant_id=p_tenant AND r.event_id=p_event
      AND r.status='confirmed' AND (r.session_id IS NULL OR r.session_id=s.id))) ORDER BY s.name,s.id),'[]'::jsonb) INTO sessions
  FROM public.operational_event_sessions s WHERE s.tenant_id=p_tenant AND s.event_id=p_event;
  SELECT * INTO message FROM public.operational_event_messages WHERE tenant_id=p_tenant AND event_id=p_event;
  RETURN jsonb_build_object('event',to_jsonb(event)-'tenant_id','students',students,'sessions',sessions,
    'message',coalesce(message.message,(SELECT d.state->>'message' FROM public.operational_event_drafts d WHERE d.tenant_id=p_tenant AND d.id=p_event),''),'message_revision',coalesce(message.revision,0));
END;
$$;
REVOKE ALL ON FUNCTION public.manage_operational_event_participation(uuid,uuid,text,uuid,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.manage_operational_event_participation(uuid,uuid,text,uuid,jsonb) TO service_role;


DO $$
DECLARE definition text:=pg_get_functiondef('public.update_operational_event_configuration(uuid,uuid,text,uuid,jsonb,bigint)'::regprocedure);
BEGIN
  IF strpos(definition,'RETURN jsonb_build_object')=0 THEN RAISE EXCEPTION 'Unexpected event configuration predecessor'; END IF;
  EXECUTE replace(definition,'RETURN jsonb_build_object',
    'PERFORM public.promote_operational_event_waitlist(p_tenant,p_id); RETURN jsonb_build_object');
END;
$$;

-- ===== 202612100003_event_session_attendance =====
-- Historical event-wide flags remain untouched; they cannot identify a date.
CREATE TABLE public.operational_event_attendance (
  tenant_id uuid NOT NULL,
  event_id uuid NOT NULL,
  student_id uuid NOT NULL,
  session_id text NOT NULL,
  date date NOT NULL,
  status text NOT NULL CHECK (status IN ('Present','No-show')),
  updated_by uuid NOT NULL REFERENCES public.tenant_memberships(id),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id,event_id,student_id,session_id,date),
  FOREIGN KEY (tenant_id,event_id,student_id)
    REFERENCES public.operational_event_students(tenant_id,event_id,student_id) ON DELETE CASCADE
);
ALTER TABLE public.operational_event_attendance ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.operational_event_attendance FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.manage_operational_event_roster(
  p_tenant uuid,p_actor uuid,p_auth_source text,p_event uuid,p_changes jsonb DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE result jsonb; student uuid; session text; day date; outcome text;
BEGIN
  -- Reuse the existing membership, scheduling/contact permission and event lock.
  result:=public.manage_operational_event_participation(p_tenant,p_actor,p_auth_source,p_event,
    CASE WHEN p_changes->>'action'='attendance' THEN NULL ELSE p_changes END);
  IF p_changes->>'action'='attendance' THEN
    IF result#>>'{event,status}'<>'scheduled' THEN
      RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='This event is cancelled';
    END IF;
    IF jsonb_typeof(p_changes->'student_id') IS DISTINCT FROM 'string'
      OR jsonb_typeof(p_changes->'session_id') IS DISTINCT FROM 'string'
      OR jsonb_typeof(p_changes->'date') IS DISTINCT FROM 'string'
      OR coalesce(p_changes->>'status','') NOT IN ('Present','No-show') THEN
      RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Choose a valid attendance outcome';
    END IF;
    student:=(p_changes->>'student_id')::uuid; session:=p_changes->>'session_id';
    day:=(p_changes->>'date')::date; outcome:=p_changes->>'status';
    IF NOT EXISTS (SELECT 1 FROM public.operational_event_occurrences o
      WHERE o.tenant_id=p_tenant AND o.event_id=p_event AND o.date=day AND o.status='scheduled')
      OR NOT EXISTS (SELECT 1 FROM public.operational_event_sessions s
        WHERE s.tenant_id=p_tenant AND s.event_id=p_event AND s.id=session)
      OR NOT EXISTS (SELECT 1 FROM public.operational_event_students r
        WHERE r.tenant_id=p_tenant AND r.event_id=p_event AND r.student_id=student
          AND r.status='confirmed' AND (r.session_id IS NULL OR r.session_id=session)) THEN
      RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Choose a booked date, session and confirmed participant';
    END IF;
    INSERT INTO public.operational_event_attendance(tenant_id,event_id,student_id,session_id,date,status,updated_by)
    VALUES(p_tenant,p_event,student,session,day,outcome,p_actor)
    ON CONFLICT(tenant_id,event_id,student_id,session_id,date) DO UPDATE
      SET status=EXCLUDED.status,updated_by=EXCLUDED.updated_by,updated_at=now();
  END IF;
  -- Recorded contact data and complete enrollment relationships use Contacts' badge rules in the client.
  result:=jsonb_set(result,'{students}',coalesce((SELECT jsonb_agg(row.value || jsonb_build_object(
    'email',p.email,'phone',p.phone,'date_of_birth',p.date_of_birth,
    'enrollments',coalesce((SELECT jsonb_agg(jsonb_build_object('status',e.status,'plan_name',e.plan_name,
      'session_name',e.session_name,'service_type',e.service_type,'instrument',e.instrument,
      'lesson_day',e.lesson_day,'lesson_time',e.lesson_time,'custom_fields',e.custom_fields))
      FROM public.students s JOIN public.enrollments e ON e.tenant_id=s.tenant_id AND e.student_id=s.id
      WHERE s.tenant_id=p_tenant AND s.person_id=p.id),'[]'::jsonb)) ORDER BY row.ordinality)
    FROM jsonb_array_elements(result->'students') WITH ORDINALITY row(value,ordinality)
    LEFT JOIN public.people p ON p.tenant_id=p_tenant AND p.id=(row.value->>'person_id')::uuid),'[]'::jsonb));
  RETURN result || jsonb_build_object(
    'dates',coalesce((SELECT jsonb_agg(o.date ORDER BY o.date) FROM public.operational_event_occurrences o
      WHERE o.tenant_id=p_tenant AND o.event_id=p_event AND o.status='scheduled'),'[]'::jsonb),
    'attendance',coalesce((SELECT jsonb_agg(jsonb_build_object('student_id',a.student_id,'session_id',a.session_id,
      'date',a.date,'status',a.status) ORDER BY a.date,a.session_id,a.student_id)
      FROM public.operational_event_attendance a WHERE a.tenant_id=p_tenant AND a.event_id=p_event),'[]'::jsonb));
END;
$$;
REVOKE ALL ON FUNCTION public.manage_operational_event_roster(uuid,uuid,text,uuid,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.manage_operational_event_roster(uuid,uuid,text,uuid,jsonb) TO service_role;

commit;