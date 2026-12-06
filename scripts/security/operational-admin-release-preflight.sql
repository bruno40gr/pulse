-- READ ONLY. Run against the intended database before approving 008 + 009.
-- Prints no people, school settings, credentials or booking data. No DDL/DML.
-- A passed dependency check is not approval to install, deploy or enable flags.
BEGIN READ ONLY;
SELECT current_database() AS database_name, current_setting('server_version') AS postgres_version;
WITH required(signature) AS (VALUES
  ('public.operational_onboarding_gateway(uuid,uuid,text,text,bigint,jsonb)'),
  ('public.operational_onboarding_owner(uuid,uuid,text)'),
  ('public.validate_operational_setup(uuid,jsonb)'),
  ('public.validate_operational_reservations(uuid,uuid)'),
  ('public.operational_calendar_unique_instant(timestamp without time zone,text)'),
  ('public.create_native_enrollment(uuid,uuid,text,jsonb)')
)
SELECT signature, to_regprocedure(signature) IS NOT NULL AS dependency_present FROM required ORDER BY signature;

WITH required(table_name,column_name,data_type) AS (VALUES
  ('academy_workspaces','tenant_id','uuid'),('academy_workspaces','revision','bigint'),
  ('academy_workspaces','state','jsonb'),('academy_workspaces','updated_at','timestamp with time zone'),
  ('academy_workspaces','updated_by','uuid'),('people','id','uuid'),('people','tenant_id','uuid'),
  ('instructors','person_id','uuid'),('instructors','tenant_id','uuid'),
  ('enrollments','instructor_person_id','uuid'),('enrollments','status','text'),
  ('operational_calendar_occurrences','wall_start','timestamp without time zone'),
  ('operational_calendar_occurrences','teacher_person_id','uuid'),
  ('operational_resource_bindings','location_id','text'),('operational_resource_bindings','room_id','text')
)
SELECT r.table_name,r.column_name,r.data_type AS expected_type,c.data_type AS actual_type,
  c.data_type IS NOT DISTINCT FROM r.data_type AS compatible
FROM required r LEFT JOIN information_schema.columns c ON c.table_schema='public' AND c.table_name=r.table_name AND c.column_name=r.column_name
ORDER BY r.table_name,r.column_name;

-- Before first install these should be absent; presence requires reconciliation,
-- never blindly replay a non-idempotent migration or drop existing work.
SELECT name,to_regclass('public.'||name) IS NOT NULL AS already_present
FROM (VALUES ('operational_admin_assignments'),('operational_admin_occurrences'),('operational_admin_changes')) names(name);
SELECT signature,to_regprocedure(signature) IS NOT NULL AS already_present
FROM (VALUES
  ('public.save_staff_work_settings(uuid,uuid,text,bigint,uuid,jsonb)'),
  ('public.validate_operational_reservations_before_admin(uuid,uuid)'),
  ('public.operational_admin_gateway(uuid,uuid,text,text,jsonb,text)')
) names(signature);

-- Private tables must retain RLS, and application roles must not gain raw access.
SELECT c.relname,c.relrowsecurity AS rls_enabled,
  has_table_privilege('authenticated',c.oid,'INSERT,UPDATE,DELETE') AS authenticated_can_write,
  has_table_privilege('service_role',c.oid,'INSERT,UPDATE,DELETE') AS service_role_can_write
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='public' AND c.relname IN ('operational_resource_bindings','operational_admin_assignments','operational_admin_occurrences','operational_admin_changes')
ORDER BY c.relname;
SELECT p.oid::regprocedure AS function_name,p.prosecdef AS security_definer,
  has_function_privilege('authenticated',p.oid,'EXECUTE') AS authenticated_can_execute,
  has_function_privilege('service_role',p.oid,'EXECUTE') AS service_role_can_execute
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname='public' AND p.proname IN ('save_staff_work_settings','operational_admin_gateway','write_operational_admin','validate_operational_admin')
ORDER BY p.proname;
SELECT t.tgname,pg_get_triggerdef(t.oid) AS definition FROM pg_trigger t
WHERE t.tgrelid=to_regclass('public.academy_workspaces') AND NOT t.tgisinternal AND t.tgname='operational_admin_settings';
ROLLBACK;