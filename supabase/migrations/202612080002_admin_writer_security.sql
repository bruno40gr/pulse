-- The admin duty writer exists and validates fourteen rules, but it runs with the caller's privileges
-- (plain `LANGUAGE plpgsql`, no SECURITY DEFINER), while the admin tables are sealed from every role:
--
--   write_operational_admin(...) -> 42501 permission denied for table operational_admin_assignments
--
-- So the writer could never write anything, whoever called it. Granting table privileges to the server
-- role would fix the symptom by bypassing the writer's own validation, which is exactly backwards.
-- Instead the function runs as its owner; who may call it is unchanged, and it keeps its own gate:
-- the first thing it does is `operational_onboarding_gateway(..., 'read')`, which refuses any actor
-- that is not an active owner of that school.
--
-- No table grant is added. No policy is added. No other function changes.

ALTER FUNCTION public.write_operational_admin(uuid, uuid, text, jsonb) SECURITY DEFINER;
ALTER FUNCTION public.write_operational_admin(uuid, uuid, text, jsonb) SET search_path = pg_catalog, public;

DO $verify$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'write_operational_admin' AND p.prosecdef
  ) THEN
    RAISE EXCEPTION 'write_operational_admin did not become SECURITY DEFINER';
  END IF;
END
$verify$;
