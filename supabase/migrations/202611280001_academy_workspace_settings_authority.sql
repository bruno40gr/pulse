BEGIN;

-- UNAPPLIED. Requires the canonical account foundation and workspace migration.
-- This gate has only been reconciled with the canonical revision writer. Installing
-- it over retained operational wrappers introduces reversed locks and different
-- setup authority. Refuse before creating functions or changing any grants.
DO $preflight$
BEGIN
  IF to_regprocedure('public.save_academy_workspace_before_operational_policy(uuid,uuid,bigint,jsonb)') IS NOT NULL OR
     to_regprocedure('public.operational_onboarding_gateway(uuid,uuid,text,text,bigint,jsonb)') IS NOT NULL OR
     to_regclass('public.operational_resource_bindings') IS NOT NULL OR
     to_regclass('public.operational_calendar_series') IS NOT NULL THEN
    RAISE EXCEPTION 'Workspace authority migration requires operational-policy and lock-order reconciliation' USING ERRCODE='55000';
  END IF;
END;
$preflight$;

-- Keep the existing revision writer private: callers must use the authorized gate.
CREATE FUNCTION public.save_authorized_academy_workspace(
  p_tenant uuid, p_actor uuid, p_auth_source text, p_revision bigint, p_state jsonb
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE
  member_status text;
  legacy_enabled boolean;
  role_key text;
  actor_role uuid;
  current_revision bigint;
  current_state jsonb;
  may_manage boolean := false;
BEGIN
  -- A later, out-of-order operational migration must not activate this path.
  -- Installation checks alone cannot protect a function that already exists.
  IF to_regprocedure('public.save_academy_workspace_before_operational_policy(uuid,uuid,bigint,jsonb)') IS NOT NULL OR
     to_regprocedure('public.operational_onboarding_gateway(uuid,uuid,text,text,bigint,jsonb)') IS NOT NULL OR
     to_regclass('public.operational_resource_bindings') IS NOT NULL OR
     to_regclass('public.operational_calendar_series') IS NOT NULL THEN
    RAISE EXCEPTION 'Workspace authority migration requires operational-policy and lock-order reconciliation' USING ERRCODE='55000';
  END IF;
  IF p_auth_source IS NULL OR p_auth_source NOT IN ('supabase','legacy') THEN
    RAISE EXCEPTION 'School workspace authorization required' USING ERRCODE='42501';
  END IF;
  -- Hold identity/role rows until commit so revocation cannot race this save.
  SELECT m.status,m.legacy_access_enabled,r.key,r.id
    INTO member_status,legacy_enabled,role_key,actor_role
    FROM public.tenant_memberships m JOIN public.roles r ON r.id=m.role_id AND r.tenant_id=m.tenant_id
    WHERE m.id=p_actor AND m.tenant_id=p_tenant
    FOR SHARE OF m,r;
  IF NOT FOUND OR member_status IS NULL OR (p_auth_source='supabase' AND member_status<>'active') OR
    (p_auth_source='legacy' AND (legacy_enabled IS NOT TRUE OR member_status NOT IN ('unclaimed','invited','active'))) THEN
    RAISE EXCEPTION 'School workspace authorization required' USING ERRCODE='42501';
  END IF;
  IF role_key='owner' THEN
    may_manage := true;
  ELSE
    PERFORM 1 FROM public.role_permissions rp JOIN public.permissions p ON p.id=rp.permission_id
      WHERE rp.role_id=actor_role AND p.key='staff.manage' FOR SHARE OF rp,p;
    may_manage := FOUND;
  END IF;
  IF NOT may_manage THEN
    RAISE EXCEPTION 'School workspace authorization required' USING ERRCODE='42501';
  END IF;
  IF p_revision IS NULL OR p_revision<0 OR p_revision>9007199254740990 OR
    jsonb_typeof(p_state) IS DISTINCT FROM 'object' OR
    jsonb_typeof(p_state->'setup') IS DISTINCT FROM 'object' OR
    jsonb_typeof(p_state->'snapshot') IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'Invalid school workspace or revision' USING ERRCODE='22023';
  END IF;

  INSERT INTO public.academy_workspaces(tenant_id) VALUES(p_tenant) ON CONFLICT DO NOTHING;
  SELECT revision,state INTO current_revision,current_state FROM public.academy_workspaces
    WHERE tenant_id=p_tenant FOR UPDATE;
  IF current_revision<>p_revision THEN
    RETURN jsonb_build_object('conflict',true,'revision',current_revision);
  END IF;
  -- Calendar blocks are operational records despite their historical setup location.
  -- Every other setup key, including unknown future sections, is owner-controlled.
  -- An uninitialized workspace has no reviewed settings: only an owner may seed it.
  IF role_key<>'owner' AND (current_state IS NULL OR
    ((p_state->'setup')-'resourceBlocks') IS DISTINCT FROM ((current_state->'setup')-'resourceBlocks')) THEN
    RAISE EXCEPTION 'Only the school owner can change school settings' USING ERRCODE='42501';
  END IF;
  RETURN public.save_academy_workspace(p_tenant,p_actor,p_revision,p_state);
END;
$$;

REVOKE ALL ON FUNCTION public.save_academy_workspace(uuid,uuid,bigint,jsonb)
  FROM PUBLIC,anon,authenticated,service_role;
ALTER FUNCTION public.save_academy_workspace(uuid,uuid,bigint,jsonb) SET search_path=pg_catalog,public,pg_temp;
REVOKE ALL ON FUNCTION public.save_authorized_academy_workspace(uuid,uuid,text,bigint,jsonb)
  FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.save_authorized_academy_workspace(uuid,uuid,text,bigint,jsonb) TO service_role;
COMMIT;