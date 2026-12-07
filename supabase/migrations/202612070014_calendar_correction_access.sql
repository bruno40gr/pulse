BEGIN;

-- Local/unapplied. Catalog entry only: granting a role this permission is a
-- separate owner decision. Admin work eligibility is NOT an application grant.
INSERT INTO public.permissions(key,description)
VALUES('calendar.correct','Review and correct existing private lesson schedules. Does not grant school settings, enrolment or availability-exception approval access.')
ON CONFLICT(key) DO NOTHING;

-- Every role starts with it, so the school's rule is "anyone in the academy may correct a
-- calendar". A school that disagrees revokes the permission for a role in Roles & permissions;
-- nothing here has to change for that.
INSERT INTO public.role_permissions(role_id,permission_id)
SELECT r.id,p.id FROM public.roles r CROSS JOIN public.permissions p
WHERE p.key='calendar.correct'
  AND NOT EXISTS(SELECT 1 FROM public.role_permissions rp WHERE rp.role_id=r.id AND rp.permission_id=p.id);

-- A role created after this migration (a new academy) must start with the same default,
-- otherwise calendar editing would silently be owner-only for every school onboarded later.
CREATE OR REPLACE FUNCTION public.operational_grant_calendar_correct() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN
  INSERT INTO public.role_permissions(role_id,permission_id)
  SELECT NEW.id,p.id FROM public.permissions p
  WHERE p.key='calendar.correct'
    AND NOT EXISTS(SELECT 1 FROM public.role_permissions rp WHERE rp.role_id=NEW.id AND rp.permission_id=p.id);
  RETURN NEW;
END;
$$;
CREATE OR REPLACE TRIGGER roles_grant_calendar_correct AFTER INSERT ON public.roles
  FOR EACH ROW EXECUTE FUNCTION public.operational_grant_calendar_correct();


CREATE OR REPLACE FUNCTION public.operational_calendar_corrector(p_tenant uuid,p_actor uuid,p_auth_source text)
RETURNS void LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN
  IF current_setting('transaction_isolation')<>'read committed' THEN RAISE EXCEPTION 'Calendar corrections require read committed isolation'; END IF;
  -- Same order as correction writers. Permission removal cannot race a save.
  LOCK TABLE public.operational_calendar_series,public.operational_calendar_segments,
    public.operational_calendar_occurrences,public.operational_calendar_changes IN SHARE ROW EXCLUSIVE MODE;
  LOCK TABLE public.tenant_memberships,public.roles,public.enrollments,
    public.students,public.people,public.instructors IN SHARE MODE;
  LOCK TABLE public.role_permissions,public.permissions IN SHARE MODE;
  IF p_auth_source IS NULL OR p_auth_source NOT IN ('supabase','legacy') OR NOT EXISTS(
    SELECT 1 FROM public.tenant_memberships m
    WHERE m.id=p_actor AND m.tenant_id=p_tenant
      AND ((p_auth_source='supabase' AND m.status='active') OR
        (p_auth_source='legacy' AND m.legacy_access_enabled IS TRUE AND m.status IN ('unclaimed','invited','active')))
      AND EXISTS(
        SELECT 1 FROM public.role_permissions rp JOIN public.permissions p ON p.id=rp.permission_id
        WHERE rp.role_id=m.role_id AND p.key='calendar.correct')
  ) THEN RAISE EXCEPTION 'Calendar correction authorization required'; END IF;
END;
$$;

-- Preserve the complete source/lifecycle/capacity/Admin/exception chain. Change
-- only the three owner checks; unexpected predecessors abort the transaction.
DO $$
DECLARE signature text; definition text; start_at integer; end_at integer; old_check text;
BEGIN
  IF to_regprocedure('public.pupil_exception_review_gateway(uuid,uuid,text,text,bigint,uuid,bigint,text,jsonb,text)') IS NULL THEN
    RAISE EXCEPTION 'Pupil lifecycle predecessor required'; END IF;
  FOREACH signature IN ARRAY ARRAY[
    'public.correct_operational_calendar_before_settings_gate(uuid,uuid,text,uuid,bigint,text,text,jsonb)',
    'public.read_operational_calendar_series(uuid,uuid,text,uuid,boolean)',
    'public.operational_calendar_gateway(uuid,uuid,text,text,uuid,bigint,text,text,jsonb,text)'
  ] LOOP
    definition:=pg_get_functiondef(signature::regprocedure);
    -- Installed correction writer is compact; readers use spaced SQL. Production also widened the
    -- check from owner-only to owner+admin, so accept either predecessor and replace it whole.
    IF regexp_count(definition,'r\.key[[:space:]]*(=|IN)[[:space:]]*\(?''owner''')<>1
      OR (length(definition)-length(replace(definition,'Calendar owner authorization required','')))/length('Calendar owner authorization required')<>1
      OR position('p_auth_source NOT IN' IN definition)=0
    THEN RAISE EXCEPTION 'Unexpected calendar authorization predecessor: %',signature; END IF;
    start_at:=strpos(definition,'IF p_auth_source IS NULL');
    end_at:=strpos(substr(definition,start_at),' END IF;');
    IF start_at=0 OR end_at=0 THEN RAISE EXCEPTION 'Unexpected calendar authorization boundary'; END IF;
    old_check:=substr(definition,start_at,end_at+length(' END IF;')-1);
    IF position('Calendar owner authorization required' IN old_check)=0 THEN RAISE EXCEPTION 'Unexpected calendar authorization block'; END IF;
    definition:=replace(definition,old_check,'  PERFORM public.operational_calendar_corrector(p_tenant,p_actor,p_auth_source);');
    IF signature LIKE 'public.operational_calendar_gateway(%' THEN
      IF (length(definition)-length(replace(definition,'  IF p_action = ''list'' THEN','')))/length('  IF p_action = ''list'' THEN')<>1 THEN RAISE EXCEPTION 'Unexpected calendar action boundary'; END IF;
      definition:=replace(definition,'  IF p_action = ''list'' THEN',E'  IF p_action = ''choices'' THEN\n    RETURN public.operational_calendar_correction_choices(p_tenant,p_actor,p_auth_source,p_series);\n  END IF;\n  IF p_action = ''list'' THEN');
    END IF;
    EXECUTE definition;
  END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION public.operational_calendar_correction_choices(p_tenant uuid,p_actor uuid,p_auth_source text,p_series uuid)
RETURNS jsonb LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
DECLARE school public.academy_workspaces; setup jsonb; review jsonb;
BEGIN
  -- Lifecycle review permits releasing ended source commitments, not restoration.
  PERFORM public.read_operational_calendar_series(p_tenant,p_actor,p_auth_source,p_series,true);
  LOCK TABLE public.academy_workspaces,public.operational_resource_bindings IN SHARE MODE;
  SELECT * INTO school FROM public.academy_workspaces WHERE tenant_id=p_tenant;
  IF school.state#>'{snapshot,data,demoSchool}'='true'::jsonb THEN RAISE EXCEPTION 'Sample records cannot become a live school'; END IF;
  setup:=school.state->'setup';
  SELECT item INTO review FROM jsonb_array_elements(coalesce((setup#>>'{calendarPolicy,0,values,policy}')::jsonb->'series','[]'::jsonb)) item WHERE item->>'series_id'=p_series::text;
  RETURN jsonb_build_object('revision',coalesce(school.revision,0),
    'setup',jsonb_build_object(
      'teachers',coalesce((SELECT jsonb_agg(jsonb_build_object('id',t->'id','values',jsonb_build_object('serviceIds',t#>'{values,serviceIds}'))) FROM jsonb_array_elements(setup->'teachers') t),'[]'::jsonb),
      'locations',coalesce((SELECT jsonb_agg(jsonb_build_object('id',l->'id','values',jsonb_build_object('name',l#>'{values,name}'),'rooms',coalesce((SELECT jsonb_agg(jsonb_build_object('id',r->'id','name',r->'name','capacity',r->'capacity','serviceIds',r->'serviceIds','allServices',coalesce(r->'allServices','false'::jsonb))) FROM jsonb_array_elements(l->'rooms') r),'[]'::jsonb))) FROM jsonb_array_elements(setup->'locations') l),'[]'::jsonb),
      'calendarPolicy',jsonb_build_array(jsonb_build_object('values',jsonb_build_object('policy',jsonb_build_object('series',CASE WHEN review IS NULL THEN '[]'::jsonb ELSE jsonb_build_array(review) END)::text)))),
    'instructors',coalesce((SELECT jsonb_agg(jsonb_build_object('id',p.id,'name',coalesce(nullif(trim(concat_ws(' ',to_jsonb(p)->>'first_name',to_jsonb(p)->>'last_name')),''),'Unnamed instructor'))) FROM public.instructors i JOIN public.people p ON p.id=i.person_id AND p.tenant_id=i.tenant_id WHERE i.tenant_id=p_tenant AND lower(coalesce(p.custom_fields->>'staff_status','active')) NOT IN ('sunset','inactive','ended','archived')),'[]'::jsonb),
    'bindings',coalesce((SELECT jsonb_agg(jsonb_build_object('location_id',b.location_id,'room_id',b.room_id,'calendar_location',b.calendar_location,'calendar_room',b.calendar_room)) FROM public.operational_resource_bindings b WHERE b.tenant_id=p_tenant),'[]'::jsonb));
END;
$$;

REVOKE ALL ON FUNCTION public.operational_calendar_corrector(uuid,uuid,text),
  public.operational_calendar_correction_choices(uuid,uuid,text,uuid)
  FROM PUBLIC,anon,authenticated,service_role;
COMMIT;