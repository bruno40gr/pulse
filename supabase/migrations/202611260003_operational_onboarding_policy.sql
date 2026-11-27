BEGIN;

-- Additive upgrade after the deliberate fail-closed checkpoint. No data seed,
-- sample promotion, schedule import or feature enablement occurs here.
CREATE TABLE public.operational_resource_bindings (
  tenant_id uuid NOT NULL REFERENCES public.tenants(id),
  location_id text NOT NULL,
  room_id text NOT NULL,
  calendar_location text NOT NULL,
  calendar_room text NOT NULL,
  reviewed_by uuid NOT NULL REFERENCES public.tenant_memberships(id),
  reviewed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id,location_id,room_id),
  UNIQUE (tenant_id,calendar_location,calendar_room)
);
ALTER TABLE public.operational_resource_bindings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.operational_resource_bindings FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.operational_onboarding_owner(p_tenant uuid,p_actor uuid,p_auth_source text)
RETURNS void LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN
  IF p_auth_source IS NULL OR p_auth_source NOT IN ('supabase','legacy') OR NOT EXISTS (
    SELECT 1 FROM public.tenant_memberships m JOIN public.roles r ON r.id=m.role_id AND r.tenant_id=m.tenant_id
    WHERE m.id=p_actor AND m.tenant_id=p_tenant AND r.key='owner' AND
      ((p_auth_source='supabase' AND m.status='active') OR
       (p_auth_source='legacy' AND m.legacy_access_enabled IS TRUE AND m.status IN ('unclaimed','invited','active')))
  ) THEN RAISE EXCEPTION 'School owner authorization required'; END IF;
END;
$$;

CREATE FUNCTION public.validate_operational_setup(p_tenant uuid,p_setup jsonb)
RETURNS void LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
DECLARE loc jsonb; room jsonb; teacher jsonb; block jsonb; item jsonb; policy jsonb; zone text;
  ids text[]:=ARRAY[]::text[]; location_ids text[]:=ARRAY[]::text[]; teacher_ids text[]:=ARRAY[]::text[]; service_ids text[];
BEGIN
  IF jsonb_typeof(p_setup) IS DISTINCT FROM 'object' OR octet_length(p_setup::text)>2000000 THEN RAISE EXCEPTION 'Invalid school setup'; END IF;
  FOREACH zone IN ARRAY ARRAY['school','locations','teachers','services','policies'] LOOP
    IF jsonb_typeof(p_setup->zone) IS DISTINCT FROM 'array' OR jsonb_array_length(p_setup->zone)>1000 THEN RAISE EXCEPTION 'Invalid setup section'; END IF;
  END LOOP;
  IF jsonb_array_length(p_setup->'school')<>1 THEN RAISE EXCEPTION 'One school timezone required'; END IF;
  zone:=p_setup#>>'{school,0,values,timezone}';
  IF zone IS NULL OR position('/' IN zone)=0 OR NOT EXISTS(SELECT 1 FROM pg_timezone_names WHERE name=zone) THEN RAISE EXCEPTION 'Verified school timezone required'; END IF;
  SELECT coalesce(array_agg(x->>'id'),ARRAY[]::text[]) INTO service_ids FROM jsonb_array_elements(p_setup->'services') x;
  IF cardinality(service_ids)<>(SELECT count(DISTINCT x) FROM unnest(service_ids) x) OR EXISTS(SELECT 1 FROM unnest(service_ids) x WHERE x IS NULL OR length(trim(x))=0) THEN RAISE EXCEPTION 'Service identities must be unique'; END IF;
  FOR loc IN SELECT * FROM jsonb_array_elements(p_setup->'locations') LOOP
    IF nullif(trim(loc->>'id'),'') IS NULL OR loc->>'id'=ANY(location_ids) OR nullif(trim(loc#>>'{values,name}'),'') IS NULL OR jsonb_typeof(loc->'rooms') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Invalid location identity'; END IF;
    location_ids:=array_append(location_ids,loc->>'id');
    FOR room IN SELECT * FROM jsonb_array_elements(loc->'rooms') LOOP
      IF nullif(trim(room->>'id'),'') IS NULL OR room->>'id'=ANY(ids) OR nullif(trim(room->>'name'),'') IS NULL OR length(room->>'name')>200 THEN RAISE EXCEPTION 'Invalid or duplicate room identity'; END IF;
      ids:=array_append(ids,room->>'id');
      -- Blank capacity is an honest unknown, never the owner lower bound of 3.
      IF coalesce(room->>'capacity','')<>'' AND (room->>'capacity' !~ '^[1-9][0-9]{0,5}$' OR jsonb_typeof(room->'capacity')<>'string') THEN RAISE EXCEPTION 'Invalid room capacity'; END IF;
      IF jsonb_typeof(room->'serviceIds') IS DISTINCT FROM 'array' OR EXISTS(SELECT 1 FROM jsonb_array_elements_text(room->'serviceIds') x WHERE NOT x=ANY(service_ids)) OR (room ? 'allServices' AND jsonb_typeof(room->'allServices')<>'boolean') THEN RAISE EXCEPTION 'Invalid room services'; END IF;
    END LOOP;
  END LOOP;
  FOR teacher IN SELECT * FROM jsonb_array_elements(p_setup->'teachers') LOOP
    IF nullif(teacher->>'id','') IS NULL OR teacher->>'id'=ANY(teacher_ids) OR
      (SELECT count(*) FROM public.instructors i JOIN public.people p ON p.id=i.person_id AND p.tenant_id=i.tenant_id WHERE i.tenant_id=p_tenant AND p.id::text=teacher->>'id' AND lower(coalesce(p.custom_fields->>'staff_status','active')) NOT IN ('sunset','inactive','ended','archived'))<>1
    THEN RAISE EXCEPTION 'Choose an active native instructor identity'; END IF;
    teacher_ids:=array_append(teacher_ids,teacher->>'id');
    FOR zone IN SELECT unnest(ARRAY['availability','availabilityWeeks','availabilityOverrides','timeOff']) LOOP
      IF coalesce(teacher#>>ARRAY['values',zone],'')<>'' THEN
        item:=(teacher#>>ARRAY['values',zone])::jsonb;
        IF jsonb_typeof(item)<>'array' OR jsonb_array_length(item)>1000 THEN RAISE EXCEPTION 'Invalid teacher availability'; END IF;
      END IF;
    END LOOP;
    FOR block IN SELECT * FROM jsonb_array_elements(coalesce(nullif(teacher#>>'{values,availability}',''),'[]')::jsonb) LOOP
      IF coalesce(block->>'day','') !~ '^[0-6]$' OR coalesce(block->>'from','') !~ '^[0-9]{1,4}$' OR coalesce(block->>'to','') !~ '^[0-9]{1,4}$' OR (block->>'from')::int<0 OR (block->>'to')::int>1440 OR (block->>'from')::int >= (block->>'to')::int THEN RAISE EXCEPTION 'Invalid weekly hours'; END IF;
    END LOOP;
    FOR item IN SELECT * FROM jsonb_array_elements(coalesce(nullif(teacher#>>'{values,availabilityWeeks}',''),'[]')::jsonb) LOOP
      IF coalesce(item->>'week','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' OR extract(isodow FROM (item->>'week')::date)<>1 OR jsonb_typeof(item->'blocks') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Invalid effective week'; END IF;
      FOR block IN SELECT * FROM jsonb_array_elements(item->'blocks') LOOP
        IF coalesce(block->>'day','') !~ '^[0-6]$' OR coalesce(block->>'from','') !~ '^[0-9]{1,4}$' OR coalesce(block->>'to','') !~ '^[0-9]{1,4}$' OR (block->>'from')::int<0 OR (block->>'to')::int>1440 OR (block->>'from')::int>=(block->>'to')::int THEN RAISE EXCEPTION 'Invalid effective hours'; END IF;
      END LOOP;
    END LOOP;
    FOR item IN SELECT * FROM jsonb_array_elements(coalesce(nullif(teacher#>>'{values,availabilityOverrides}',''),'[]')::jsonb) LOOP
      IF coalesce(item->>'date','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' OR (item->>'date')::date IS NULL OR jsonb_typeof(item->'blocks') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Invalid date override'; END IF;
      FOR block IN SELECT * FROM jsonb_array_elements(item->'blocks') LOOP
        IF coalesce(block->>'from','') !~ '^[0-9]{1,4}$' OR coalesce(block->>'to','') !~ '^[0-9]{1,4}$' OR (block->>'from')::int<0 OR (block->>'to')::int>1440 OR (block->>'from')::int>=(block->>'to')::int THEN RAISE EXCEPTION 'Invalid date hours'; END IF;
      END LOOP;
    END LOOP;
    FOR item IN SELECT * FROM jsonb_array_elements(coalesce(nullif(teacher#>>'{values,timeOff}',''),'[]')::jsonb) LOOP
      IF coalesce(item->>'start','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' OR coalesce(item->>'end','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' OR (item->>'end')::date<(item->>'start')::date OR jsonb_typeof(item->'allDay') IS DISTINCT FROM 'boolean' THEN RAISE EXCEPTION 'Invalid time off'; END IF;
      IF item->'allDay'='false'::jsonb AND (coalesce(item->>'from','') !~ '^[0-9]{1,4}$' OR coalesce(item->>'to','') !~ '^[0-9]{1,4}$' OR (item->>'from')::int<0 OR (item->>'to')::int>1440 OR (item->>'from')::int>=(item->>'to')::int) THEN RAISE EXCEPTION 'Invalid partial time off'; END IF;
    END LOOP;
  END LOOP;
  IF jsonb_typeof(p_setup->'calendarPolicy') IS DISTINCT FROM 'array' OR jsonb_array_length(p_setup->'calendarPolicy')<>1 THEN RAISE EXCEPTION 'Calendar review required'; END IF;
  policy:=(p_setup#>>'{calendarPolicy,0,values,policy}')::jsonb;
  IF policy->>'version' IS DISTINCT FROM '1' OR policy->>'capacity_unit' IS DISTINCT FROM 'everyone' OR jsonb_typeof(policy->'series') IS DISTINCT FROM 'array' OR jsonb_typeof(policy->'blocks') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Confirm all occupants count toward room capacity'; END IF;
  -- Incomplete onboarding can be saved, but cannot authorize a booking.
  IF coalesce(policy->>'commitments_reviewed_from','')<>'' OR coalesce(policy->>'commitments_reviewed_through','')<>'' THEN
    IF (policy->>'commitments_reviewed_from')::date IS NULL OR (policy->>'commitments_reviewed_through')::date IS NULL OR (policy->>'commitments_reviewed_from')::date>(policy->>'commitments_reviewed_through')::date THEN RAISE EXCEPTION 'Invalid commitment review horizon'; END IF;
  END IF;
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(policy->'series') x GROUP BY x->>'series_id' HAVING count(*)>1) THEN RAISE EXCEPTION 'Duplicate session review'; END IF;
  FOR item IN SELECT * FROM jsonb_array_elements(policy->'series') LOOP
    IF NOT EXISTS(SELECT 1 FROM public.operational_calendar_series WHERE tenant_id=p_tenant AND id::text=item->>'series_id') OR NOT coalesce(item->>'service_id','')=ANY(service_ids) OR coalesce(item->>'required_people','') !~ '^[1-9][0-9]{0,5}$' THEN RAISE EXCEPTION 'Review native session, service and total occupants'; END IF;
    -- Current operational series is one student with one instructor, not an
    -- inferred group roster. Extras (parents/assistants) must be included.
    IF (item->>'required_people')::int<2 THEN RAISE EXCEPTION 'Student and instructor both occupy the room'; END IF;
  END LOOP;
  FOR block IN SELECT * FROM jsonb_array_elements(policy->'blocks') LOOP
    IF nullif(block->>'id','') IS NULL OR (block->>'start')::timestamp IS NULL OR (block->>'end')::timestamp IS NULL OR (block->>'start')::timestamp >= (block->>'end')::timestamp OR (coalesce(block->>'teacher_person_id','')='' AND coalesce(block->>'room_id','')='') THEN RAISE EXCEPTION 'Invalid external commitment'; END IF;
    IF coalesce(block->>'teacher_person_id','')<>'' AND NOT (block->>'teacher_person_id')=ANY(teacher_ids) THEN RAISE EXCEPTION 'Unknown commitment teacher'; END IF;
    IF coalesce(block->>'room_id','')<>'' AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(p_setup->'locations') l CROSS JOIN LATERAL jsonb_array_elements(l->'rooms') r WHERE l->>'id'=block->>'location_id' AND r->>'id'=block->>'room_id') THEN RAISE EXCEPTION 'Unknown commitment room'; END IF;
  END LOOP;
END;
$$;

-- General workspace autosave is not a resource-review authority. Preserve its
-- snapshot edits, but prohibit policy/setup edits once live policy exists.
-- Both paths serialize on the same table lock before inspecting revisions.
ALTER FUNCTION public.save_academy_workspace(uuid,uuid,bigint,jsonb) RENAME TO save_academy_workspace_before_operational_policy;
CREATE FUNCTION public.save_academy_workspace(p_tenant uuid,p_actor uuid,p_revision bigint,p_state jsonb)
RETURNS jsonb LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
DECLARE old_state jsonb;
BEGIN
  LOCK TABLE public.academy_workspaces IN SHARE ROW EXCLUSIVE MODE;
  SELECT state INTO old_state FROM public.academy_workspaces WHERE tenant_id=p_tenant;
  IF p_state#>'{setup,calendarPolicy}' IS DISTINCT FROM old_state#>'{setup,calendarPolicy}' OR
    (old_state#>'{setup,calendarPolicy}' IS NOT NULL AND p_state->'setup' IS DISTINCT FROM old_state->'setup') THEN
    RAISE EXCEPTION 'Use owner scheduling onboarding to review resource settings';
  END IF;
  RETURN public.save_academy_workspace_before_operational_policy(p_tenant,p_actor,p_revision,p_state);
END;
$$;
REVOKE ALL ON FUNCTION public.save_academy_workspace_before_operational_policy(uuid,uuid,bigint,jsonb),public.save_academy_workspace(uuid,uuid,bigint,jsonb) FROM PUBLIC,anon,authenticated,service_role;
-- Wrapper is not SECURITY DEFINER; retains only the existing service-role
-- access and calls a private implementation via a narrow definer wrapper.
ALTER FUNCTION public.save_academy_workspace(uuid,uuid,bigint,jsonb) SECURITY DEFINER;
GRANT EXECUTE ON FUNCTION public.save_academy_workspace(uuid,uuid,bigint,jsonb) TO service_role;

CREATE FUNCTION public.operational_onboarding_gateway(p_tenant uuid,p_actor uuid,p_auth_source text,p_action text,p_revision bigint DEFAULT NULL,p_setup jsonb DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE school public.academy_workspaces; loc jsonb; room jsonb;
BEGIN
  IF current_setting('transaction_isolation')<>'read committed' THEN RAISE EXCEPTION 'School settings require read committed isolation'; END IF;
  PERFORM public.operational_onboarding_owner(p_tenant,p_actor,p_auth_source);
  LOCK TABLE public.operational_calendar_series,public.operational_calendar_segments,public.operational_calendar_occurrences,public.operational_calendar_changes IN SHARE ROW EXCLUSIVE MODE;
  LOCK TABLE public.tenant_memberships,public.roles,public.enrollments,public.students,public.people,public.instructors IN SHARE MODE;
  PERFORM public.operational_onboarding_owner(p_tenant,p_actor,p_auth_source);
  IF p_action NOT IN ('read','save') OR p_action IS NULL THEN RAISE EXCEPTION 'Invalid onboarding action'; END IF;
  -- Same lock order as calendar corrections; serialize writers and policy reads.
  LOCK TABLE public.academy_workspaces IN SHARE ROW EXCLUSIVE MODE;
  SELECT * INTO school FROM public.academy_workspaces WHERE tenant_id=p_tenant FOR UPDATE;
  IF school.state IS NOT NULL AND (school.state#>'{snapshot,data,demoSchool}' IS DISTINCT FROM 'false'::jsonb AND school.state#>'{snapshot,data,demoSchool}' IS NOT NULL) THEN RAISE EXCEPTION 'Sample records cannot become a live school'; END IF;
  IF p_action='read' THEN
    RETURN jsonb_build_object('revision',coalesce(school.revision,0),'setup',school.state->'setup',
      'instructors',coalesce((SELECT jsonb_agg(jsonb_build_object('id',p.id,'name',coalesce(nullif(trim(concat_ws(' ',to_jsonb(p)->>'first_name',to_jsonb(p)->>'last_name')),''),p.id::text))) FROM public.instructors i JOIN public.people p ON p.id=i.person_id AND p.tenant_id=i.tenant_id WHERE i.tenant_id=p_tenant AND lower(coalesce(p.custom_fields->>'staff_status','active')) NOT IN ('sunset','inactive','ended','archived')),'[]'::jsonb),
      'series',coalesce((SELECT jsonb_agg(jsonb_build_object('id',id,'source_subscription_id',source_subscription_id,'starts_on',starts_on,'through_date',through_date)) FROM public.operational_calendar_series WHERE tenant_id=p_tenant),'[]'::jsonb),
      'bindings',coalesce((SELECT jsonb_agg(to_jsonb(b)-ARRAY['tenant_id','reviewed_by','reviewed_at']) FROM public.operational_resource_bindings b WHERE b.tenant_id=p_tenant),'[]'::jsonb));
  END IF;
  IF p_revision IS NULL OR p_revision<0 THEN RAISE EXCEPTION 'Revision required'; END IF;
  IF coalesce(school.revision,0)<>p_revision THEN RETURN jsonb_build_object('conflict',true,'revision',school.revision); END IF;
  PERFORM public.validate_operational_setup(p_tenant,p_setup);
  -- Bindings are created only by this authorized review operation, not by a
  -- general workspace autosave. Existing bindings are immutable: renaming a
  -- label never silently redirects an operational resource to another room.
  FOR loc IN SELECT * FROM jsonb_array_elements(p_setup->'locations') LOOP
    FOR room IN SELECT * FROM jsonb_array_elements(loc->'rooms') LOOP
      IF nullif(trim(room->>'calendarLocation'),'') IS NOT NULL AND nullif(trim(room->>'calendarRoom'),'') IS NOT NULL THEN
        IF EXISTS(SELECT 1 FROM public.operational_resource_bindings WHERE tenant_id=p_tenant AND location_id=loc->>'id' AND room_id=room->>'id' AND (calendar_location<>room->>'calendarLocation' OR calendar_room<>room->>'calendarRoom')) THEN RAISE EXCEPTION 'Existing resource binding requires separate identity migration'; END IF;
        INSERT INTO public.operational_resource_bindings(tenant_id,location_id,room_id,calendar_location,calendar_room,reviewed_by)
          VALUES(p_tenant,loc->>'id',room->>'id',room->>'calendarLocation',room->>'calendarRoom',p_actor) ON CONFLICT(tenant_id,location_id,room_id) DO NOTHING;
      END IF;
    END LOOP;
  END LOOP;
  INSERT INTO public.academy_workspaces(tenant_id,revision,state,updated_by)
    VALUES(p_tenant,1,jsonb_build_object('version',1,'snapshot',jsonb_build_object('data',jsonb_build_object('demoSchool',false,'students','[]'::jsonb,'accounts','[]'::jsonb,'lessons','[]'::jsonb),'makeups','{}'::jsonb),'setup',p_setup),p_actor)
    ON CONFLICT(tenant_id) DO UPDATE SET state=jsonb_set(coalesce(academy_workspaces.state,'{"version":1,"snapshot":{"data":{"demoSchool":false,"students":[],"accounts":[],"lessons":[]},"makeups":{}}}'::jsonb),'{setup}',p_setup),revision=academy_workspaces.revision+1,updated_at=now(),updated_by=p_actor;
  RETURN jsonb_build_object('revision',p_revision+1);
END;
$$;

CREATE FUNCTION public.validate_operational_reservations(p_tenant uuid,p_series uuid)
RETURNS void LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
DECLARE setup jsonb; policy jsonb; o public.operational_calendar_occurrences; s public.operational_calendar_series;
  binding public.operational_resource_bindings; loc jsonb; room jsonb; teacher jsonb; item jsonb; blocks jsonb;
  minute_start int; minute_end int; weekday int; occupants int; service text; zone text; overrides int;
BEGIN
  SELECT state->'setup' INTO setup FROM public.academy_workspaces WHERE tenant_id=p_tenant AND state#>'{snapshot,data,demoSchool}' IS DISTINCT FROM 'true'::jsonb;
  IF setup IS NULL THEN RAISE EXCEPTION 'Saved school settings required before scheduling'; END IF;
  PERFORM public.validate_operational_setup(p_tenant,setup);
  policy:=(setup#>>'{calendarPolicy,0,values,policy}')::jsonb;
  zone:=setup#>>'{school,0,values,timezone}';
  SELECT * INTO s FROM public.operational_calendar_series WHERE id=p_series AND tenant_id=p_tenant;
  IF s.timezone IS DISTINCT FROM zone THEN RAISE EXCEPTION 'Saved school timezone requires verification'; END IF;
  SELECT x INTO item FROM jsonb_array_elements(policy->'series') x WHERE x->>'series_id'=p_series::text;
  IF item IS NULL THEN RAISE EXCEPTION 'Session service and total occupants require owner review'; END IF;
  occupants:=(item->>'required_people')::int; service:=item->>'service_id';
  FOR o IN SELECT * FROM public.operational_calendar_occurrences WHERE series_id=p_series AND tenant_id=p_tenant AND status='confirmed' LOOP
    IF nullif(policy->>'commitments_reviewed_from','') IS NULL OR nullif(policy->>'commitments_reviewed_through','') IS NULL OR o.wall_start::date NOT BETWEEN (policy->>'commitments_reviewed_from')::date AND (policy->>'commitments_reviewed_through')::date THEN RAISE EXCEPTION 'Existing commitments must be reviewed through the booking horizon'; END IF;
    SELECT * INTO binding FROM public.operational_resource_bindings WHERE tenant_id=p_tenant AND calendar_location=o.location AND calendar_room=o.room;
    IF NOT FOUND THEN RAISE EXCEPTION 'Room identity requires owner review'; END IF;
    SELECT l,r INTO loc,room FROM jsonb_array_elements(setup->'locations') l CROSS JOIN LATERAL jsonb_array_elements(l->'rooms') r WHERE l->>'id'=binding.location_id AND r->>'id'=binding.room_id;
    IF room IS NULL OR coalesce(room->>'capacity','')='' THEN RAISE EXCEPTION 'Exact room capacity required'; END IF;
    IF occupants>(room->>'capacity')::int THEN RAISE EXCEPTION 'Room capacity exceeded (all occupants including staff)'; END IF;
    IF room->'allServices' IS DISTINCT FROM 'true'::jsonb AND NOT (room->'serviceIds') ? service THEN RAISE EXCEPTION 'Room does not support this service'; END IF;
    SELECT x INTO teacher FROM jsonb_array_elements(setup->'teachers') x WHERE x->>'id'=o.teacher_person_id::text;
    IF teacher IS NULL THEN RAISE EXCEPTION 'Native teacher availability required'; END IF;
    blocks:=coalesce(nullif(teacher#>>'{values,availability}',''),'[]')::jsonb;
    -- Existing onboarding weeks are effective-from replacements, not a
    -- seven-day-only exception. The latest reviewed Monday remains effective.
    SELECT count(*) INTO overrides FROM jsonb_array_elements(coalesce(nullif(teacher#>>'{values,availabilityWeeks}',''),'[]')::jsonb) x WHERE (x->>'week')::date=(SELECT max((w->>'week')::date) FROM jsonb_array_elements(coalesce(nullif(teacher#>>'{values,availabilityWeeks}',''),'[]')::jsonb) w WHERE (w->>'week')::date<=o.wall_start::date);
    IF overrides>0 THEN
      SELECT x->'blocks' INTO blocks FROM jsonb_array_elements((teacher#>>'{values,availabilityWeeks}')::jsonb) x WHERE (x->>'week')::date<=o.wall_start::date ORDER BY (x->>'week')::date DESC LIMIT 1;
      IF overrides>1 THEN RAISE EXCEPTION 'Overlapping effective availability requires review'; END IF;
    END IF;
    SELECT count(*) INTO overrides FROM jsonb_array_elements(coalesce(nullif(teacher#>>'{values,availabilityOverrides}',''),'[]')::jsonb) x WHERE x->>'date'=o.wall_start::date::text;
    IF overrides>1 THEN RAISE EXCEPTION 'Ambiguous date availability'; END IF;
    IF overrides=1 THEN SELECT coalesce(x->'blocks','[]'::jsonb) INTO blocks FROM jsonb_array_elements((teacher#>>'{values,availabilityOverrides}')::jsonb) x WHERE x->>'date'=o.wall_start::date::text; END IF;
    minute_start:=extract(hour FROM o.wall_start)::int*60+extract(minute FROM o.wall_start)::int; minute_end:=minute_start+o.duration_minutes;
    -- Onboarding uses Monday=0, PostgreSQL Sunday=0.
    weekday:=(extract(isodow FROM o.wall_start)::int-1);
    IF jsonb_typeof(blocks) IS DISTINCT FROM 'array' OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(blocks) b WHERE (coalesce((b->>'day')::int,weekday)=weekday) AND (b->>'from')::int<=minute_start AND (b->>'to')::int>=minute_end) THEN RAISE EXCEPTION 'Outside teacher availability'; END IF;
    IF EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(nullif(teacher#>>'{values,timeOff}',''),'[]')::jsonb) x WHERE o.wall_start::date BETWEEN (x->>'start')::date AND (x->>'end')::date AND (x->'allDay'='true'::jsonb OR int4range(minute_start,minute_end,'[)') && int4range((x->>'from')::int,(x->>'to')::int,'[)'))) THEN RAISE EXCEPTION 'Teacher time off'; END IF;
    IF EXISTS(SELECT 1 FROM jsonb_array_elements(policy->'blocks') x WHERE ((x->>'teacher_person_id')=o.teacher_person_id::text OR ((x->>'location_id')=binding.location_id AND (x->>'room_id')=binding.room_id)) AND tsrange((x->>'start')::timestamp,(x->>'end')::timestamp,'[)') && tsrange(o.wall_start,o.wall_start+o.duration_minutes*interval '1 minute','[)')) THEN RAISE EXCEPTION 'External reservation conflict'; END IF;
  END LOOP;
END;
$$;

-- Replace only the checkpoint wrapper, preserving the audited writer and its
-- transaction/authorization/source/audit/overlap semantics. Failure rolls back
-- the writer including revision and audit; previews use this same path.
CREATE OR REPLACE FUNCTION public.correct_operational_calendar(p_tenant uuid,p_actor uuid,p_auth_source text,p_series uuid,p_revision bigint,p_reason text,p_scope text,p_patch jsonb)
RETURNS jsonb LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
DECLARE result jsonb;
BEGIN
  IF current_setting('transaction_isolation')<>'read committed' THEN RAISE EXCEPTION 'Calendar corrections require read committed isolation'; END IF;
  PERFORM public.read_operational_calendar_series(p_tenant,p_actor,p_auth_source,p_series,p_scope='end_schedule');
  LOCK TABLE public.academy_workspaces IN SHARE MODE;
  result:=public.correct_operational_calendar_before_settings_gate(p_tenant,p_actor,p_auth_source,p_series,p_revision,p_reason,p_scope,p_patch);
  IF NOT (p_scope='end_schedule' OR (p_scope='occurrence' AND p_patch->>'status'='cancelled')) THEN
    PERFORM public.validate_operational_reservations(p_tenant,p_series);
  END IF;
  RETURN result;
END;
$$;
REVOKE ALL ON FUNCTION public.operational_onboarding_owner(uuid,uuid,text),public.validate_operational_setup(uuid,jsonb),public.validate_operational_reservations(uuid,uuid),public.operational_onboarding_gateway(uuid,uuid,text,text,bigint,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.operational_onboarding_gateway(uuid,uuid,text,text,bigint,jsonb) TO service_role;
COMMIT;