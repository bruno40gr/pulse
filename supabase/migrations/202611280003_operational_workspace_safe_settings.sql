BEGIN;

-- UNAPPLIED. Replacement for 002 (never install both). Alternative to 001 for the installed operational schema, not a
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
CREATE OR REPLACE FUNCTION public.academy_workspace_operational_settings(p_setup jsonb)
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
  target uuid; row jsonb; teacher jsonb; reviewed jsonb; service jsonb; section text;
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
  -- Original Save may update only existing scheduling records. No identity,
  -- policy, binding, snapshot or unknown section can ride along this exception.
  IF role_key='owner' AND current_state#>'{setup,calendarPolicy}' IS NOT NULL AND p_state->'setup' IS DISTINCT FROM current_state->'setup' THEN
    IF p_state->'snapshot' IS DISTINCT FROM current_state->'snapshot' OR
      (p_state->'setup')-ARRAY['school','services','teachers','locations'] IS DISTINCT FROM
      (current_state->'setup')-ARRAY['school','services','teachers','locations'] OR
      (SELECT jsonb_agg(r->'id' ORDER BY n) FROM jsonb_array_elements(p_state#>'{setup,school}') WITH ORDINALITY x(r,n)) IS DISTINCT FROM
      (SELECT jsonb_agg(r->'id' ORDER BY n) FROM jsonb_array_elements(current_state#>'{setup,school}') WITH ORDINALITY x(r,n)) THEN
      RAISE EXCEPTION 'Use owner scheduling onboarding to review resource settings';
    END IF;
    FOREACH section IN ARRAY ARRAY['services','teachers','locations'] LOOP
      IF (SELECT jsonb_agg(r->'id' ORDER BY n) FROM jsonb_array_elements(p_state->'setup'->section) WITH ORDINALITY x(r,n)) IS DISTINCT FROM
        (SELECT jsonb_agg(r->'id' ORDER BY n) FROM jsonb_array_elements(current_state->'setup'->section) WITH ORDINALITY x(r,n)) THEN
        RAISE EXCEPTION 'Use owner scheduling onboarding to review resource settings';
      END IF;
    END LOOP;
    -- Compare the complete records after removing only the supported edits.
    IF (SELECT jsonb_agg(jsonb_set(r,'{values}',(r->'values')-ARRAY['name','timezone','catalogueSettings','level1','level2','level3','level4','level5']) ORDER BY n)
        FROM jsonb_array_elements(p_state#>'{setup,school}') WITH ORDINALITY x(r,n)) IS DISTINCT FROM
       (SELECT jsonb_agg(jsonb_set(r,'{values}',(r->'values')-ARRAY['name','timezone','catalogueSettings','level1','level2','level3','level4','level5']) ORDER BY n)
        FROM jsonb_array_elements(current_state#>'{setup,school}') WITH ORDINALITY x(r,n)) OR
       (SELECT jsonb_agg(jsonb_set(r-'curriculum','{values}',(r->'values')-ARRAY['name','durations']) ORDER BY n)
        FROM jsonb_array_elements(p_state#>'{setup,services}') WITH ORDINALITY x(r,n)) IS DISTINCT FROM
       (SELECT jsonb_agg(jsonb_set(r-'curriculum','{values}',(r->'values')-ARRAY['name','durations']) ORDER BY n)
        FROM jsonb_array_elements(current_state#>'{setup,services}') WITH ORDINALITY x(r,n)) OR
       (SELECT jsonb_agg(jsonb_set(r,'{values}',(r->'values')-ARRAY['serviceIds','location','locationIds','availability','availabilityWeeks','availabilityOverrides','timeOff','canPerformAdmin']) ORDER BY n)
        FROM jsonb_array_elements(p_state#>'{setup,teachers}') WITH ORDINALITY x(r,n)) IS DISTINCT FROM
       (SELECT jsonb_agg(jsonb_set(r,'{values}',(r->'values')-ARRAY['serviceIds','location','locationIds','availability','availabilityWeeks','availabilityOverrides','timeOff','canPerformAdmin']) ORDER BY n)
        FROM jsonb_array_elements(current_state#>'{setup,teachers}') WITH ORDINALITY x(r,n)) OR
       (SELECT jsonb_agg(jsonb_set(jsonb_set(l,'{values}',(l->'values')-'name'),'{rooms}',
         coalesce((SELECT jsonb_agg(r-ARRAY['name','capacity','serviceIds','allServices'] ORDER BY rn) FROM jsonb_array_elements(l->'rooms') WITH ORDINALITY y(r,rn)),'[]'::jsonb)) ORDER BY ln)
        FROM jsonb_array_elements(p_state#>'{setup,locations}') WITH ORDINALITY x(l,ln)) IS DISTINCT FROM
       (SELECT jsonb_agg(jsonb_set(jsonb_set(l,'{values}',(l->'values')-'name'),'{rooms}',
         coalesce((SELECT jsonb_agg(r-ARRAY['name','capacity','serviceIds','allServices'] ORDER BY rn) FROM jsonb_array_elements(l->'rooms') WITH ORDINALITY y(r,rn)),'[]'::jsonb)) ORDER BY ln)
        FROM jsonb_array_elements(current_state#>'{setup,locations}') WITH ORDINALITY x(l,ln)) THEN
      RAISE EXCEPTION 'Use owner scheduling onboarding to review resource settings';
    END IF;
    -- Room identities and explicit calendar bindings remain immutable.
    IF (SELECT jsonb_agg(jsonb_build_array(l->'id',r->'id',r->'calendarLocation',r->'calendarRoom') ORDER BY ln,rn)
        FROM jsonb_array_elements(p_state#>'{setup,locations}') WITH ORDINALITY x(l,ln)
        CROSS JOIN LATERAL jsonb_array_elements(l->'rooms') WITH ORDINALITY y(r,rn)) IS DISTINCT FROM
       (SELECT jsonb_agg(jsonb_build_array(l->'id',r->'id',r->'calendarLocation',r->'calendarRoom') ORDER BY ln,rn)
        FROM jsonb_array_elements(current_state#>'{setup,locations}') WITH ORDINALITY x(l,ln)
        CROSS JOIN LATERAL jsonb_array_elements(l->'rooms') WITH ORDINALITY y(r,rn)) THEN
      RAISE EXCEPTION 'Use owner scheduling onboarding to review resource settings';
    END IF;
    -- Unreconciled lessons cannot be certified by checking only the native calendar.
    IF EXISTS (SELECT 1 FROM public.enrollments e WHERE e.tenant_id=p_tenant
      AND lower(coalesce(e.status,'active')) NOT IN ('cancelled','canceled','inactive','ended','archived')
      AND NOT EXISTS (SELECT 1 FROM public.operational_calendar_series s WHERE s.tenant_id=p_tenant AND s.enrollment_id=e.id)) THEN
      RAISE EXCEPTION 'Existing teaching commitments require reconciliation before editing school settings';
    END IF;
    PERFORM public.validate_operational_setup(p_tenant,p_state->'setup');
    -- The private revision writer retains audit semantics and the enabled Admin
    -- trigger. Any subsequent validation failure rolls back the entire write.
    PERFORM public.save_academy_workspace_before_operational_policy(p_tenant,p_actor,p_revision,p_state);
    FOR target IN SELECT DISTINCT s.id FROM public.operational_calendar_series s
      JOIN public.operational_calendar_occurrences o ON o.tenant_id=s.tenant_id AND o.series_id=s.id
      WHERE s.tenant_id=p_tenant AND o.status='confirmed' LOOP
      PERFORM public.validate_operational_reservations(p_tenant,target);
      SELECT r INTO reviewed FROM jsonb_array_elements((p_state#>>'{setup,calendarPolicy,0,values,policy}')::jsonb->'series') r WHERE r->>'series_id'=target::text;
      SELECT r INTO service FROM jsonb_array_elements(p_state#>'{setup,services}') r WHERE r->>'id'=reviewed->>'service_id';
      FOR row IN SELECT to_jsonb(o) FROM public.operational_calendar_occurrences o WHERE o.tenant_id=p_tenant AND o.series_id=target AND o.status='confirmed' LOOP
        SELECT r INTO teacher FROM jsonb_array_elements(p_state#>'{setup,teachers}') r WHERE r->>'id'=row->>'teacher_person_id';
        IF NOT coalesce((teacher#>>'{values,serviceIds}')::jsonb,'[]'::jsonb) ? (reviewed->>'service_id') THEN
          RAISE EXCEPTION 'Existing lessons require this teaching qualification';
        END IF;
        IF NOT EXISTS (SELECT 1 FROM regexp_split_to_table(coalesce(service#>>'{values,durations}',''), '[,\s]+') duration
          WHERE duration ~ '^[0-9]+$' AND duration::numeric=(row->>'duration_minutes')::numeric) THEN
          RAISE EXCEPTION 'Existing lessons require this saved lesson length';
        END IF;
      END LOOP;
    END LOOP;
    RETURN jsonb_build_object('revision',p_revision+1);
  END IF;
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