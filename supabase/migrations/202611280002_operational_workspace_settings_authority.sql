BEGIN;

-- UNAPPLIED. Alternative to 001 for the installed operational schema, not a
-- reason to replay the retained migration chain or reinstall Staff/Admin 008/009.
DO $preflight$
BEGIN
  IF to_regprocedure('public.save_academy_workspace_before_operational_policy(uuid,uuid,bigint,jsonb)') IS NULL OR
     to_regprocedure('public.operational_onboarding_gateway(uuid,uuid,text,text,bigint,jsonb)') IS NULL OR
     to_regprocedure('public.save_staff_work_settings(uuid,uuid,text,bigint,uuid,jsonb)') IS NULL OR
     to_regprocedure('public.validate_operational_admin(uuid)') IS NULL OR
     NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid='public.academy_workspaces'::regclass
       AND tgname='operational_admin_settings' AND NOT tgisinternal AND tgenabled='O') THEN
    RAISE EXCEPTION 'Installed operational workspace, Staff and Admin dependencies required' USING ERRCODE='55000';
  END IF;
END;
$preflight$;

-- Remove ONLY known non-scheduling catalogue fields for the equality check.
-- Keep record identities, array ordering, unknown fields and every operational
-- section. New settings are protected by default, never implicitly whitelisted.
CREATE FUNCTION public.academy_workspace_operational_settings(p_setup jsonb)
RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,public AS $$
  SELECT p_setup || jsonb_build_object(
    'school', (SELECT coalesce(jsonb_agg(jsonb_set(r,'{values}',
      (r->'values')-ARRAY['catalogueSettings','level1','level2','level3','level4','level5']) ORDER BY ord),'[]'::jsonb)
      FROM jsonb_array_elements(p_setup->'school') WITH ORDINALITY AS rows(r,ord)),
    'services', (SELECT coalesce(jsonb_agg(r-'curriculum' ORDER BY ord),'[]'::jsonb)
      FROM jsonb_array_elements(p_setup->'services') WITH ORDINALITY AS rows(r,ord))
  );
$$;

CREATE OR REPLACE FUNCTION public.save_authorized_academy_workspace(
  p_tenant uuid,p_actor uuid,p_auth_source text,p_revision bigint,p_state jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE
  member_status text; legacy_enabled boolean; role_key text; actor_role uuid;
  current_revision bigint; current_state jsonb; may_manage boolean := false;
BEGIN
  IF current_setting('transaction_isolation')<>'read committed' THEN
    RAISE EXCEPTION 'School settings require read committed isolation' USING ERRCODE='55000';
  END IF;
  IF p_auth_source IS NULL OR p_auth_source NOT IN ('supabase','legacy') THEN
    RAISE EXCEPTION 'School workspace authorization required' USING ERRCODE='42501';
  END IF;
  -- Same calendar -> identity -> workspace order as retained onboarding/Staff.
  LOCK TABLE public.operational_calendar_series,public.operational_calendar_segments,
    public.operational_calendar_occurrences,public.operational_calendar_changes IN SHARE ROW EXCLUSIVE MODE;
  LOCK TABLE public.tenant_memberships,public.roles,public.enrollments,public.students,
    public.people,public.instructors IN SHARE MODE;
  LOCK TABLE public.role_permissions,public.permissions IN SHARE MODE;
  SELECT m.status,m.legacy_access_enabled,r.key,r.id
    INTO member_status,legacy_enabled,role_key,actor_role
    FROM public.tenant_memberships m JOIN public.roles r ON r.id=m.role_id AND r.tenant_id=m.tenant_id
    WHERE m.id=p_actor AND m.tenant_id=p_tenant FOR SHARE OF m,r;
  IF NOT FOUND OR member_status IS NULL OR
    (p_auth_source='supabase' AND member_status<>'active') OR
    (p_auth_source='legacy' AND (legacy_enabled IS NOT TRUE OR member_status NOT IN ('unclaimed','invited','active'))) THEN
    RAISE EXCEPTION 'School workspace authorization required' USING ERRCODE='42501';
  END IF;
  IF role_key='owner' THEN may_manage:=true;
  ELSE
    PERFORM 1 FROM public.role_permissions rp JOIN public.permissions p ON p.id=rp.permission_id
      WHERE rp.role_id=actor_role AND p.key='staff.manage' FOR SHARE OF rp,p;
    may_manage:=FOUND;
  END IF;
  IF NOT may_manage THEN RAISE EXCEPTION 'School workspace authorization required' USING ERRCODE='42501'; END IF;
  IF p_revision IS NULL OR p_revision<0 OR p_revision>9007199254740990 OR
    jsonb_typeof(p_state) IS DISTINCT FROM 'object' OR
    jsonb_typeof(p_state->'setup') IS DISTINCT FROM 'object' OR
    jsonb_typeof(p_state->'snapshot') IS DISTINCT FROM 'object' OR
    p_state#>'{snapshot,data,demoSchool}' IS DISTINCT FROM 'false'::jsonb THEN
    RAISE EXCEPTION 'Invalid live school workspace or revision' USING ERRCODE='22023';
  END IF;
  LOCK TABLE public.academy_workspaces IN SHARE ROW EXCLUSIVE MODE;
  SELECT revision,state INTO current_revision,current_state FROM public.academy_workspaces
    WHERE tenant_id=p_tenant FOR UPDATE;
  -- The original onboarding editor is the configuration source. Its first save
  -- may create settings, never import operational/sample records or install policy.
  IF NOT FOUND OR current_state IS NULL THEN
    IF role_key<>'owner' THEN
      RAISE EXCEPTION 'Only the school owner can change school settings' USING ERRCODE='42501';
    END IF;
    IF p_revision<>coalesce(current_revision,0) THEN
      RETURN jsonb_build_object('conflict',true,'revision',coalesce(current_revision,0));
    END IF;
    IF p_state->'snapshot' IS DISTINCT FROM '{"data":{"demoSchool":false,"students":[],"accounts":[],"lessons":[],"cards":[],"invoices":[]},"makeups":{"items":[],"absences":[]}}'::jsonb OR
      (p_state->'setup') ? 'calendarPolicy' THEN
      RAISE EXCEPTION 'Initial onboarding saves configuration only' USING ERRCODE='22023';
    END IF;
    RETURN public.save_academy_workspace(p_tenant,p_actor,p_revision,p_state);
  END IF;
  IF current_state#>'{snapshot,data,demoSchool}' IS DISTINCT FROM 'false'::jsonb THEN
    RAISE EXCEPTION 'Sample records cannot initialize a live school account' USING ERRCODE='22023';
  END IF;
  IF current_revision<>p_revision THEN RETURN jsonb_build_object('conflict',true,'revision',current_revision); END IF;
  IF role_key<>'owner' AND
    ((p_state->'setup')-'resourceBlocks') IS DISTINCT FROM ((current_state->'setup')-'resourceBlocks') THEN
    RAISE EXCEPTION 'Only the school owner can change school settings' USING ERRCODE='42501';
  END IF;
  IF role_key='owner' AND current_state#>'{snapshot,data,demoSchool}'='false'::jsonb AND
    jsonb_typeof(current_state#>'{setup,school}')='array' AND
    jsonb_typeof(current_state#>'{setup,services}')='array' AND
    jsonb_typeof(p_state#>'{setup,school}')='array' AND
    jsonb_typeof(p_state#>'{setup,services}')='array' AND
    public.academy_workspace_operational_settings(p_state->'setup')=
      public.academy_workspace_operational_settings(current_state->'setup') THEN
    -- Only the catalogue difference may bypass the blanket setup refusal. The
    -- original revision writer preserves its update/audit semantics and fires
    -- the installed Admin trigger. No policy/bindings/identities are rewritten.
    RETURN public.save_academy_workspace_before_operational_policy(p_tenant,p_actor,p_revision,p_state);
  END IF;
  -- Staff snapshot/block changes and scheduling-sensitive owner changes retain
  -- the original wrapper, including its live-policy refusal. No fallback.
  RETURN public.save_academy_workspace(p_tenant,p_actor,p_revision,p_state);
END;
$$;

REVOKE ALL ON FUNCTION public.academy_workspace_operational_settings(jsonb),
  public.save_academy_workspace(uuid,uuid,bigint,jsonb),
  public.save_academy_workspace_before_operational_policy(uuid,uuid,bigint,jsonb),
  public.save_authorized_academy_workspace(uuid,uuid,text,bigint,jsonb)
  FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.save_authorized_academy_workspace(uuid,uuid,text,bigint,jsonb) TO service_role;
COMMIT;