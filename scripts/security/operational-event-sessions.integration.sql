-- Run after migrations 009/010 in a disposable database; all fixtures roll back.
\set ON_ERROR_STOP on
BEGIN;
CREATE FUNCTION pg_temp.fixture(n integer) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$
  SELECT ('ed790000-0000-0000-0000-' || lpad(n::text,12,'0'))::uuid
$$;
INSERT INTO public.tenants(id,name) VALUES (pg_temp.fixture(1),'Event staffing school'),(pg_temp.fixture(2),'Other school');
INSERT INTO public.people(id,tenant_id,first_name,last_name)
SELECT pg_temp.fixture(n),pg_temp.fixture(CASE WHEN n=12 THEN 2 ELSE 1 END),'Test',n::text FROM generate_series(10,16) n;
INSERT INTO public.roles(id,tenant_id,key,name) VALUES
  (pg_temp.fixture(20),pg_temp.fixture(1),'owner','Owner'),(pg_temp.fixture(21),pg_temp.fixture(2),'owner','Owner'),
  (pg_temp.fixture(22),pg_temp.fixture(1),'reader','Reader');
INSERT INTO public.tenant_memberships(id,tenant_id,person_id,role_id,status) VALUES
  (pg_temp.fixture(30),pg_temp.fixture(1),pg_temp.fixture(10),pg_temp.fixture(20),'active'),
  (pg_temp.fixture(31),pg_temp.fixture(2),pg_temp.fixture(12),pg_temp.fixture(21),'active'),
  (pg_temp.fixture(32),pg_temp.fixture(1),pg_temp.fixture(15),pg_temp.fixture(22),'active');
INSERT INTO public.instructors(tenant_id,person_id) VALUES
  (pg_temp.fixture(1),pg_temp.fixture(11)),(pg_temp.fixture(1),pg_temp.fixture(16)),(pg_temp.fixture(2),pg_temp.fixture(12));
INSERT INTO public.students(id,tenant_id,person_id) VALUES
  (pg_temp.fixture(40),pg_temp.fixture(1),pg_temp.fixture(13)),(pg_temp.fixture(41),pg_temp.fixture(1),pg_temp.fixture(14));
INSERT INTO public.academy_workspaces(tenant_id,state,revision,updated_by) VALUES (pg_temp.fixture(1),
  jsonb_build_object('snapshot','{"data":{"demoSchool":false}}'::jsonb,'setup',jsonb_build_object(
    'school','[{"id":"school","values":{"timezone":"America/Los_Angeles"}}]'::jsonb,
    'locations','[{"id":"location","values":{"name":"School"},"rooms":[{"id":"room","name":"Studio","capacity":"10","serviceIds":[]}]}]'::jsonb,
    'teachers',(SELECT jsonb_agg(jsonb_build_object('id',pg_temp.fixture(n),'values',jsonb_build_object('name','Test '||n,'location','location','canPerformAdmin','no',
      'availability',(SELECT jsonb_agg(jsonb_build_object('day',d,'from',480,'to',1020))::text FROM generate_series(0,6) d)))) FROM unnest(ARRAY[11,16]) n),
    'services','[]'::jsonb,'policies','[]'::jsonb,'adminResponsibilities','[]'::jsonb,
    'eventTypes','[{"id":"camp","values":{"name":"Winter Camp","enabled":"Yes","requiresStaff":"Yes","minimumStaff":"2"}}]'::jsonb,
    'calendarPolicy',jsonb_build_array(jsonb_build_object('id','policy','values',jsonb_build_object('policy',
      jsonb_build_object('version',1,'capacity_unit','everyone','series','[]'::jsonb,'blocks','[]'::jsonb,
        'commitments_reviewed_from',current_date,'commitments_reviewed_through',current_date+14)::text))))),0,pg_temp.fixture(30));
INSERT INTO public.operational_resource_bindings(tenant_id,location_id,room_id,calendar_location,calendar_room,reviewed_by)
VALUES(pg_temp.fixture(1),'location','room','School','Studio',pg_temp.fixture(30));

UPDATE public.academy_workspaces SET state=jsonb_set(state,'{setup,locations,0,rooms}',state#>'{setup,locations,0,rooms}'||
  '[{"id":"hall","name":"Hall","capacity":"20","serviceIds":[]}]'::jsonb) WHERE tenant_id=pg_temp.fixture(1);
INSERT INTO public.operational_resource_bindings(tenant_id,location_id,room_id,calendar_location,calendar_room,reviewed_by)
VALUES(pg_temp.fixture(1),'location','hall','School','Hall',pg_temp.fixture(30));
CREATE FUNCTION pg_temp.configuration(n integer,teacher text DEFAULT '') RETURNS jsonb LANGUAGE sql AS $$
  SELECT jsonb_build_object('id',pg_temp.fixture(n),'name','Winter Camp','published',false,'typeId','camp','location','School',
    'start',current_date,'end',current_date+7,'scheduleMode','multiple','multipleSessions',true,
    'description','Configured description','price','200','payment','Deposit','deposit','20','waiver','Saved agreement',
    'dailySchedule',jsonb_build_object('days',jsonb_build_array((ARRAY['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'])[extract(dow FROM current_date)::int+1]),'from','10:00','to','11:00'),
    'activities',jsonb_build_array(
      jsonb_build_object('id','music','name','Music','capacity',12,'teacher',teacher,'schedule','','room','Studio','multipleRooms',true,'rooms',jsonb_build_array('Studio','Hall')),
      jsonb_build_object('id','art','name','Art','capacity',6,'teacher','','schedule','','room','Hall')))
$$;
SET LOCAL ROLE service_role;
DO $$
DECLARE result jsonb; state jsonb:=pg_temp.configuration(50,'Test 11'); changed jsonb;
BEGIN
  ASSERT NOT has_table_privilege('service_role','public.operational_event_sessions','SELECT');
  ASSERT NOT has_table_privilege('authenticated','public.operational_event_session_rooms','INSERT');
  ASSERT NOT has_function_privilege('authenticated','public.book_operational_event_draft(uuid,uuid,text,uuid,jsonb,bigint)','EXECUTE');
  result:=public.book_operational_event_draft(pg_temp.fixture(1),pg_temp.fixture(30),'supabase',pg_temp.fixture(50),state,0);
  ASSERT result#>>'{event,name}'='Winter Camp';
  ASSERT result#>>'{event,capacity}'='6';
  ASSERT result#>>'{event,minimum_staff}'='2';
  ASSERT result->>'revision'='1';
  ASSERT jsonb_array_length(public.read_operational_event_calendar(pg_temp.fixture(1),pg_temp.fixture(30),'supabase'))=2;
  ASSERT jsonb_array_length(public.manage_operational_event_staffing(pg_temp.fixture(1),pg_temp.fixture(30),'supabase',pg_temp.fixture(50))->'assigned')=1;
  ASSERT public.manage_operational_event_draft(pg_temp.fixture(1),pg_temp.fixture(30),'supabase')->'drafts'='[]'::jsonb;
  ASSERT public.manage_operational_event_draft(pg_temp.fixture(1),pg_temp.fixture(30),'supabase',pg_temp.fixture(50))#>>'{state,waiver}'='Saved agreement';
  ASSERT public.book_operational_event_draft(pg_temp.fixture(1),pg_temp.fixture(30),'supabase',pg_temp.fixture(50),state,0)=result;
  BEGIN
    PERFORM public.manage_operational_event_draft(pg_temp.fixture(1),pg_temp.fixture(30),'supabase',pg_temp.fixture(50),state,1);
    RAISE EXCEPTION 'Booked draft overwritten';
  EXCEPTION WHEN SQLSTATE 'P0003' THEN NULL; END;
  BEGIN
    PERFORM public.book_operational_event_draft(pg_temp.fixture(1),pg_temp.fixture(32),'supabase',pg_temp.fixture(51),pg_temp.configuration(51),0);
    RAISE EXCEPTION 'Reader booked';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM public.book_operational_event_draft(pg_temp.fixture(1),pg_temp.fixture(31),'supabase',pg_temp.fixture(51),pg_temp.configuration(51),0);
    RAISE EXCEPTION 'Foreign actor booked';
  EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM LIKE '%membership%',SQLERRM; END;
  BEGIN
    PERFORM public.book_operational_event_draft(pg_temp.fixture(1),pg_temp.fixture(30),'supabase',pg_temp.fixture(51),pg_temp.configuration(51),1);
    RAISE EXCEPTION 'Stale draft booked';
  EXCEPTION WHEN SQLSTATE 'P0003' THEN NULL; END;
  BEGIN
    PERFORM public.book_operational_event_draft(pg_temp.fixture(1),pg_temp.fixture(30),'supabase',pg_temp.fixture(51),pg_temp.configuration(51),0);
    RAISE EXCEPTION 'Conflicting session rooms booked';
  EXCEPTION WHEN exclusion_violation THEN NULL; END;
  changed:=jsonb_set(pg_temp.configuration(52),'{activities,0,rooms}','["Missing"]');
  BEGIN
    PERFORM public.book_operational_event_draft(pg_temp.fixture(1),pg_temp.fixture(30),'supabase',pg_temp.fixture(52),changed,0);
    RAISE EXCEPTION 'Unknown room booked';
  EXCEPTION WHEN SQLSTATE 'P0004' THEN NULL; END;
  changed:=jsonb_set(pg_temp.configuration(53),'{published}','true');
  BEGIN
    PERFORM public.book_operational_event_draft(pg_temp.fixture(1),pg_temp.fixture(30),'supabase',pg_temp.fixture(53),changed,0);
    RAISE EXCEPTION 'Published configuration booked';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  -- An existing saved draft survives a staff-availability failure unchanged,
  -- including its audit revision; no partial room reservation remains.
  changed:=jsonb_set(pg_temp.configuration(56,'Test 16'),'{dailySchedule,from}','"18:00"');
  changed:=jsonb_set(changed,'{dailySchedule,to}','"19:00"');
  PERFORM public.manage_operational_event_draft(pg_temp.fixture(1),pg_temp.fixture(30),'supabase',pg_temp.fixture(56),changed,0);
  BEGIN
    PERFORM public.book_operational_event_draft(pg_temp.fixture(1),pg_temp.fixture(30),'supabase',pg_temp.fixture(56),changed,1);
    RAISE EXCEPTION 'Unavailable instructor booked';
  EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM='Outside staff availability',SQLERRM; END;
  ASSERT public.manage_operational_event_draft(pg_temp.fixture(1),pg_temp.fixture(30),'supabase',pg_temp.fixture(56))->>'revision'='1';
END;
$$;
RESET ROLE;
DO $$
BEGIN
  ASSERT (SELECT count(*) FROM public.operational_event_sessions WHERE tenant_id=pg_temp.fixture(1))=2;
  ASSERT (SELECT count(*) FROM public.operational_event_session_rooms WHERE tenant_id=pg_temp.fixture(1))=3;
  ASSERT (SELECT count(*) FROM public.operational_event_room_slots WHERE tenant_id=pg_temp.fixture(1))=4;
  ASSERT (SELECT count(*) FROM public.operational_event_occurrences WHERE tenant_id=pg_temp.fixture(1))=2;
  ASSERT (SELECT count(*) FROM public.operational_events WHERE tenant_id=pg_temp.fixture(1))=1;
  ASSERT (SELECT count(*) FROM public.operational_event_draft_changes WHERE tenant_id=pg_temp.fixture(1))=2;
  -- A legacy booking cannot take the second reserved room; the first room is
  -- not enough to represent this event's resource ownership.
  BEGIN
    PERFORM public.write_operational_event(pg_temp.fixture(1),pg_temp.fixture(30),'supabase',jsonb_build_object(
      'action','create','reason','Conflict test','id',pg_temp.fixture(54),'name','Other event','event_type_id','camp',
      'location_id','location','room_id','room','starts_on',current_date,'starts_at','10:00','duration_minutes',60,'capacity',1));
    RAISE EXCEPTION 'Secondary room was not reserved';
  EXCEPTION WHEN exclusion_violation THEN NULL; END;
  PERFORM public.write_operational_event(pg_temp.fixture(1),pg_temp.fixture(30),'supabase',jsonb_build_object(
    'action','create','reason','Unselected day test','id',pg_temp.fixture(55),'name','Different day','event_type_id','camp',
    'location_id','location','room_id','room','starts_on',current_date+1,'starts_at','10:00','duration_minutes',60,'capacity',1));
  ASSERT NOT EXISTS (SELECT 1 FROM public.operational_event_occurrences WHERE event_id=pg_temp.fixture(50) AND date=current_date+1);
  -- Existing shared lesson/duty/setup validation also sees additional rooms.
  BEGIN
    INSERT INTO public.enrollments(id,tenant_id,student_id) VALUES(pg_temp.fixture(60),pg_temp.fixture(1),pg_temp.fixture(40));
    INSERT INTO public.operational_calendar_series(id,tenant_id,enrollment_id,student_id,source_subscription_id,source_client_id,
      source_staff_id,source_evidence,proposal_sha256,timezone,starts_on,through_date)
    VALUES(pg_temp.fixture(61),pg_temp.fixture(1),pg_temp.fixture(60),pg_temp.fixture(40),'fixture','fixture','fixture','{}',repeat('a',64),
      'America/Los_Angeles',current_date,current_date+7);
    INSERT INTO public.operational_calendar_occurrences(tenant_id,series_id,original_date,wall_start,duration_minutes,teacher_person_id,location,room)
    VALUES(pg_temp.fixture(1),pg_temp.fixture(61),current_date,current_date+time '10:00',60,pg_temp.fixture(16),'School','Studio');
    PERFORM public.validate_operational_admin(pg_temp.fixture(1));
    RAISE EXCEPTION 'Lesson took additional reserved room';
  EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM='Calendar resource overlap',SQLERRM; END;
  PERFORM public.write_operational_event(pg_temp.fixture(1),pg_temp.fixture(30),'supabase',jsonb_build_object(
    'action','cancel','reason','Cancel all sessions','id',pg_temp.fixture(50),'revision',0));
  ASSERT NOT EXISTS (SELECT 1 FROM public.operational_event_room_slots WHERE id=pg_temp.fixture(50));
  ASSERT NOT EXISTS (SELECT 1 FROM public.operational_admin_assignments a JOIN public.operational_admin_occurrences o ON o.assignment_id=a.id
    WHERE a.event_id=pg_temp.fixture(50) AND o.status='confirmed');
END;
$$;
-- Assignment-later and canonical prospect behavior, including existing students
-- with an unrelated open inquiry. All writes use the same roster transaction.
INSERT INTO public.lead_intakes(tenant_id,person_id,intake_type,source_system,source_form,service_label,payload)
VALUES(pg_temp.fixture(1),pg_temp.fixture(13),'service_inquiry','pulse-manual','fixture','Band','{"service_type":"band"}');
SET LOCAL ROLE service_role;
DO $$
DECLARE state jsonb:=pg_temp.configuration(70); result jsonb;
BEGIN
  state:=jsonb_set(state,'{activities,0,room}','""');
  state:=jsonb_set(state,'{activities,0,rooms}','[""]');
  state:=jsonb_set(state,'{activities,1,room}','""');
  result:=public.book_operational_event_draft(pg_temp.fixture(1),pg_temp.fixture(30),'supabase',pg_temp.fixture(70),state,0);
  ASSERT result#>>'{event,room_id}'='';
  PERFORM public.operational_event_roster(pg_temp.fixture(1),pg_temp.fixture(30),'supabase',pg_temp.fixture(70),pg_temp.fixture(40),'prospect');
  PERFORM public.operational_event_roster(pg_temp.fixture(1),pg_temp.fixture(30),'supabase',pg_temp.fixture(70),pg_temp.fixture(40),'interested');
  PERFORM public.operational_event_roster(pg_temp.fixture(1),pg_temp.fixture(30),'supabase',pg_temp.fixture(70),pg_temp.fixture(40),'confirmed');
  result:=public.operational_event_roster(pg_temp.fixture(1),pg_temp.fixture(30),'supabase',pg_temp.fixture(70),pg_temp.fixture(40),'removed');
  ASSERT result->'students'='[]'::jsonb;
  ASSERT public.operational_event_roster(pg_temp.fixture(1),pg_temp.fixture(30),'supabase',pg_temp.fixture(70),pg_temp.fixture(40),'removed')->'students'='[]'::jsonb;
  BEGIN
    PERFORM public.operational_event_roster(pg_temp.fixture(1),pg_temp.fixture(31),'supabase',pg_temp.fixture(70),pg_temp.fixture(40),'removed');
    RAISE EXCEPTION 'Foreign removal accepted';
  EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM='Enrolment requires a membership of this school',SQLERRM; END;
END;
$$;
RESET ROLE;
DO $$
BEGIN
  ASSERT NOT EXISTS (SELECT 1 FROM public.operational_event_room_slots WHERE id=pg_temp.fixture(70));
  ASSERT (SELECT count(*) FROM public.lead_intakes WHERE tenant_id=pg_temp.fixture(1) AND person_id=pg_temp.fixture(13))=2;
  ASSERT (SELECT count(*) FROM public.lead_intakes WHERE tenant_id=pg_temp.fixture(1)
    AND payload->>'event_id'=pg_temp.fixture(70)::text AND person_id=pg_temp.fixture(13))=1;
  ASSERT EXISTS (SELECT 1 FROM public.students WHERE id=pg_temp.fixture(40));
  ASSERT EXISTS (SELECT 1 FROM public.people WHERE id=pg_temp.fixture(13));
END;
$$;
-- A prospect-storage failure cannot leave a partial participant status change.
CREATE FUNCTION pg_temp.reject_event_interest() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Synthetic prospect storage failure'; END;
$$;
CREATE TRIGGER fixture_reject_event_interest BEFORE INSERT ON public.lead_intakes
FOR EACH ROW EXECUTE FUNCTION pg_temp.reject_event_interest();
SET LOCAL ROLE service_role;
DO $$
BEGIN
  BEGIN
    PERFORM public.operational_event_roster(pg_temp.fixture(1),pg_temp.fixture(30),'supabase',pg_temp.fixture(70),pg_temp.fixture(41),'interested');
    RAISE EXCEPTION 'Prospect failure did not abort';
  EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM='Synthetic prospect storage failure',SQLERRM; END;
  ASSERT public.operational_event_roster(pg_temp.fixture(1),pg_temp.fixture(30),'supabase',pg_temp.fixture(70))->'students'='[]'::jsonb;
END;
$$;
RESET ROLE;
-- Saved-event edits keep identity/roster and roll back every reservation on a
-- failed change. Run this block after migration 011.
DO $$
DECLARE state jsonb; original jsonb; result jsonb;
BEGIN
  SELECT d.state INTO state FROM public.operational_event_drafts d WHERE id=pg_temp.fixture(70);
  original:=state;
  state:=jsonb_set(state,'{activities,0,rooms}','["Hall"]');
  state:=jsonb_set(state,'{activities,0,room}','"Hall"');
  result:=public.check_operational_event_configuration(pg_temp.fixture(1),pg_temp.fixture(30),'supabase',pg_temp.fixture(70),state,1,true);
  ASSERT result->>'available'='true';
  ASSERT NOT EXISTS (SELECT 1 FROM public.operational_event_room_slots WHERE id=pg_temp.fixture(70));
  ASSERT (SELECT revision=1 FROM public.operational_event_drafts WHERE id=pg_temp.fixture(70));
  ASSERT NOT EXISTS (SELECT 1 FROM public.operational_event_draft_changes WHERE draft_id=pg_temp.fixture(70) AND revision=2);
  result:=public.update_operational_event_configuration(pg_temp.fixture(1),pg_temp.fixture(30),'supabase',pg_temp.fixture(70),state,1);
  ASSERT result->>'revision'='2';
  ASSERT result#>>'{event,room_id}'='hall';
  ASSERT (SELECT count(*) FROM public.operational_event_room_slots WHERE id=pg_temp.fixture(70))=2;
  PERFORM public.write_operational_event(pg_temp.fixture(1),pg_temp.fixture(30),'supabase',jsonb_build_object(
    'action','create','reason','Edit conflict test','id',pg_temp.fixture(71),'name','Other camp','event_type_id','camp',
    'location_id','location','room_id','room','starts_on',current_date,'starts_at','10:00','duration_minutes',60,'capacity',1));
  BEGIN
    PERFORM public.update_operational_event_configuration(pg_temp.fixture(1),pg_temp.fixture(30),'supabase',pg_temp.fixture(70),
      jsonb_set(state,'{activities,0,rooms}','["Studio"]'),2);
    RAISE EXCEPTION 'Conflicting room edit accepted';
  EXCEPTION WHEN exclusion_violation THEN NULL; END;
  ASSERT (SELECT count(*) FROM public.operational_event_room_slots WHERE id=pg_temp.fixture(70) AND room_id='hall')=2;
  ASSERT (SELECT d.revision=2 AND d.state#>>'{activities,0,rooms,0}'='Hall' FROM public.operational_event_drafts d WHERE id=pg_temp.fixture(70));
  BEGIN
    PERFORM public.update_operational_event_configuration(pg_temp.fixture(1),pg_temp.fixture(30),'supabase',pg_temp.fixture(70),original,1);
    RAISE EXCEPTION 'Stale event edit accepted';
  EXCEPTION WHEN SQLSTATE 'P0003' THEN NULL; END;
  BEGIN
    PERFORM public.update_operational_event_configuration(pg_temp.fixture(1),pg_temp.fixture(32),'supabase',pg_temp.fixture(70),original,2);
    RAISE EXCEPTION 'Reader edited event';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM public.manage_operational_event_staffing(pg_temp.fixture(1),pg_temp.fixture(30),'supabase',pg_temp.fixture(70),pg_temp.fixture(11),1,'assign');
  original:=state;
  state:=jsonb_set(state,'{dailySchedule,from}','"18:00"');
  state:=jsonb_set(state,'{dailySchedule,to}','"19:00"');
  BEGIN
    PERFORM public.update_operational_event_configuration(pg_temp.fixture(1),pg_temp.fixture(30),'supabase',pg_temp.fixture(70),state,2);
    RAISE EXCEPTION 'Unavailable assigned staff accepted';
  EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM='Outside staff availability',SQLERRM; END;
  ASSERT (SELECT d.state=original AND d.revision=2 FROM public.operational_event_drafts d WHERE id=pg_temp.fixture(70));
  ASSERT (SELECT starts_at=time '10:00' FROM public.operational_events WHERE id=pg_temp.fixture(70));
  state:=jsonb_set(original,'{dailySchedule,from}','"11:00"');
  state:=jsonb_set(state,'{dailySchedule,to}','"12:00"');
  PERFORM public.update_operational_event_configuration(pg_temp.fixture(1),pg_temp.fixture(30),'supabase',pg_temp.fixture(70),state,2);
  ASSERT (SELECT starts_at=time '11:00' FROM public.operational_admin_assignments WHERE event_id=pg_temp.fixture(70));
  PERFORM public.operational_event_roster(pg_temp.fixture(1),pg_temp.fixture(30),'supabase',pg_temp.fixture(70),pg_temp.fixture(40),'confirmed');
  PERFORM public.operational_event_roster(pg_temp.fixture(1),pg_temp.fixture(30),'supabase',pg_temp.fixture(70),pg_temp.fixture(41),'confirmed');
  BEGIN
    PERFORM public.update_operational_event_configuration(pg_temp.fixture(1),pg_temp.fixture(30),'supabase',pg_temp.fixture(70),
      jsonb_set(state,'{activities,0,capacity}','1'),3);
    RAISE EXCEPTION 'Confirmed participants lost capacity';
  EXCEPTION WHEN SQLSTATE 'P0004' THEN ASSERT SQLERRM='Capacity cannot be lower than the confirmed participant count.',SQLERRM; END;
  state:=jsonb_set(state,'{name}','"Edited camp"');
  PERFORM public.update_operational_event_configuration(pg_temp.fixture(1),pg_temp.fixture(30),'supabase',pg_temp.fixture(70),state,3);
  ASSERT (SELECT status='confirmed' FROM public.operational_event_students WHERE event_id=pg_temp.fixture(70) AND student_id=pg_temp.fixture(40));
  ASSERT (SELECT count(*) FROM public.lead_intakes WHERE payload->>'event_id'=pg_temp.fixture(70)::text)=1;
  -- A removed instructor retained in the saved editor data stays removed.
  SELECT d.state INTO state FROM public.operational_event_drafts d WHERE id=pg_temp.fixture(70);
  state:=jsonb_set(state,'{activities,0,teacher}','"Test 16"');
  PERFORM public.update_operational_event_configuration(pg_temp.fixture(1),pg_temp.fixture(30),'supabase',pg_temp.fixture(70),state,4);
  PERFORM public.manage_operational_event_staffing(pg_temp.fixture(1),pg_temp.fixture(30),'supabase',pg_temp.fixture(70),pg_temp.fixture(16),
    (SELECT staffing_revision FROM public.operational_events WHERE id=pg_temp.fixture(70)),'remove');
  PERFORM public.update_operational_event_configuration(pg_temp.fixture(1),pg_temp.fixture(30),'supabase',pg_temp.fixture(70),state,5);
  ASSERT NOT EXISTS (SELECT 1 FROM public.operational_admin_assignments a JOIN public.operational_admin_occurrences o ON o.assignment_id=a.id
    WHERE a.event_id=pg_temp.fixture(70) AND a.person_id=pg_temp.fixture(16) AND o.status='confirmed');
END;
$$;
-- Compare every synthetic application row, including timestamps and all audit
-- tables. Only this assertion helper reads as the fixture owner; writers below
-- execute directly as service_role, with the production table grants intact.
CREATE FUNCTION pg_temp.application_snapshot() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE relation record; rows jsonb; image jsonb:='{}';
BEGIN
  FOR relation IN SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND c.relkind IN ('r','p') ORDER BY c.relname LOOP
    EXECUTE format('SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY to_jsonb(r)::text),''[]''::jsonb) FROM public.%I r',relation.relname) INTO rows;
    image:=image||jsonb_build_object(relation.relname,rows);
  END LOOP;
  RETURN image;
END;
$$;
REVOKE ALL ON FUNCTION pg_temp.application_snapshot() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION pg_temp.application_snapshot() TO service_role;
SET LOCAL ROLE service_role;
DO $$
DECLARE saved jsonb; state jsonb; candidate jsonb; before_image jsonb; revision bigint;
BEGIN
  ASSERT current_user='service_role';
  ASSERT NOT has_table_privilege(current_user,'public.operational_event_drafts','UPDATE');
  ASSERT NOT has_table_privilege(current_user,'public.operational_events','UPDATE');
  saved:=public.manage_operational_event_draft(pg_temp.fixture(1),pg_temp.fixture(30),'supabase',pg_temp.fixture(70));
  state:=saved->'state'; revision:=(saved->>'revision')::bigint;
  before_image:=pg_temp.application_snapshot();
  candidate:=jsonb_set(jsonb_set(state,'{dailySchedule,from}','"12:00"'),'{dailySchedule,to}','"13:00"');
  ASSERT public.check_operational_event_configuration(pg_temp.fixture(1),pg_temp.fixture(30),'supabase',pg_temp.fixture(70),candidate,revision,true)->>'available'='true';
  ASSERT pg_temp.application_snapshot()=before_image,'Edit preflight changed application records';

  candidate:=pg_temp.configuration(80,'Test 16');
  candidate:=jsonb_set(jsonb_set(candidate,'{dailySchedule,from}','"14:00"'),'{dailySchedule,to}','"15:00"');
  ASSERT public.check_operational_event_configuration(pg_temp.fixture(1),pg_temp.fixture(30),'supabase',pg_temp.fixture(80),candidate,0,false)->>'available'='true';
  ASSERT pg_temp.application_snapshot()=before_image,'Booking preflight changed application records';

  candidate:=jsonb_set(jsonb_set(state,'{dailySchedule,from}','"18:00"'),'{dailySchedule,to}','"19:00"');
  BEGIN
    PERFORM public.update_operational_event_configuration(pg_temp.fixture(1),pg_temp.fixture(30),'supabase',pg_temp.fixture(70),candidate,revision);
    RAISE EXCEPTION 'Unavailable staff edit accepted';
  EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM='Outside staff availability',SQLERRM; END;
  ASSERT pg_temp.application_snapshot()=before_image,'Rejected staffing edit changed application records';
  BEGIN
    PERFORM public.check_operational_event_configuration(pg_temp.fixture(1),pg_temp.fixture(30),'supabase',pg_temp.fixture(70),candidate,revision,true);
    RAISE EXCEPTION 'Unavailable staff preflight accepted';
  EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM='Outside staff availability',SQLERRM; END;
  ASSERT pg_temp.application_snapshot()=before_image,'Rejected preflight changed application records';
  BEGIN
    PERFORM public.update_operational_event_configuration(pg_temp.fixture(1),pg_temp.fixture(30),'supabase',pg_temp.fixture(70),jsonb_set(state,'{activities,0,capacity}','1'),revision);
    RAISE EXCEPTION 'Capacity reduction accepted';
  EXCEPTION WHEN SQLSTATE 'P0004' THEN ASSERT SQLERRM='Capacity cannot be lower than the confirmed participant count.',SQLERRM; END;
  ASSERT pg_temp.application_snapshot()=before_image,'Rejected capacity edit changed application records';
  BEGIN
    PERFORM public.update_operational_event_configuration(pg_temp.fixture(1),pg_temp.fixture(30),'supabase',pg_temp.fixture(70),state,revision-1);
    RAISE EXCEPTION 'Stale edit accepted';
  EXCEPTION WHEN SQLSTATE 'P0003' THEN NULL; END;
  ASSERT pg_temp.application_snapshot()=before_image,'Rejected stale edit changed application records';
  BEGIN
    PERFORM public.update_operational_event_configuration(pg_temp.fixture(1),pg_temp.fixture(32),'supabase',pg_temp.fixture(70),state,revision);
    RAISE EXCEPTION 'Reader edit accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  ASSERT pg_temp.application_snapshot()=before_image,'Rejected reader edit changed application records';

  -- Availability was true above. Another booking can take the room before save;
  -- the real writer must check again and preserve the complete application state.
  PERFORM public.write_operational_event(pg_temp.fixture(1),pg_temp.fixture(30),'supabase',jsonb_build_object(
    'action','create','reason','Preflight race fixture','id',pg_temp.fixture(81),'name','Intervening booking','event_type_id','camp',
    'location_id','location','room_id','hall','starts_on',current_date,'starts_at','12:00','duration_minutes',60,'capacity',1));
  before_image:=pg_temp.application_snapshot();
  candidate:=jsonb_set(jsonb_set(state,'{dailySchedule,from}','"12:00"'),'{dailySchedule,to}','"13:00"');
  BEGIN
    PERFORM public.update_operational_event_configuration(pg_temp.fixture(1),pg_temp.fixture(30),'supabase',pg_temp.fixture(70),candidate,revision);
    RAISE EXCEPTION 'Save trusted outdated availability';
  EXCEPTION WHEN exclusion_violation THEN NULL; END;
  ASSERT pg_temp.application_snapshot()=before_image,'Rejected room edit changed application records';

  candidate:=jsonb_set(state,'{name}','"Service-role saved edit"');
  saved:=public.update_operational_event_configuration(pg_temp.fixture(1),pg_temp.fixture(30),'supabase',pg_temp.fixture(70),candidate,revision);
  ASSERT saved->>'revision'=(revision+1)::text;
  ASSERT saved#>>'{event,name}'='Service-role saved edit';
  ASSERT public.manage_operational_event_draft(pg_temp.fixture(1),pg_temp.fixture(30),'supabase',pg_temp.fixture(70))->'state'=candidate;
  ASSERT jsonb_array_length(public.operational_event_roster(pg_temp.fixture(1),pg_temp.fixture(30),'supabase',pg_temp.fixture(70))->'students')=2;
END;
$$;
RESET ROLE;
ROLLBACK;

