-- Run with psql from the repository root against an empty disposable database only.
\set ON_ERROR_STOP on
CREATE ROLE anon;
CREATE ROLE authenticated;
CREATE ROLE service_role BYPASSRLS;
CREATE TABLE public.tenants (id uuid PRIMARY KEY);
CREATE TABLE public.people (id uuid PRIMARY KEY, tenant_id uuid, first_name text, last_name text);
CREATE TABLE public.students (id uuid PRIMARY KEY, tenant_id uuid, person_id uuid);
CREATE TABLE public.tenant_memberships (id uuid PRIMARY KEY, tenant_id uuid, status text, legacy_access_enabled boolean);
CREATE TABLE public.operational_admin_assignments (tenant_id uuid);
CREATE FUNCTION public.write_operational_admin(uuid,uuid,text,jsonb) RETURNS integer LANGUAGE sql AS 'SELECT 1';
CREATE FUNCTION public.operational_admin_gateway(uuid,uuid,text,text,jsonb,text) RETURNS integer LANGUAGE sql AS 'SELECT 1';
\i supabase/migrations/202612070003_enrollment_member_access.sql
\i supabase/migrations/202612080001_operational_events.sql
\i supabase/migrations/202612090001_operational_event_roster.sql
\i supabase/migrations/202612090002_operational_event_list.sql
\i supabase/migrations/202612090003_operational_event_student_search.sql

INSERT INTO public.tenants VALUES ('00000000-0000-0000-0000-000000000001'), ('00000000-0000-0000-0000-000000000002');
INSERT INTO public.tenant_memberships SELECT id, id, 'active', false FROM public.tenants;
INSERT INTO public.people
SELECT ('00000000-0000-0000-0001-00000000000' || n)::uuid,
  (CASE WHEN n = 4 THEN '00000000-0000-0000-0000-000000000002' ELSE '00000000-0000-0000-0000-000000000001' END)::uuid,
  'Student', n::text FROM generate_series(1, 4) n;
INSERT INTO public.students SELECT id, tenant_id, id FROM public.people;

CREATE FUNCTION public.fixture_id(n int) RETURNS uuid LANGUAGE sql IMMUTABLE
AS $$ SELECT ('00000000-0000-0000-0001-00000000000' || n)::uuid $$;
DO $$
DECLARE school uuid := '00000000-0000-0000-0000-000000000001';
BEGIN
  PERFORM public.write_operational_event(school, school, 'supabase',
    jsonb_build_object('id', public.fixture_id(5), 'action', 'create', 'reason', 'Test event', 'name', 'Workshop',
      'starts_on', '2027-01-02', 'starts_at', '10:00', 'duration_minutes', 60, 'capacity', 1));
  ASSERT public.list_operational_events(school, school, 'supabase') -> 0 ->> 'name' = 'Workshop';
  PERFORM public.operational_event_roster(school, school, 'supabase', public.fixture_id(5), public.fixture_id(1));
END $$;

\i supabase/migrations/202612090004_operational_event_participants.sql

SET ROLE service_role;
DO $$
DECLARE school uuid := '00000000-0000-0000-0000-000000000001';
  other uuid := '00000000-0000-0000-0000-000000000002';
  event uuid := public.fixture_id(5);
  roster jsonb;
  wait_time text;
BEGIN
  ASSERT NOT has_function_privilege('authenticated', 'public.operational_event_roster(uuid,uuid,text,uuid,uuid,text)', 'EXECUTE');
  ASSERT NOT has_table_privilege('service_role', 'public.operational_event_students', 'SELECT');
  roster := public.operational_event_roster(school, school, 'supabase', event) -> 'students';
  ASSERT roster -> 0 ->> 'status' = 'confirmed', 'Existing enrollment was not preserved';
  PERFORM public.operational_event_roster(school, school, 'supabase', event, public.fixture_id(2), 'prospect');
  PERFORM public.operational_event_roster(school, school, 'supabase', event, public.fixture_id(2), 'interested');
  BEGIN
    PERFORM public.operational_event_roster(school, school, 'supabase', event, public.fixture_id(2));
    RAISE EXCEPTION 'Overbooking accepted';
  EXCEPTION WHEN check_violation THEN ASSERT SQLERRM = 'This event is full'; END;
  roster := public.operational_event_roster(school, school, 'supabase', event, public.fixture_id(2), 'waitlisted') -> 'students';
  wait_time := roster -> 0 ->> 'waitlisted_at';
  PERFORM public.operational_event_roster(school, school, 'supabase', event, public.fixture_id(3), 'waitlisted');
  roster := public.operational_event_roster(school, school, 'supabase', event, public.fixture_id(2), 'waitlisted') -> 'students';
  ASSERT jsonb_array_length(roster) = 3 AND roster -> 0 ->> 'waitlisted_at' = wait_time
    AND roster -> 0 ->> 'student_id' = public.fixture_id(2)::text;
  ASSERT roster -> 1 ->> 'student_id' = public.fixture_id(3)::text;
  PERFORM public.operational_event_roster(school, school, 'supabase', event, public.fixture_id(1), 'interested');
  roster := public.operational_event_roster(school, school, 'supabase', event) -> 'students';
  ASSERT roster -> 0 ->> 'status' = 'waitlisted', 'A spot opening must not auto-promote';
  BEGIN
    PERFORM public.operational_event_roster(school, school, 'supabase', event, public.fixture_id(1), 'waitlisted');
    RAISE EXCEPTION 'Waitlisting accepted with space available';
  EXCEPTION WHEN check_violation THEN ASSERT SQLERRM = 'A spot is available'; END;
  PERFORM public.operational_event_roster(school, school, 'supabase', event, public.fixture_id(2));
  roster := public.search_operational_event_students(school, school, 'supabase', event, 'student');
  ASSERT jsonb_array_length(roster) = 3 AND roster -> 0 ->> 'status' = 'interested'
    AND roster -> 1 ->> 'enrolled' = 'true' AND roster -> 2 ->> 'status' = 'waitlisted';
  BEGIN
    PERFORM public.operational_event_roster(other, other, 'supabase', event);
    RAISE EXCEPTION 'Cross-school event read accepted';
  EXCEPTION WHEN no_data_found THEN NULL; END;
  BEGIN
    PERFORM public.operational_event_roster(school, school, 'supabase', event, public.fixture_id(4), 'prospect');
    RAISE EXCEPTION 'Cross-school student write accepted';
  EXCEPTION WHEN no_data_found THEN NULL; END;
END $$;