BEGIN;

ALTER TABLE public.operational_events
  ADD COLUMN minimum_staff integer NOT NULL DEFAULT 0 CHECK (minimum_staff BETWEEN 0 AND 999),
  ADD COLUMN staffing_revision bigint NOT NULL DEFAULT 0;

CREATE FUNCTION public.lock_operational_event_schedule(p_tenant uuid,p_actor uuid,p_auth_source text)
RETURNS void LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN
  IF current_setting('transaction_isolation')<>'read committed' THEN RAISE EXCEPTION 'Events require read committed isolation'; END IF;
  LOCK TABLE public.operational_calendar_series,public.operational_calendar_segments,public.operational_calendar_occurrences,public.operational_calendar_changes IN SHARE ROW EXCLUSIVE MODE;
  LOCK TABLE public.tenant_memberships,public.roles,public.enrollments,public.students,public.people,public.instructors IN SHARE MODE;
  LOCK TABLE public.academy_workspaces IN SHARE ROW EXCLUSIVE MODE;
  LOCK TABLE public.operational_admin_assignments,public.operational_admin_occurrences,public.operational_admin_changes IN SHARE ROW EXCLUSIVE MODE;
  LOCK TABLE public.operational_resource_bindings,public.role_permissions,public.permissions IN SHARE MODE;
  PERFORM public.operational_enrollment_member(p_tenant,p_actor,p_auth_source);
  IF NOT EXISTS (SELECT 1 FROM public.tenant_memberships m JOIN public.roles r ON r.id=m.role_id AND r.tenant_id=m.tenant_id
    WHERE m.tenant_id=p_tenant AND m.id=p_actor AND (r.key='owner' OR EXISTS (
      SELECT 1 FROM public.role_permissions rp JOIN public.permissions p ON p.id=rp.permission_id
      WHERE rp.role_id=r.id AND p.key='scheduling.manage')))
  THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='Scheduling permission required'; END IF;
END;
$$;

-- Event occurrences own the room even when no instructors are assigned.
CREATE FUNCTION public.validate_operational_event_rooms(p_tenant uuid,p_event uuid DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
DECLARE setup jsonb; policy jsonb; slot record; binding public.operational_resource_bindings;
  zone text; wall timestamp; ending timestamp; frozen_conflict boolean;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.operational_events e JOIN public.operational_event_occurrences o ON o.tenant_id=e.tenant_id AND o.event_id=e.id
    WHERE e.tenant_id=p_tenant AND o.status='scheduled' AND e.status='scheduled' AND (p_event IS NULL OR e.id=p_event)) THEN RETURN; END IF;
  SELECT state->'setup' INTO setup FROM public.academy_workspaces WHERE tenant_id=p_tenant;
  policy:=(setup#>>'{calendarPolicy,0,values,policy}')::jsonb;
  zone:=setup#>>'{school,0,values,timezone}';
  FOR slot IN SELECT e.*,o.date FROM public.operational_events e JOIN public.operational_event_occurrences o ON o.tenant_id=e.tenant_id AND o.event_id=e.id
    WHERE e.tenant_id=p_tenant AND o.status='scheduled' AND e.status='scheduled' AND (p_event IS NULL OR e.id=p_event) LOOP
    SELECT * INTO binding FROM public.operational_resource_bindings b WHERE b.tenant_id=p_tenant AND b.location_id=slot.location_id AND b.room_id=slot.room_id;
    IF NOT FOUND OR zone IS NULL OR NOT EXISTS (SELECT 1 FROM jsonb_array_elements(setup->'locations') l
      CROSS JOIN LATERAL jsonb_array_elements(l->'rooms') r WHERE l->>'id'=slot.location_id AND r->>'id'=slot.room_id)
    THEN RAISE EXCEPTION USING ERRCODE='P0004',MESSAGE='Choose a room with a reviewed Calendar binding.'; END IF;
    IF p_event IS NOT NULL AND (slot.date BETWEEN (policy->>'commitments_reviewed_from')::date AND (policy->>'commitments_reviewed_through')::date) IS NOT TRUE
    THEN RAISE EXCEPTION USING ERRCODE='P0004',MESSAGE='Choose dates within the reviewed Calendar window.'; END IF;
    wall:=slot.date+slot.starts_at;
    ending:=wall+slot.duration_minutes*interval '1 minute';
    frozen_conflict:=false;
    IF to_regprocedure('public.calendar_freeze_slot_conflict(uuid,uuid,uuid,text,text,timestamp without time zone,timestamp without time zone,text)') IS NOT NULL THEN
      EXECUTE 'SELECT public.calendar_freeze_slot_conflict($1,NULL,NULL,$2,$3,$4,$5,$6)'
        INTO frozen_conflict USING p_tenant,binding.calendar_location,binding.calendar_room,wall,ending,zone;
    END IF;
    IF public.operational_calendar_unique_instant(ending,zone)-public.operational_calendar_unique_instant(wall,zone)<>slot.duration_minutes*interval '1 minute'
    THEN RAISE EXCEPTION USING ERRCODE='P0004',MESSAGE='The event crosses a timezone transition.'; END IF;
    IF EXISTS (SELECT 1 FROM jsonb_array_elements(setup->'policies') p WHERE
      slot.date BETWEEN nullif(p#>>'{values,start}','')::date AND nullif(p#>>'{values,end}','')::date OR
      EXISTS (SELECT 1 FROM jsonb_array_elements(coalesce(nullif(p#>>'{values,closures}',''),'[]')::jsonb) c
        WHERE slot.date BETWEEN (c->>'start')::date AND (c->>'end')::date AND c->>'location' IN ('all',slot.location_id)))
    THEN RAISE EXCEPTION USING ERRCODE='P0004',MESSAGE='The school or location is closed on an event date.'; END IF;
    IF EXISTS (SELECT 1 FROM public.operational_events e JOIN public.operational_event_occurrences o ON o.tenant_id=e.tenant_id AND o.event_id=e.id
      WHERE e.tenant_id=p_tenant AND e.id<>slot.id AND e.status='scheduled' AND o.status='scheduled' AND o.date=slot.date
        AND e.location_id=slot.location_id AND e.room_id=slot.room_id AND tsrange(wall,ending,'[)') &&
        tsrange(o.date+e.starts_at,o.date+e.starts_at+e.duration_minutes*interval '1 minute','[)'))
      OR EXISTS (SELECT 1 FROM public.operational_calendar_occurrences o JOIN public.operational_calendar_series s ON s.tenant_id=o.tenant_id AND s.id=o.series_id
        WHERE o.tenant_id=p_tenant AND o.status='confirmed' AND o.location=binding.calendar_location AND o.room=binding.calendar_room
          AND (s.timezone<>zone OR tsrange(wall,ending,'[)') && tsrange(o.wall_start,o.wall_start+o.duration_minutes*interval '1 minute','[)')))
      OR EXISTS (SELECT 1 FROM public.operational_admin_assignments a JOIN public.operational_admin_occurrences o ON o.tenant_id=a.tenant_id AND o.assignment_id=a.id
        WHERE a.tenant_id=p_tenant AND a.event_id IS NULL AND o.status='confirmed' AND o.date=slot.date
          AND a.location_id=slot.location_id AND a.room_id=slot.room_id AND tsrange(wall,ending,'[)') &&
          tsrange(o.date+a.starts_at,o.date+a.starts_at+a.duration_minutes*interval '1 minute','[)'))
      OR EXISTS (SELECT 1 FROM jsonb_array_elements(policy->'blocks') b WHERE b->>'location_id'=slot.location_id AND b->>'room_id'=slot.room_id
        AND tsrange(wall,ending,'[)') && tsrange((b->>'start')::timestamp,(b->>'end')::timestamp,'[)'))
      OR frozen_conflict
    THEN RAISE EXCEPTION USING ERRCODE='23P01',MESSAGE='Calendar resource overlap'; END IF;
  END LOOP;
END;
$$;

-- Ordinary/recurring lessons, duties and settings already call this authority.
DO $$
DECLARE definition text:=pg_get_functiondef('public.validate_operational_admin(uuid)'::regprocedure);
  ending integer;
BEGIN
  -- Preserve the actual installed body, including its freeze wrapper when present.
  ending:=strpos(reverse(definition),reverse('END;'));
  IF ending=0 THEN RAISE EXCEPTION 'Unexpected Admin validator'; END IF;
  EXECUTE overlay(definition placing $guard$
    BEGIN
      PERFORM public.validate_operational_event_rooms(p_tenant);
    EXCEPTION WHEN exclusion_violation THEN
      RAISE EXCEPTION 'Calendar resource overlap';
    END;
  $guard$ from length(definition)-ending-length('END;')+2 for 0);
END;
$$;

DO $$
DECLARE definition text:=pg_get_functiondef('public.write_operational_event(uuid,uuid,text,jsonb)'::regprocedure);
  start_marker text:='    SELECT count(*) FROM public.operational_events e WHERE e.tenant_id=p_tenant AND e.starts_on=v_starts';
  end_marker text:='    INSERT INTO public.operational_events(id,tenant_id,name,event_type_id,event_type_name,location_id,room_id,';
  check_member text:='PERFORM public.operational_enrollment_member(p_tenant,p_actor,p_auth_source);';
  stale_check text:='    IF (p_proposal->>''revision'') IS NULL';
BEGIN
  IF strpos(definition,start_marker)=0 OR strpos(definition,end_marker)<=strpos(definition,start_marker) OR strpos(definition,check_member)=0 THEN
    RAISE EXCEPTION 'Unexpected event writer predecessor'; END IF;
  definition:=overlay(definition placing $code$
    SELECT r->'values' INTO saved_type FROM public.academy_workspaces w
      CROSS JOIN LATERAL jsonb_array_elements(w.state#>'{setup,eventTypes}') r
      WHERE w.tenant_id=p_tenant AND r->>'id'=p_proposal->>'event_type_id' AND r#>>'{values,enabled}'='Yes';
    IF nullif(trim(saved_type->>'name'),'') IS NULL THEN
      RAISE EXCEPTION USING ERRCODE='P0004',MESSAGE='Choose an available event type from School Onboarding.';
    END IF;
    IF saved_type->>'requiresStaff'='Yes' AND coalesce(saved_type->>'minimumStaff','') !~ '^[1-9][0-9]{0,2}$' THEN
      RAISE EXCEPTION USING ERRCODE='P0004',MESSAGE='Correct the staffing minimum in School Onboarding.';
    END IF;
$code$ from strpos(definition,start_marker) for strpos(definition,end_marker)-strpos(definition,start_marker));
  definition:=replace(definition,'v_reason text;','v_reason text; saved_type jsonb; cancelled_from jsonb;');
  definition:=replace(definition,check_member,'PERFORM public.lock_operational_event_schedule(p_tenant,p_actor,p_auth_source);');
  definition:=replace(definition,stale_check,'    cancelled_from:=to_jsonb(event);'||chr(10)||stale_check);
  definition:=replace(definition,'capacity,notes)','capacity,notes,minimum_staff)');
  definition:=replace(definition,'coalesce(p_proposal->>''event_type_name'','''')','saved_type->>''name''');
  definition:=replace(definition,'left(coalesce(p_proposal->>''notes'',''''),2000))',
    'left(coalesce(p_proposal->>''notes'',''''),2000),CASE WHEN saved_type->>''requiresStaff''=''Yes'' THEN (saved_type->>''minimumStaff'')::int ELSE 0 END)');
  definition:=replace(definition,'FROM unnest(dates) d;','FROM unnest(dates) d; PERFORM public.validate_operational_event_rooms(p_tenant,id);');
  EXECUTE replace(definition,'CASE WHEN action=''cancel'' THEN to_jsonb(event) END','cancelled_from');
END;
$$;

DROP INDEX public.operational_event_one_instructor;
CREATE UNIQUE INDEX operational_event_distinct_instructors ON public.operational_admin_assignments(tenant_id,event_id,person_id) WHERE event_id IS NOT NULL;

CREATE FUNCTION public.manage_operational_event_staffing(p_tenant uuid,p_actor uuid,p_auth_source text,p_event uuid,
  p_instructor uuid DEFAULT NULL,p_expected_revision bigint DEFAULT NULL,p_action text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE e public.operational_events; assignment uuid; before_image jsonb; zone text;
BEGIN
  IF p_action IS NOT NULL THEN
    IF p_action NOT IN ('assign','remove') OR p_instructor IS NULL THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Choose an instructor'; END IF;
    PERFORM public.lock_operational_event_schedule(p_tenant,p_actor,p_auth_source);
    SELECT * INTO e FROM public.operational_events WHERE tenant_id=p_tenant AND id=p_event FOR UPDATE;
  ELSE
    PERFORM public.operational_enrollment_member(p_tenant,p_actor,p_auth_source);
    SELECT * INTO e FROM public.operational_events WHERE tenant_id=p_tenant AND id=p_event;
  END IF;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='P0002',MESSAGE='Event unavailable'; END IF;
  IF p_action IS NOT NULL THEN
    IF e.status<>'scheduled' OR e.staffing_revision IS DISTINCT FROM p_expected_revision THEN
      RAISE EXCEPTION USING ERRCODE='P0003',MESSAGE='Event staffing has changed. Reload before saving.';
    END IF;
    SELECT id INTO assignment FROM public.operational_admin_assignments WHERE tenant_id=p_tenant AND event_id=p_event AND person_id=p_instructor;
    IF p_action='assign' THEN
      IF NOT EXISTS (SELECT 1 FROM public.instructors i JOIN public.people p ON p.id=i.person_id AND p.tenant_id=i.tenant_id
        WHERE i.tenant_id=p_tenant AND p.id=p_instructor AND lower(coalesce(p.custom_fields->>'staff_status','active')) NOT IN ('sunset','inactive','ended','archived'))
      THEN RAISE EXCEPTION USING ERRCODE='P0004',MESSAGE='Choose an active instructor from this school.'; END IF;
      SELECT state#>>'{setup,school,0,values,timezone}' INTO zone FROM public.academy_workspaces WHERE tenant_id=p_tenant;
      before_image:=public.operational_admin_image(p_tenant,assignment);
      INSERT INTO public.operational_admin_assignments (id,tenant_id,timezone,person_id,responsibility_id,responsibility_name,
        location_id,room_id,starts_on,through_date,starts_at,duration_minutes,repeat,include_ten_minute_break,notes,event_id,priority)
      VALUES (coalesce(assignment,gen_random_uuid()),p_tenant,zone,p_instructor,e.event_type_id,e.name,e.location_id,'',e.starts_on,e.through_date,
        e.starts_at,e.duration_minutes,'daily',false,'',p_event,'hold')
      ON CONFLICT (id) DO UPDATE SET revision=operational_admin_assignments.revision+1 RETURNING id INTO assignment;
      INSERT INTO public.operational_admin_occurrences (tenant_id,assignment_id,date)
      SELECT p_tenant,assignment,o.date FROM public.operational_event_occurrences o
      WHERE o.tenant_id=p_tenant AND o.event_id=p_event AND o.status='scheduled'
      ON CONFLICT (assignment_id,date) DO UPDATE SET status='confirmed';
      PERFORM public.validate_operational_admin(p_tenant);
    ELSE
      IF assignment IS NULL THEN RAISE EXCEPTION USING ERRCODE='P0003',MESSAGE='Instructor is no longer assigned'; END IF;
      before_image:=public.operational_admin_image(p_tenant,assignment);
      UPDATE public.operational_admin_occurrences SET status='cancelled' WHERE tenant_id=p_tenant AND assignment_id=assignment;
      UPDATE public.operational_admin_assignments SET revision=revision+1 WHERE tenant_id=p_tenant AND id=assignment;
    END IF;
    INSERT INTO public.operational_admin_changes(tenant_id,assignment_id,actor_membership_id,auth_source,reason,before_image,after_image)
    VALUES(p_tenant,assignment,p_actor,p_auth_source,CASE p_action WHEN 'assign' THEN 'Assigned event instructor' ELSE 'Removed event instructor' END,
      before_image,public.operational_admin_image(p_tenant,assignment));
    UPDATE public.operational_events SET staffing_revision=staffing_revision+1 WHERE tenant_id=p_tenant AND id=p_event RETURNING * INTO e;
  END IF;
  RETURN jsonb_build_object('event',to_jsonb(e)-'tenant_id','revision',e.staffing_revision,
    'assigned',coalesce((SELECT jsonb_agg(jsonb_build_object('id',p.id,'name',trim(concat_ws(' ',p.first_name,p.last_name))) ORDER BY p.first_name,p.last_name,p.id)
      FROM public.operational_admin_assignments a JOIN public.people p ON p.tenant_id=a.tenant_id AND p.id=a.person_id
      WHERE a.tenant_id=p_tenant AND a.event_id=p_event AND EXISTS (SELECT 1 FROM public.operational_admin_occurrences o
        WHERE o.tenant_id=a.tenant_id AND o.assignment_id=a.id AND o.status='confirmed')),'[]'::jsonb),
    'instructors',coalesce((SELECT jsonb_agg(x ORDER BY x->>'name',x->>'id') FROM (
      SELECT DISTINCT jsonb_build_object('id',p.id,'name',coalesce(nullif(trim(concat_ws(' ',p.first_name,p.last_name)),''),'Unnamed instructor')) x
      FROM public.instructors i JOIN public.people p ON p.id=i.person_id AND p.tenant_id=i.tenant_id
      WHERE i.tenant_id=p_tenant AND lower(coalesce(p.custom_fields->>'staff_status','active')) NOT IN ('sunset','inactive','ended','archived')
    ) available),'[]'::jsonb));
END;
$$;

CREATE OR REPLACE FUNCTION public.cancel_operational_event_staffing() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE assignment uuid; before_image jsonb;
BEGIN
  IF NEW.after_image->>'status' IS DISTINCT FROM 'cancelled' THEN RETURN NEW; END IF;
  FOR assignment IN SELECT a.id FROM public.operational_admin_assignments a WHERE a.tenant_id=NEW.tenant_id AND a.event_id=NEW.event_id
    AND EXISTS (SELECT 1 FROM public.operational_admin_occurrences o WHERE o.tenant_id=a.tenant_id AND o.assignment_id=a.id AND o.status='confirmed') LOOP
    before_image:=public.operational_admin_image(NEW.tenant_id,assignment);
    UPDATE public.operational_admin_occurrences SET status='cancelled' WHERE tenant_id=NEW.tenant_id AND assignment_id=assignment;
    UPDATE public.operational_admin_assignments SET revision=revision+1 WHERE tenant_id=NEW.tenant_id AND id=assignment;
    INSERT INTO public.operational_admin_changes(tenant_id,assignment_id,actor_membership_id,auth_source,reason,before_image,after_image)
    VALUES(NEW.tenant_id,assignment,NEW.actor_membership_id,NEW.auth_source,NEW.reason,before_image,public.operational_admin_image(NEW.tenant_id,assignment));
  END LOOP;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.read_operational_event_calendar(p_tenant uuid,p_actor uuid,p_auth_source text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
  PERFORM public.operational_enrollment_member(p_tenant,p_actor,p_auth_source);
  RETURN coalesce((SELECT jsonb_agg(jsonb_build_object('event_id',e.id,'name',e.name,'event_type',e.event_type_name,
    'location_id',e.location_id,'room_id',e.room_id,'date',o.date,'starts_at',e.starts_at,'duration_minutes',e.duration_minutes,
    'minimum_staff',e.minimum_staff,'instructor_ids',staff.ids,'instructor_names',staff.names,
    'instructor_id',staff.ids[1],'instructor_name',staff.names[1]) ORDER BY o.date,e.starts_at,e.id)
    FROM public.operational_events e JOIN public.operational_event_occurrences o ON o.tenant_id=e.tenant_id AND o.event_id=e.id
    CROSS JOIN LATERAL (SELECT coalesce(array_agg(p.id ORDER BY p.first_name,p.last_name,p.id),'{}') AS ids,
      coalesce(array_agg(trim(concat_ws(' ',p.first_name,p.last_name)) ORDER BY p.first_name,p.last_name,p.id),'{}') AS names
      FROM public.operational_admin_assignments a JOIN public.operational_admin_occurrences ao ON ao.tenant_id=a.tenant_id AND ao.assignment_id=a.id
      JOIN public.people p ON p.tenant_id=a.tenant_id AND p.id=a.person_id
      WHERE a.tenant_id=e.tenant_id AND a.event_id=e.id AND ao.date=o.date AND ao.status='confirmed') staff
    WHERE e.tenant_id=p_tenant AND e.status='scheduled' AND o.status='scheduled'),'[]'::jsonb);
END;
$$;

REVOKE ALL ON FUNCTION public.lock_operational_event_schedule(uuid,uuid,text),public.validate_operational_event_rooms(uuid,uuid),
  public.manage_operational_event_staffing(uuid,uuid,text,uuid,uuid,bigint,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.manage_operational_event_staffing(uuid,uuid,text,uuid,uuid,bigint,text) TO service_role;
-- The single-instructor entry point cannot remain a second writer.
REVOKE EXECUTE ON FUNCTION public.operational_event_staffing(uuid,uuid,text,uuid,uuid,bigint) FROM service_role;
COMMIT;