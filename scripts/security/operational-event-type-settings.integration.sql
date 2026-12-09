-- Run against the retained operational workspace schema in disposable Postgres.
\set ON_ERROR_STOP on
BEGIN;
CREATE FUNCTION pg_temp.fixture(n integer) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$
  SELECT ('ed780000-0000-0000-0000-' || lpad(n::text,12,'0'))::uuid
$$;
INSERT INTO public.tenants(id,name) VALUES (pg_temp.fixture(1),'Event catalogue school');
INSERT INTO public.people(id,tenant_id,first_name,last_name) VALUES
  (pg_temp.fixture(10),pg_temp.fixture(1),'Test','Owner'),
  (pg_temp.fixture(11),pg_temp.fixture(1),'Test','Staff');
INSERT INTO public.roles(id,tenant_id,key,name) VALUES
  (pg_temp.fixture(20),pg_temp.fixture(1),'owner','Owner'),
  (pg_temp.fixture(21),pg_temp.fixture(1),'admin','Admin');
INSERT INTO public.permissions(key,description) VALUES ('staff.manage','Manage staff') ON CONFLICT (key) DO NOTHING;
INSERT INTO public.role_permissions(role_id,permission_id)
  SELECT pg_temp.fixture(21),id FROM public.permissions WHERE key='staff.manage';
INSERT INTO public.tenant_memberships(id,tenant_id,person_id,role_id,status) VALUES
  (pg_temp.fixture(30),pg_temp.fixture(1),pg_temp.fixture(10),pg_temp.fixture(20),'active'),
  (pg_temp.fixture(31),pg_temp.fixture(1),pg_temp.fixture(11),pg_temp.fixture(21),'active');
INSERT INTO public.academy_workspaces(tenant_id,state,revision) VALUES (pg_temp.fixture(1),
  '{"snapshot":{"data":{"demoSchool":false}},"setup":{"school":[],"services":[],"locations":[],"calendarPolicy":[],"eventTypes":[]}}',7);

DO $$
DECLARE
  school uuid := pg_temp.fixture(1);
  draft jsonb;
  original jsonb;
  receipt jsonb;
BEGIN
  SELECT state INTO STRICT original FROM public.academy_workspaces WHERE tenant_id=school;
  draft := jsonb_set(original,'{setup,eventTypes}',
    '[{"id":"performance","values":{"name":"Performances","description":"A recital","enabled":"Yes"}}]');

  SET LOCAL ROLE service_role;
  BEGIN
    PERFORM public.save_authorized_academy_workspace(school,pg_temp.fixture(31),'supabase',7,draft);
    RAISE EXCEPTION 'Staff catalogue edit was accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  BEGIN
    PERFORM public.save_authorized_academy_workspace(school,pg_temp.fixture(30),'supabase',7,
      jsonb_set(draft,'{setup,calendarPolicy}','[{"id":"unreviewed"}]'));
    RAISE EXCEPTION 'Unreviewed Calendar settings were accepted';
  EXCEPTION WHEN raise_exception THEN
    ASSERT SQLERRM='Use owner scheduling onboarding to review resource settings', SQLERRM;
  END;

  receipt := public.save_authorized_academy_workspace(school,pg_temp.fixture(30),'supabase',7,draft);
  ASSERT receipt->>'revision'='8';
  receipt := public.save_authorized_academy_workspace(school,pg_temp.fixture(30),'supabase',7,original);
  ASSERT receipt->>'conflict'='true';
  RESET ROLE;

  ASSERT (SELECT state=draft AND revision=8 AND updated_by=pg_temp.fixture(30)
    FROM public.academy_workspaces WHERE tenant_id=school);
END;
$$;
ROLLBACK;