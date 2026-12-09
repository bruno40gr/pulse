-- Editing a duty is a `replace`: the writer cancels the old assignment, re-creates it, and validates the
-- whole admin calendar each time. On this school that exceeds the default statement timeout:
--
--   write_operational_admin(action => 'replace', ...) -> canceling statement due to statement timeout
--
-- PostgREST applies the function setting before starting the RPC statement. Setting it inside
-- the function body is too late. The other RPCs keep their normal timeout.
-- Nothing else changes: same arguments, same return, same authorisation inside the writer.

CREATE OR REPLACE FUNCTION public.edit_operational_admin(p_tenant uuid, p_actor uuid, p_auth_source text, p_proposal jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
SET statement_timeout = '120s'
AS $edit$
BEGIN
  RETURN public.write_operational_admin(p_tenant, p_actor, p_auth_source, p_proposal);
END
$edit$;

REVOKE ALL ON FUNCTION public.edit_operational_admin(uuid, uuid, text, jsonb) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.edit_operational_admin(uuid, uuid, text, jsonb) TO service_role;

DO $verify$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'edit_operational_admin' AND p.prosecdef
  ) THEN
    RAISE EXCEPTION 'edit_operational_admin did not install as SECURITY DEFINER';
  END IF;
END
$verify$;

NOTIFY pgrst, 'reload schema';
