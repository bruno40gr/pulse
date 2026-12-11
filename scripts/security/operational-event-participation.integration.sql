-- Run after the participation migration in a disposable database; all fixtures roll back.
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
DO $$
DECLARE school uuid:=pg_temp.fixture(1); actor uuid:=pg_temp.fixture(30); event uuid:=pg_temp.fixture(50); result jsonb; config jsonb;
BEGIN
  PERFORM public.book_operational_event_draft(school,actor,'supabase',event,pg_temp.configuration(50),0);
  UPDATE public.operational_event_sessions SET capacity=1 WHERE tenant_id=school AND event_id=event;
  ASSERT NOT has_table_privilege('service_role','public.operational_event_messages','SELECT');
  ASSERT NOT has_function_privilege('authenticated','public.manage_operational_event_participation(uuid,uuid,text,uuid,jsonb)','EXECUTE');
  result:=public.manage_operational_event_participation(school,actor,'supabase',event,jsonb_build_object('action','participant','student_id',pg_temp.fixture(40),'session_id','music','status','confirmed'));
  ASSERT result#>>'{students,0,session_id}'='music';
  -- Attendance belongs to one booked date and session, with an explicit absent outcome.
  result:=public.manage_operational_event_roster(school,actor,'supabase',event);
  ASSERT jsonb_array_length(result->'dates')=2;
  ASSERT jsonb_array_length(result->'attendance')=0;
  ASSERT result#>'{students,0,enrollments}'='[]'::jsonb;
  PERFORM public.manage_operational_event_roster(school,actor,'supabase',event,
    jsonb_build_object('action','attendance','student_id',pg_temp.fixture(40),'session_id','music','date',current_date,'status','Present'));
  PERFORM public.manage_operational_event_roster(school,actor,'supabase',event,
    jsonb_build_object('action','attendance','student_id',pg_temp.fixture(40),'session_id','music','date',current_date+7,'status','No-show'));
  ASSERT (SELECT count(*)=2 FROM public.operational_event_attendance WHERE tenant_id=school AND event_id=event);
  ASSERT (SELECT status='Present' FROM public.operational_event_attendance WHERE tenant_id=school AND event_id=event AND date=current_date);
  ASSERT NOT has_table_privilege('service_role','public.operational_event_attendance','SELECT');
  ASSERT NOT has_function_privilege('authenticated','public.manage_operational_event_roster(uuid,uuid,text,uuid,jsonb)','EXECUTE');
  BEGIN
    PERFORM public.manage_operational_event_roster(pg_temp.fixture(2),actor,'supabase',event);
    RAISE EXCEPTION 'Foreign tenant attendance exposed';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM<>'Enrolment requires a membership of this school' THEN RAISE; END IF;
  END;
  BEGIN
    PERFORM public.manage_operational_event_roster(school,pg_temp.fixture(32),'supabase',event);
    RAISE EXCEPTION 'Reader attendance exposed';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM public.manage_operational_event_roster(school,actor,'supabase',event,
      jsonb_build_object('action','attendance','student_id',pg_temp.fixture(40),'session_id','art','date',current_date,'status','Present'));
    RAISE EXCEPTION 'Wrong session accepted';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN
    PERFORM public.manage_operational_event_roster(school,actor,'supabase',event,
      jsonb_build_object('action','attendance','student_id',pg_temp.fixture(40),'session_id','music','date',current_date+1,'status','Present'));
    RAISE EXCEPTION 'Unbooked date accepted';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  -- The other session may confirm independently, despite the event-wide minimum.
  result:=public.manage_operational_event_participation(school,actor,'supabase',event,jsonb_build_object('action','participant','student_id',pg_temp.fixture(41),'session_id','art','status','confirmed'));
  ASSERT jsonb_array_length(result->'students')=2;
  BEGIN
    PERFORM public.manage_operational_event_roster(school,actor,'supabase',event,
      jsonb_build_object('action','attendance','student_id',pg_temp.fixture(41),'session_id','music','date',current_date,'status','No-show'));
    RAISE EXCEPTION 'Other session participant accepted';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  result:=public.manage_operational_event_participation(school,actor,'supabase',event,jsonb_build_object('action','participant','student_id',pg_temp.fixture(41),'session_id','music'));
  ASSERT (SELECT status='waitlisted' FROM public.operational_event_students WHERE tenant_id=school AND event_id=event AND student_id=pg_temp.fixture(41));
  BEGIN
    PERFORM public.manage_operational_event_roster(school,actor,'supabase',event,
      jsonb_build_object('action','attendance','student_id',pg_temp.fixture(41),'session_id','music','date',current_date,'status','Present'));
    RAISE EXCEPTION 'Waitlisted attendance accepted';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  result:=public.manage_operational_event_participation(school,actor,'supabase',event,jsonb_build_object('action','participant','student_id',pg_temp.fixture(41),'session_id',NULL));
  ASSERT (SELECT status='waitlisted' FROM public.operational_event_students WHERE tenant_id=school AND event_id=event AND student_id=pg_temp.fixture(41));
  result:=public.manage_operational_event_participation(school,actor,'supabase',event,jsonb_build_object('action','participant','student_id',pg_temp.fixture(40),'attended',true));
  ASSERT result#>>'{students,0,attended}'='true';
  PERFORM public.operational_event_roster(school,actor,'supabase',event,pg_temp.fixture(40),'awaiting_payment');
  result:=public.operational_event_roster(school,actor,'supabase',event);
  ASSERT result#>>'{students,0,attended}'='false';
  BEGIN
    PERFORM public.manage_operational_event_participation(school,actor,'supabase',event,jsonb_build_object('action','participant','student_id',pg_temp.fixture(40),'attended',true));
    RAISE EXCEPTION 'Unconfirmed attendance accepted';
  EXCEPTION WHEN check_violation THEN ASSERT SQLERRM='Only confirmed participants can check in'; END;
  PERFORM public.operational_event_roster(school,actor,'supabase',event,pg_temp.fixture(40),'awaiting_approval');
  PERFORM public.operational_event_roster(school,actor,'supabase',event,pg_temp.fixture(40),'cancelled');
  BEGIN
    PERFORM public.manage_operational_event_participation(school,actor,'supabase',event,jsonb_build_object('action','participant','student_id',pg_temp.fixture(40),'session_id','other-event-session'));
    RAISE EXCEPTION 'Unknown session accepted';
  EXCEPTION WHEN no_data_found THEN NULL; END;
  BEGIN
    PERFORM public.manage_operational_event_participation(pg_temp.fixture(2),pg_temp.fixture(31),'supabase',event);
    RAISE EXCEPTION 'Cross-tenant event accepted';
  EXCEPTION WHEN no_data_found THEN NULL; END;
  BEGIN
    PERFORM public.manage_operational_event_participation(school,pg_temp.fixture(32),'supabase',event);
    RAISE EXCEPTION 'Reader accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  result:=public.manage_operational_event_participation(school,actor,'supabase',event,jsonb_build_object('action','message','message','Exact draft'||chr(10)||'Not sent','revision',0));
  ASSERT result->>'message'='Exact draft'||chr(10)||'Not sent' AND result->>'message_revision'='1';
  BEGIN
    PERFORM public.manage_operational_event_participation(school,actor,'supabase',event,jsonb_build_object('action','message','message','Stale overwrite','revision',0));
    RAISE EXCEPTION 'Stale overwrite accepted';
  EXCEPTION WHEN SQLSTATE 'P0003' THEN NULL; END;
  result:=public.manage_operational_event_participation(school,actor,'supabase',event,jsonb_build_object('action','message','message','','revision',1));
  ASSERT result->>'message'='' AND result->>'message_revision'='2';
  -- Configuration preserves assignments and validates occupied session limits.
  PERFORM public.operational_event_roster(school,actor,'supabase',event,pg_temp.fixture(40),'confirmed');
  config:=jsonb_set(jsonb_set(pg_temp.configuration(50),'{activities,0,capacity}','1'::jsonb),'{activities,1,capacity}','1'::jsonb);
  PERFORM public.update_operational_event_configuration(school,actor,'supabase',event,config,1);
  ASSERT (public.operational_event_roster(school,actor,'supabase',event)#>>'{students,0,session_id}')='music';
  BEGIN
    PERFORM public.update_operational_event_configuration(school,actor,'supabase',event,jsonb_set(config,'{activities}',jsonb_build_array(config#>'{activities,1}')),2);
    RAISE EXCEPTION 'Assigned session removed';
  EXCEPTION WHEN SQLSTATE 'P0004' THEN NULL; END;
  -- Run actual writes as the application database role, without table access.
  SET LOCAL ROLE service_role;
  result:=public.manage_operational_event_participation(school,actor,'supabase',event,jsonb_build_object('action','message','message','Service role draft','revision',2));
  ASSERT result->>'message_revision'='3';
  BEGIN
    PERFORM public.manage_operational_event_participation(school,actor,'supabase',event,jsonb_build_object('action','participant','student_id',pg_temp.fixture(12),'status','confirmed'));
    RAISE EXCEPTION 'Cross-school student accepted';
  EXCEPTION WHEN no_data_found THEN NULL; END;
  RESET ROLE;
  PERFORM public.operational_event_roster(school,actor,'supabase',event,pg_temp.fixture(40),'removed');
  ASSERT jsonb_array_length(public.operational_event_roster(school,actor,'supabase',event)->'students')=1;
  -- Interest alone never reserves capacity or queues a person.
  PERFORM public.operational_event_roster(school,actor,'supabase',event,pg_temp.fixture(41),'interested');
  ASSERT NOT EXISTS(SELECT 1 FROM public.operational_event_students WHERE tenant_id=school AND event_id=event AND status='waitlisted');
  PERFORM public.operational_event_roster(school,actor,'supabase',event,pg_temp.fixture(40),'confirmed');
  PERFORM public.operational_event_roster(school,actor,'supabase',event,pg_temp.fixture(41),'confirmed');
  ASSERT (SELECT status='waitlisted' FROM public.operational_event_students WHERE tenant_id=school AND event_id=event AND student_id=pg_temp.fixture(41));
  -- Missing setting means manual promotion for existing schools.
  PERFORM public.operational_event_roster(school,actor,'supabase',event,pg_temp.fixture(40),'removed');
  ASSERT (SELECT status='waitlisted' FROM public.operational_event_students WHERE tenant_id=school AND event_id=event AND student_id=pg_temp.fixture(41));
  UPDATE public.academy_workspaces SET state=jsonb_set(state,'{setup,eventTypes,0,values,autoPromoteWaitlist}','"Yes"'::jsonb) WHERE tenant_id=school;
  -- Read-only loading cannot promote; the next enrollment reconciles the queue first.
  PERFORM public.operational_event_roster(school,actor,'supabase',event);
  ASSERT (SELECT status='waitlisted' FROM public.operational_event_students WHERE tenant_id=school AND event_id=event AND student_id=pg_temp.fixture(41));
  PERFORM public.operational_event_roster(school,actor,'supabase',event,pg_temp.fixture(40),'confirmed');
  ASSERT (SELECT status='confirmed' AND waitlisted_at IS NULL FROM public.operational_event_students WHERE tenant_id=school AND event_id=event AND student_id=pg_temp.fixture(41));
  ASSERT (SELECT status='waitlisted' FROM public.operational_event_students WHERE tenant_id=school AND event_id=event AND student_id=pg_temp.fixture(40));
  PERFORM public.operational_event_roster(school,actor,'supabase',event,pg_temp.fixture(41),'removed');
  ASSERT (SELECT status='confirmed' FROM public.operational_event_students WHERE tenant_id=school AND event_id=event AND student_id=pg_temp.fixture(40));
  -- Two queued people retain FIFO order, and prospects never auto-promote.
  INSERT INTO public.students(id,tenant_id,person_id) VALUES(pg_temp.fixture(42),school,pg_temp.fixture(15)),(pg_temp.fixture(43),school,pg_temp.fixture(16));
  PERFORM public.manage_operational_event_participation(school,actor,'supabase',event,jsonb_build_object('action','participant','student_id',pg_temp.fixture(41),'session_id','music','status','confirmed'));
  PERFORM public.manage_operational_event_participation(school,actor,'supabase',event,jsonb_build_object('action','participant','student_id',pg_temp.fixture(42),'session_id','music','status','confirmed'));
  PERFORM public.manage_operational_event_participation(school,actor,'supabase',event,jsonb_build_object('action','participant','student_id',pg_temp.fixture(43),'session_id','music','status','interested'));
  PERFORM public.operational_event_roster(school,actor,'supabase',event,pg_temp.fixture(40),'removed');
  ASSERT (SELECT status='confirmed' FROM public.operational_event_students WHERE tenant_id=school AND event_id=event AND student_id=pg_temp.fixture(41));
  ASSERT (SELECT status='waitlisted' FROM public.operational_event_students WHERE tenant_id=school AND event_id=event AND student_id=pg_temp.fixture(42));
  PERFORM public.operational_event_roster(school,actor,'supabase',event,pg_temp.fixture(41),'removed');
  ASSERT (SELECT status='confirmed' FROM public.operational_event_students WHERE tenant_id=school AND event_id=event AND student_id=pg_temp.fixture(42));
  ASSERT (SELECT status='interested' FROM public.operational_event_students WHERE tenant_id=school AND event_id=event AND student_id=pg_temp.fixture(43));
  ASSERT NOT has_function_privilege('service_role','public.promote_operational_event_waitlist(uuid,uuid)','EXECUTE');
  -- Whole-event students have independent outcomes for simultaneous sessions too.
  UPDATE public.operational_event_sessions SET capacity=10 WHERE tenant_id=school AND event_id=event;
  PERFORM public.manage_operational_event_participation(school,actor,'supabase',event,
    jsonb_build_object('action','participant','student_id',pg_temp.fixture(42),'session_id',NULL,'status','confirmed'));
  PERFORM public.manage_operational_event_roster(school,actor,'supabase',event,
    jsonb_build_object('action','attendance','student_id',pg_temp.fixture(42),'session_id','music','date',current_date,'status','Present'));
  PERFORM public.manage_operational_event_roster(school,actor,'supabase',event,
    jsonb_build_object('action','attendance','student_id',pg_temp.fixture(42),'session_id','art','date',current_date,'status','No-show'));
  ASSERT (SELECT status='Present' FROM public.operational_event_attendance WHERE tenant_id=school AND event_id=event AND student_id=pg_temp.fixture(42) AND session_id='music' AND date=current_date);
  ASSERT (SELECT status='No-show' FROM public.operational_event_attendance WHERE tenant_id=school AND event_id=event AND student_id=pg_temp.fixture(42) AND session_id='art' AND date=current_date);

END $$;
ROLLBACK;
