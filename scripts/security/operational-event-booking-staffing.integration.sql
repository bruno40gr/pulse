-- Run after migration 007 in a disposable database; all fixtures roll back.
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

CREATE FUNCTION pg_temp.book(n integer,day_offset integer,start_time text DEFAULT '10:00') RETURNS jsonb LANGUAGE sql AS $$
  SELECT public.write_operational_event(pg_temp.fixture(1),pg_temp.fixture(30),'supabase',jsonb_build_object(
    'action','create','reason','Fixture booking','id',pg_temp.fixture(n),'name','Camp '||n,'event_type_id','camp','event_type_name','Untrusted label',
    'location_id','location','room_id','room','starts_on',current_date+day_offset,'through_date',current_date+day_offset+1,
    'starts_at',start_time,'duration_minutes',60,'capacity',1))
$$;
SET LOCAL ROLE service_role;
DO $$
DECLARE school uuid:=pg_temp.fixture(1); actor uuid:=pg_temp.fixture(30); event_id uuid:=pg_temp.fixture(50); result jsonb;
BEGIN
  ASSERT NOT has_function_privilege('authenticated','public.manage_operational_event_staffing(uuid,uuid,text,uuid,uuid,bigint,text)','EXECUTE');
  ASSERT NOT has_function_privilege('service_role','public.operational_event_staffing(uuid,uuid,text,uuid,uuid,bigint)','EXECUTE');
  ASSERT NOT has_table_privilege('service_role','public.operational_admin_assignments','UPDATE');
  result:=pg_temp.book(50,7);
  ASSERT result->>'minimum_staff'='2' AND result->>'event_type_name'='Winter Camp';
  ASSERT jsonb_array_length(public.read_operational_event_calendar(school,actor,'supabase'))=2;
  ASSERT public.read_operational_event_calendar(school,actor,'supabase')->0->'instructor_ids'='[]'::jsonb;
  ASSERT public.manage_operational_event_staffing(school,actor,'supabase',event_id)->'assigned'='[]'::jsonb;
  -- Participants are usable while staffing remains pending.
  PERFORM public.operational_event_roster(school,actor,'supabase',event_id,pg_temp.fixture(40),'confirmed');
  PERFORM public.operational_event_roster(school,actor,'supabase',event_id,pg_temp.fixture(41),'waitlisted');
  ASSERT jsonb_array_length(public.operational_event_roster(school,actor,'supabase',event_id)->'students')=2;
  BEGIN
    PERFORM pg_temp.book(51,8,'10:30');
    RAISE EXCEPTION 'Overlapping second day accepted';
  EXCEPTION WHEN exclusion_violation THEN NULL; END;
  -- Back-to-back bookings on the same day are allowed.
  PERFORM pg_temp.book(52,7,'11:00');
  PERFORM pg_temp.book(55,7,'18:00');
  BEGIN
    PERFORM public.manage_operational_event_staffing(school,actor,'supabase',pg_temp.fixture(55),pg_temp.fixture(11),0,'assign');
    RAISE EXCEPTION 'Unavailable instructor accepted';
  EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM='Outside staff availability',SQLERRM; END;
  ASSERT public.manage_operational_event_staffing(school,actor,'supabase',pg_temp.fixture(55))->'assigned'='[]'::jsonb;
  BEGIN
    PERFORM pg_temp.book(53,15);
    RAISE EXCEPTION 'Unreviewed date accepted';
  EXCEPTION WHEN SQLSTATE 'P0004' THEN NULL; END;
  BEGIN
    PERFORM public.manage_operational_event_staffing(school,pg_temp.fixture(32),'supabase',event_id,pg_temp.fixture(11),0,'assign');
    RAISE EXCEPTION 'Reader could staff';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM public.manage_operational_event_staffing(school,actor,'supabase',event_id,pg_temp.fixture(12),0,'assign');
    RAISE EXCEPTION 'Foreign instructor accepted';
  EXCEPTION WHEN SQLSTATE 'P0004' THEN NULL; END;
  BEGIN
    PERFORM public.manage_operational_event_staffing(pg_temp.fixture(2),pg_temp.fixture(31),'supabase',event_id);
    RAISE EXCEPTION 'Foreign event opened';
  EXCEPTION WHEN no_data_found THEN NULL; END;
  result:=public.manage_operational_event_staffing(school,actor,'supabase',event_id,pg_temp.fixture(11),0,'assign');
  ASSERT jsonb_array_length(result->'assigned')=1 AND result->>'revision'='1';
  BEGIN
    PERFORM public.manage_operational_event_staffing(school,actor,'supabase',event_id,pg_temp.fixture(16),0,'assign');
    RAISE EXCEPTION 'Stale staffing accepted';
  EXCEPTION WHEN SQLSTATE 'P0003' THEN NULL; END;
  result:=public.manage_operational_event_staffing(school,actor,'supabase',event_id,pg_temp.fixture(16),1,'assign');
  ASSERT jsonb_array_length(result->'assigned')=2;
  ASSERT jsonb_array_length(public.read_operational_event_calendar(school,actor,'supabase')->0->'instructor_ids')=2;
  ASSERT jsonb_array_length(public.read_operational_event_calendar(school,actor,'supabase'))=6;
  result:=public.manage_operational_event_staffing(school,actor,'supabase',event_id,pg_temp.fixture(16),2,'remove');
  ASSERT jsonb_array_length(result->'assigned')=1;
  result:=public.manage_operational_event_staffing(school,actor,'supabase',event_id,pg_temp.fixture(16),3,'assign');
  ASSERT jsonb_array_length(result->'assigned')=2;
  ASSERT public.operational_admin_gateway(school,actor,'supabase','read')->'assignments'='[]'::jsonb;
  PERFORM public.write_operational_event(school,actor,'supabase',jsonb_build_object('action','cancel','id',event_id,'reason','Fixture cancel','revision',0));
  ASSERT jsonb_array_length(public.read_operational_event_calendar(school,actor,'supabase'))=4;
END;
$$;
RESET ROLE;
DO $$
BEGIN
  ASSERT NOT EXISTS (SELECT 1 FROM public.operational_admin_occurrences WHERE tenant_id=pg_temp.fixture(1) AND status='confirmed');
  ASSERT (SELECT count(*) FROM public.operational_admin_changes WHERE tenant_id=pg_temp.fixture(1))=6;
  ASSERT (SELECT before_image->>'status'='scheduled' AND after_image->>'status'='cancelled' FROM public.operational_event_changes
    WHERE tenant_id=pg_temp.fixture(1) AND event_id=pg_temp.fixture(50) AND reason='Fixture cancel');
  -- Saved type edits apply only to future events.
  UPDATE public.academy_workspaces SET state=jsonb_set(state,'{setup,eventTypes,0,values,minimumStaff}','"4"') WHERE tenant_id=pg_temp.fixture(1);
  ASSERT (SELECT minimum_staff FROM public.operational_events WHERE id=pg_temp.fixture(50))=2;
  ASSERT pg_temp.book(54,10)->>'minimum_staff'='4';
  -- A later lesson cannot take an unstaffed event's reserved room. Calling the
  -- existing shared validator also covers duty/settings and recurrence callers.
  BEGIN
    INSERT INTO public.enrollments(id,tenant_id,student_id) VALUES(pg_temp.fixture(60),pg_temp.fixture(1),pg_temp.fixture(40));
    INSERT INTO public.operational_calendar_series(id,tenant_id,enrollment_id,student_id,source_subscription_id,source_client_id,
      source_staff_id,source_evidence,proposal_sha256,timezone,starts_on,through_date)
    VALUES(pg_temp.fixture(61),pg_temp.fixture(1),pg_temp.fixture(60),pg_temp.fixture(40),'fixture','fixture','fixture','{}',repeat('a',64),
      'America/Los_Angeles',current_date+10,current_date+11);
    INSERT INTO public.operational_calendar_occurrences(tenant_id,series_id,original_date,wall_start,duration_minutes,teacher_person_id,location,room)
    VALUES(pg_temp.fixture(1),pg_temp.fixture(61),current_date+10,(current_date+10)+time '10:00',60,pg_temp.fixture(11),'School','Studio');
    PERFORM public.validate_operational_admin(pg_temp.fixture(1));
    RAISE EXCEPTION 'Lesson took reserved event room';
  EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM='Calendar resource overlap',SQLERRM; END;
  -- An event cannot take an existing lesson's room either.
  BEGIN
    INSERT INTO public.enrollments(id,tenant_id,student_id) VALUES(pg_temp.fixture(60),pg_temp.fixture(1),pg_temp.fixture(40));
    INSERT INTO public.operational_calendar_series(id,tenant_id,enrollment_id,student_id,source_subscription_id,source_client_id,
      source_staff_id,source_evidence,proposal_sha256,timezone,starts_on,through_date)
    VALUES(pg_temp.fixture(61),pg_temp.fixture(1),pg_temp.fixture(60),pg_temp.fixture(40),'fixture','fixture','fixture','{}',repeat('a',64),
      'America/Los_Angeles',current_date+12,current_date+13);
    INSERT INTO public.operational_calendar_occurrences(tenant_id,series_id,original_date,wall_start,duration_minutes,teacher_person_id,location,room)
    VALUES(pg_temp.fixture(1),pg_temp.fixture(61),current_date+12,(current_date+12)+time '10:00',60,pg_temp.fixture(11),'School','Studio');
    PERFORM pg_temp.book(56,12);
    RAISE EXCEPTION 'Event took lesson room';
  EXCEPTION WHEN exclusion_violation THEN NULL; END;
END;
$$;
ROLLBACK;