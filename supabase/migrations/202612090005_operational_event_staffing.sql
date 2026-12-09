BEGIN;

-- Event staffing is a holding assignment on the existing calendar and audit trail.
ALTER TABLE public.operational_admin_assignments
  ADD CONSTRAINT operational_event_assignment_schedule CHECK (
    (event_id IS NULL AND repeat IN ('once','weekly')) OR
    (event_id IS NOT NULL AND repeat='daily' AND priority='hold' AND NOT include_ten_minute_break));
ALTER TABLE public.operational_admin_assignments
  DROP CONSTRAINT operational_admin_assignments_repeat_check,
  DROP CONSTRAINT operational_admin_assignments_check1,
  ADD CHECK (repeat IN ('daily','weekly') OR through_date=starts_on);
CREATE UNIQUE INDEX operational_event_one_instructor ON public.operational_admin_assignments(tenant_id,event_id) WHERE event_id IS NOT NULL;

-- Keep the existing availability, location, school-hours and collision rules. Event
-- work is teaching; it does not need an administrative duty or admin qualification.
DO $$
DECLARE definition text; part text; i int := 0;
  validator regprocedure := coalesce(
    to_regprocedure('public.validate_operational_admin_before_freeze(uuid)'),
    to_regprocedure('public.validate_operational_admin(uuid)'));
  old_parts text[] := ARRAY[
    'historical.tenant_id=p_tenant',
    'teacher IS NULL OR teacher#>>''{values,canPerformAdmin}'' IS DISTINCT FROM ''yes''',
    'IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(setup->''adminResponsibilities'',''[]'')) r WHERE r->>''id''=a.responsibility_id)',
    'WHERE tenant_id=p_tenant),''[]''::jsonb));',
    'IF action=''create'' THEN'];
  new_parts text[] := ARRAY[
    'historical.tenant_id=p_tenant AND historical.event_id IS NULL',
    'teacher IS NULL OR (a.event_id IS NULL AND teacher#>>''{values,canPerformAdmin}'' IS DISTINCT FROM ''yes'')',
    'IF a.event_id IS NULL AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(setup->''adminResponsibilities'',''[]'')) r WHERE r->>''id''=a.responsibility_id)',
    'WHERE tenant_id=p_tenant AND event_id IS NULL),''[]''::jsonb));',
    'IF EXISTS (SELECT 1 FROM public.operational_admin_assignments WHERE tenant_id=p_tenant AND id=assignment AND event_id IS NOT NULL) THEN RAISE EXCEPTION ''Use the event staffing writer''; END IF; IF action=''create'' THEN'];
BEGIN
  -- The freeze migration wraps the original validator. Patch the rule body
  -- in either installed layout without replacing the wrapper or its checks.
  IF validator IS NULL THEN RAISE EXCEPTION 'Installed Admin validator required'; END IF;
  FOREACH part IN ARRAY old_parts LOOP
    i := i+1;
    IF i=1 THEN definition:=pg_get_functiondef(validator); END IF;
    IF i=4 THEN definition:=pg_get_functiondef('public.operational_admin_gateway(uuid,uuid,text,text,jsonb,text)'::regprocedure); END IF;
    IF i=5 THEN definition:=pg_get_functiondef('public.write_operational_admin(uuid,uuid,text,jsonb)'::regprocedure); END IF;
    IF (length(definition)-length(replace(definition,part,'')))/length(part)<>1 THEN RAISE EXCEPTION 'Unexpected event staffing predecessor (%)',i; END IF;
    definition:=replace(definition,part,new_parts[i]);
    IF i>=3 THEN EXECUTE definition; END IF;
  END LOOP;
END;
$$;

CREATE FUNCTION public.operational_event_staffing(p_tenant uuid,p_actor uuid,p_auth_source text,p_event uuid,
  p_instructor uuid DEFAULT NULL,p_expected_revision bigint DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE e public.operational_events; a public.operational_admin_assignments; settings jsonb; before_image jsonb;
  assignment uuid; zone text;
BEGIN
  PERFORM public.operational_enrollment_member(p_tenant,p_actor,p_auth_source);
  IF p_instructor IS NOT NULL THEN
    -- Use the same locks as duty and lesson writers before touching assignments.
    settings:=public.operational_onboarding_gateway(p_tenant,p_actor,p_auth_source,'read');
    LOCK TABLE public.role_permissions,public.permissions IN SHARE MODE;
    IF NOT EXISTS (SELECT 1 FROM public.tenant_memberships m JOIN public.roles r ON r.id=m.role_id AND r.tenant_id=m.tenant_id
      WHERE m.tenant_id=p_tenant AND m.id=p_actor AND (r.key='owner' OR EXISTS (
        SELECT 1 FROM public.role_permissions rp JOIN public.permissions p ON p.id=rp.permission_id
        WHERE rp.role_id=r.id AND p.key='scheduling.manage')))
    THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='Event staffing requires scheduling permission'; END IF;
    LOCK TABLE public.operational_admin_assignments,public.operational_admin_occurrences,public.operational_admin_changes IN SHARE ROW EXCLUSIVE MODE;
    SELECT * INTO e FROM public.operational_events WHERE tenant_id=p_tenant AND id=p_event FOR UPDATE;
  ELSE
    SELECT * INTO e FROM public.operational_events WHERE tenant_id=p_tenant AND id=p_event;
  END IF;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='P0002',MESSAGE='Event unavailable'; END IF;
  SELECT * INTO a FROM public.operational_admin_assignments WHERE tenant_id=p_tenant AND event_id=p_event;
  IF p_instructor IS NOT NULL THEN
    IF e.status<>'scheduled' OR coalesce(a.revision,-1) IS DISTINCT FROM p_expected_revision THEN
      RAISE EXCEPTION USING ERRCODE='P0003',MESSAGE='Event staffing has changed. Reload before saving.';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.instructors i JOIN public.people p ON p.id=i.person_id AND p.tenant_id=i.tenant_id
      WHERE i.tenant_id=p_tenant AND p.id=p_instructor AND lower(coalesce(p.custom_fields->>'staff_status','active')) NOT IN ('sunset','inactive','ended','archived'))
    THEN RAISE EXCEPTION USING ERRCODE='P0004',MESSAGE='Choose an active instructor from this school.'; END IF;
    IF a.person_id IS DISTINCT FROM p_instructor THEN
      assignment:=coalesce(a.id,gen_random_uuid());
      zone:=settings#>>'{setup,school,0,values,timezone}';
      before_image:=public.operational_admin_image(p_tenant,assignment);
      INSERT INTO public.operational_admin_assignments (id,tenant_id,timezone,person_id,responsibility_id,responsibility_name,
        location_id,room_id,starts_on,through_date,starts_at,duration_minutes,repeat,include_ten_minute_break,notes,event_id,priority)
      VALUES (assignment,p_tenant,zone,p_instructor,e.event_type_id,e.name,e.location_id,e.room_id,e.starts_on,e.through_date,
        e.starts_at,e.duration_minutes,'daily',false,'',p_event,'hold')
      ON CONFLICT (id) DO UPDATE SET person_id=excluded.person_id,revision=operational_admin_assignments.revision+1
      RETURNING * INTO a;
      INSERT INTO public.operational_admin_occurrences (tenant_id,assignment_id,date)
      SELECT p_tenant,assignment,o.date FROM public.operational_event_occurrences o
      WHERE o.tenant_id=p_tenant AND o.event_id=p_event AND o.status='scheduled' ON CONFLICT DO NOTHING;
      PERFORM public.validate_operational_admin(p_tenant);
      INSERT INTO public.operational_admin_changes(tenant_id,assignment_id,actor_membership_id,auth_source,reason,before_image,after_image)
      VALUES(p_tenant,assignment,p_actor,p_auth_source,'Assigned event instructor',before_image,public.operational_admin_image(p_tenant,assignment));
    END IF;
  END IF;
  RETURN jsonb_build_object('event',to_jsonb(e)-'tenant_id','instructor_id',a.person_id,'revision',coalesce(a.revision,-1),
    'instructors',coalesce((SELECT jsonb_agg(x ORDER BY x->>'name',x->>'id') FROM (
      SELECT DISTINCT jsonb_build_object('id',p.id,'name',coalesce(nullif(trim(concat_ws(' ',p.first_name,p.last_name)),''),'Unnamed instructor')) x
      FROM public.instructors i JOIN public.people p ON p.id=i.person_id AND p.tenant_id=i.tenant_id
      WHERE i.tenant_id=p_tenant AND (p.id=a.person_id OR lower(coalesce(p.custom_fields->>'staff_status','active')) NOT IN ('sunset','inactive','ended','archived'))
    ) available),'[]'::jsonb));
END;
$$;

CREATE FUNCTION public.cancel_operational_event_staffing() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE assignment uuid; before_image jsonb;
BEGIN
  IF NEW.after_image->>'status' IS DISTINCT FROM 'cancelled' THEN RETURN NEW; END IF;
  SELECT id INTO assignment FROM public.operational_admin_assignments WHERE tenant_id=NEW.tenant_id AND event_id=NEW.event_id;
  IF assignment IS NULL THEN RETURN NEW; END IF;
  before_image:=public.operational_admin_image(NEW.tenant_id,assignment);
  UPDATE public.operational_admin_occurrences SET status='cancelled' WHERE tenant_id=NEW.tenant_id AND assignment_id=assignment;
  UPDATE public.operational_admin_assignments SET revision=revision+1 WHERE tenant_id=NEW.tenant_id AND id=assignment;
  INSERT INTO public.operational_admin_changes(tenant_id,assignment_id,actor_membership_id,auth_source,reason,before_image,after_image)
  VALUES(NEW.tenant_id,assignment,NEW.actor_membership_id,NEW.auth_source,NEW.reason,before_image,public.operational_admin_image(NEW.tenant_id,assignment));
  RETURN NEW;
END;
$$;

-- Take the assignment locks before the event row on cancellation as on staffing.
DO $$
DECLARE definition text:=pg_get_functiondef('public.write_operational_event(uuid,uuid,text,jsonb)'::regprocedure);
BEGIN
  IF position('IF action=''cancel'' THEN' IN definition)=0 THEN RAISE EXCEPTION 'Unexpected event cancel predecessor'; END IF;
  -- Qualify columns shadowed by the earlier writer's local variables.
  definition:=replace(definition,'WHERE tenant_id=p_tenant AND id=', 'WHERE tenant_id=p_tenant AND operational_events.id=');
  definition:=replace(definition,'SET revision=revision+1', 'SET revision=operational_events.revision+1');
  EXECUTE replace(definition,'IF action=''cancel'' THEN','IF action=''cancel'' THEN LOCK TABLE public.operational_admin_assignments,public.operational_admin_occurrences,public.operational_admin_changes IN SHARE ROW EXCLUSIVE MODE;');
END;
$$;
CREATE TRIGGER release_operational_event_staffing AFTER INSERT ON public.operational_event_changes
FOR EACH ROW EXECUTE FUNCTION public.cancel_operational_event_staffing();

CREATE FUNCTION public.read_operational_event_calendar(p_tenant uuid,p_actor uuid,p_auth_source text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
  PERFORM public.operational_enrollment_member(p_tenant,p_actor,p_auth_source);
  RETURN coalesce((SELECT jsonb_agg(jsonb_build_object('event_id',e.id,'name',e.name,'event_type',e.event_type_name,
    'location_id',e.location_id,'room_id',e.room_id,'date',o.date,'starts_at',e.starts_at,'duration_minutes',e.duration_minutes,
    'instructor_id',p.id,'instructor_name',trim(concat_ws(' ',p.first_name,p.last_name))) ORDER BY o.date,e.starts_at,e.id)
    FROM public.operational_events e JOIN public.operational_event_occurrences o ON o.tenant_id=e.tenant_id AND o.event_id=e.id
    LEFT JOIN public.operational_admin_assignments a ON a.tenant_id=e.tenant_id AND a.event_id=e.id
    LEFT JOIN public.operational_admin_occurrences ao ON ao.tenant_id=a.tenant_id AND ao.assignment_id=a.id AND ao.date=o.date AND ao.status='confirmed'
    LEFT JOIN public.people p ON p.tenant_id=a.tenant_id AND p.id=a.person_id AND ao.assignment_id IS NOT NULL
    WHERE e.tenant_id=p_tenant AND e.status='scheduled' AND o.status='scheduled'),'[]'::jsonb);
END;
$$;

REVOKE ALL ON FUNCTION public.operational_event_staffing(uuid,uuid,text,uuid,uuid,bigint),public.read_operational_event_calendar(uuid,uuid,text)
FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.cancel_operational_event_staffing() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.operational_event_staffing(uuid,uuid,text,uuid,uuid,bigint),public.read_operational_event_calendar(uuid,uuid,text) TO service_role;
COMMIT;