-- Run after the Events migrations in an isolated, empty rehearsal database.
\set ON_ERROR_STOP on
BEGIN;
CREATE FUNCTION pg_temp.fixture(n integer) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$
  SELECT ('ed770000-0000-0000-0000-' || lpad(n::text,12,'0'))::uuid
$$;
INSERT INTO public.tenants(id,name) VALUES (pg_temp.fixture(1),'Event test school'),(pg_temp.fixture(2),'Other test school');
INSERT INTO public.people(id,tenant_id,first_name,last_name)
SELECT pg_temp.fixture(n),pg_temp.fixture(CASE WHEN n=12 THEN 2 ELSE 1 END),'Test',n::text FROM generate_series(10,15) n;
INSERT INTO public.roles(id,tenant_id,key,name) VALUES
  (pg_temp.fixture(20),pg_temp.fixture(1),'owner','Owner'), (pg_temp.fixture(21),pg_temp.fixture(2),'owner','Owner'),
  (pg_temp.fixture(22),pg_temp.fixture(1),'reader','Reader');
INSERT INTO public.tenant_memberships(id,tenant_id,person_id,role_id,status) VALUES
  (pg_temp.fixture(30),pg_temp.fixture(1),pg_temp.fixture(10),pg_temp.fixture(20),'active'),
  (pg_temp.fixture(31),pg_temp.fixture(2),pg_temp.fixture(12),pg_temp.fixture(21),'active'),
  (pg_temp.fixture(32),pg_temp.fixture(1),pg_temp.fixture(15),pg_temp.fixture(22),'active');
INSERT INTO public.instructors(tenant_id,person_id) VALUES (pg_temp.fixture(1),pg_temp.fixture(11)),(pg_temp.fixture(2),pg_temp.fixture(12));
INSERT INTO public.students(id,tenant_id,person_id) VALUES
  (pg_temp.fixture(40),pg_temp.fixture(1),pg_temp.fixture(13)),(pg_temp.fixture(41),pg_temp.fixture(1),pg_temp.fixture(14));
INSERT INTO public.academy_workspaces(tenant_id,state,revision,updated_by) VALUES (pg_temp.fixture(1),
  jsonb_build_object('snapshot','{"data":{"demoSchool":false}}'::jsonb,'setup',jsonb_build_object(
    'school','[{"id":"school","values":{"timezone":"America/Los_Angeles"}}]'::jsonb,
    'locations','[{"id":"location","values":{"name":"School"},"rooms":[{"id":"room","name":"Studio","capacity":"10","serviceIds":[]}]}]'::jsonb,
    'teachers',jsonb_build_array(jsonb_build_object('id',pg_temp.fixture(11),'values',jsonb_build_object('name','Test 11','location','location','canPerformAdmin','no',
      'availability',(SELECT jsonb_agg(jsonb_build_object('day',n,'from',480,'to',1020))::text FROM generate_series(0,6) n)))),
    'services','[]'::jsonb,'policies','[]'::jsonb,'adminResponsibilities','[]'::jsonb,
    'calendarPolicy',jsonb_build_array(jsonb_build_object('id','policy','values',jsonb_build_object('policy',
      jsonb_build_object('version',1,'capacity_unit','everyone','series','[]'::jsonb,'blocks','[]'::jsonb,
        'commitments_reviewed_from',current_date,'commitments_reviewed_through',current_date+14)::text))))),0,pg_temp.fixture(30));
INSERT INTO public.operational_resource_bindings(tenant_id,location_id,room_id,calendar_location,calendar_room,reviewed_by)
VALUES(pg_temp.fixture(1),'location','room','School','Studio',pg_temp.fixture(30));
SET LOCAL ROLE service_role;
DO $$
DECLARE school uuid:=pg_temp.fixture(1); actor uuid:=pg_temp.fixture(30); event_id uuid:=pg_temp.fixture(50); result jsonb;
BEGIN
  ASSERT NOT has_function_privilege('authenticated','public.operational_event_staffing(uuid,uuid,text,uuid,uuid,bigint)','EXECUTE');
  ASSERT NOT has_table_privilege('service_role','public.operational_admin_assignments','UPDATE');
  PERFORM public.write_operational_event(school,actor,'supabase',jsonb_build_object('action','create','reason','Fixture','id',event_id,
    'name','Workshop','event_type_id','workshop','event_type_name','Workshop','location_id','location','room_id','room',
    'starts_on',current_date+7,'through_date',current_date+8,'starts_at','10:00','duration_minutes',60,'capacity',1));
  ASSERT jsonb_array_length(public.read_operational_event_calendar(school,actor,'supabase'))=2;
  ASSERT public.operational_event_staffing(school,actor,'supabase',event_id)->>'instructor_id' IS NULL;
  BEGIN
    PERFORM public.operational_event_staffing(school,pg_temp.fixture(32),'supabase',event_id,pg_temp.fixture(11),-1);
    RAISE EXCEPTION 'Reader could staff';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM public.operational_event_staffing(school,actor,'supabase',event_id,pg_temp.fixture(12),-1);
    RAISE EXCEPTION 'Foreign instructor accepted';
  EXCEPTION WHEN SQLSTATE 'P0004' THEN NULL; END;
  BEGIN
    PERFORM public.operational_event_staffing(pg_temp.fixture(2),pg_temp.fixture(31),'supabase',event_id);
    RAISE EXCEPTION 'Foreign event opened';
  EXCEPTION WHEN no_data_found THEN NULL; END;
  result:=public.operational_event_staffing(school,actor,'supabase',event_id,pg_temp.fixture(11),-1);
  ASSERT result->>'instructor_id'=pg_temp.fixture(11)::text;
  ASSERT public.operational_event_staffing(school,actor,'supabase',event_id)->>'revision'='0';
  ASSERT public.read_operational_event_calendar(school,actor,'supabase')->1->>'instructor_id'=pg_temp.fixture(11)::text;
  ASSERT public.read_operational_event_calendar(pg_temp.fixture(2),pg_temp.fixture(31),'supabase')='[]'::jsonb;
  ASSERT public.operational_admin_gateway(school,actor,'supabase','read')->'assignments'='[]'::jsonb;
  PERFORM public.operational_event_roster(school,actor,'supabase',event_id,pg_temp.fixture(40),'confirmed');
  BEGIN
    PERFORM public.operational_event_roster(school,actor,'supabase',event_id,pg_temp.fixture(41),'confirmed');
    RAISE EXCEPTION 'Expected a full event';
  EXCEPTION WHEN check_violation THEN ASSERT SQLERRM='This event is full'; END;
  PERFORM public.operational_event_roster(school,actor,'supabase',event_id,pg_temp.fixture(41),'waitlisted');
  result:=public.operational_event_roster(school,actor,'supabase',event_id)->'students';
  ASSERT result @> '[{"status":"waitlisted"},{"status":"confirmed"}]'::jsonb;
  PERFORM public.write_operational_event(school,actor,'supabase',jsonb_build_object('action','cancel','id',event_id,'reason','Fixture cancel','revision',0));
  ASSERT public.read_operational_event_calendar(school,actor,'supabase')='[]'::jsonb;
END;
$$;
RESET ROLE;
DO $$ BEGIN
  ASSERT (SELECT count(*) FROM public.operational_admin_changes WHERE tenant_id=pg_temp.fixture(1))=2;
  ASSERT (SELECT count(*) FROM public.operational_admin_occurrences WHERE tenant_id=pg_temp.fixture(1) AND status='cancelled')=2;
END $$;
ROLLBACK;