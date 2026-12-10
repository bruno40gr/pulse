BEGIN;

-- Reuse the installed booking authority, including its room, date and teacher
-- checks. Only a booked configuration at the expected revision may be replaced.
DO $$
DECLARE definition text:=pg_get_functiondef('public.book_operational_event_draft(uuid,uuid,text,uuid,jsonb,bigint)'::regprocedure);
  first_marker text:='  IF previous.booked_event_id IS NOT NULL THEN';
  last_marker text:='  IF p_revision IS NULL';
  save_marker text:='  saved:=public.manage_operational_event_draft(p_tenant,p_actor,p_auth_source,p_id,p_state,p_revision);';
  marker text;
BEGIN
  -- Every replacement is mandatory and unique. A changed predecessor must stop
  -- installation rather than silently omit capacity, staffing or audit safety.
  FOREACH marker IN ARRAY ARRAY[
    'FUNCTION public.book_operational_event_draft(',first_marker,last_marker,save_marker,
    '  INSERT INTO public.operational_events(id,tenant_id,name,event_type_id,event_type_name,location_id,room_id,',
    'CASE WHEN saved_type->>''requiresStaff''=''Yes'' THEN (saved_type->>''minimumStaff'')::int ELSE 0 END);',
    '  FOR activity IN SELECT a FROM jsonb_array_elements(p_state->''activities'') a WHERE nullif(a->>''teacher'','''') IS NOT NULL LOOP',
    '''Event booked from complete editor'',to_jsonb(event)',
    'FOR room_name IN SELECT value FROM jsonb_array_elements_text(room_names) WHERE value<>'''' LOOP',
    'SET room_id=coalesce((SELECT min(room_id) FROM public.operational_event_session_rooms WHERE tenant_id=p_tenant AND event_id=p_id),'''')'
  ] LOOP
    IF (length(definition)-length(replace(definition,marker,'')))/length(marker)<>1 THEN
      RAISE EXCEPTION 'Unexpected event booking predecessor: required fragment missing or repeated';
    END IF;
  END LOOP;
  IF strpos(definition,first_marker)>=strpos(definition,last_marker) THEN
    RAISE EXCEPTION 'Unexpected event booking predecessor: invalid marker order';
  END IF;
  definition:=replace(definition,'FUNCTION public.book_operational_event_draft(', 'FUNCTION public.update_operational_event_configuration(');
  definition:=substr(definition,1,strpos(definition,first_marker)-1)||$body$
  IF previous.booked_event_id IS DISTINCT FROM p_id THEN
    RAISE EXCEPTION USING ERRCODE='P0002',MESSAGE='Saved event configuration unavailable';
  END IF;
  SELECT * INTO event FROM public.operational_events WHERE tenant_id=p_tenant AND id=p_id FOR UPDATE;
  IF event.status IS DISTINCT FROM 'scheduled' THEN
    RAISE EXCEPTION USING ERRCODE='P0003',MESSAGE='Event is no longer scheduled';
  END IF;
$body$||substr(definition,strpos(definition,last_marker));
  definition:=replace(definition,'  INSERT INTO public.operational_events(id,tenant_id,name,event_type_id,event_type_name,location_id,room_id,', $body$
  IF total_capacity < (SELECT count(*) FROM public.operational_event_students WHERE tenant_id=p_tenant AND event_id=p_id AND status='confirmed') THEN
    RAISE EXCEPTION USING ERRCODE='P0004',MESSAGE='Capacity cannot be lower than the confirmed participant count.';
  END IF;
  DELETE FROM public.operational_event_session_rooms WHERE tenant_id=p_tenant AND event_id=p_id;
  DELETE FROM public.operational_event_sessions WHERE tenant_id=p_tenant AND event_id=p_id;
  DELETE FROM public.operational_event_occurrences WHERE tenant_id=p_tenant AND event_id=p_id;
  INSERT INTO public.operational_events(id,tenant_id,name,event_type_id,event_type_name,location_id,room_id,
$body$);
  definition:=replace(definition, 'CASE WHEN saved_type->>''requiresStaff''=''Yes'' THEN (saved_type->>''minimumStaff'')::int ELSE 0 END);', $body$
    CASE WHEN saved_type->>'requiresStaff'='Yes' THEN (saved_type->>'minimumStaff')::int ELSE 0 END)
  ON CONFLICT (id) DO UPDATE SET name=excluded.name,event_type_id=excluded.event_type_id,event_type_name=excluded.event_type_name,
    location_id=excluded.location_id,room_id=excluded.room_id,starts_on=excluded.starts_on,through_date=excluded.through_date,
    starts_at=excluded.starts_at,duration_minutes=excluded.duration_minutes,capacity=excluded.capacity,notes=excluded.notes,
    revision=operational_events.revision+1;
$body$);
  -- Staffing managed separately remains assigned. Move its occurrences with the
  -- event and revalidate every active assignment before committing anything.
  definition:=replace(definition,'  FOR activity IN SELECT a FROM jsonb_array_elements(p_state->''activities'') a WHERE nullif(a->>''teacher'','''') IS NOT NULL LOOP', $body$
  FOR teacher IN SELECT jsonb_build_object('id',a.id,'before',public.operational_admin_image(p_tenant,a.id))
    FROM public.operational_admin_assignments a WHERE a.tenant_id=p_tenant AND a.event_id=p_id
      AND EXISTS (SELECT 1 FROM public.operational_admin_occurrences o WHERE o.tenant_id=p_tenant AND o.assignment_id=a.id AND o.status='confirmed') LOOP
    UPDATE public.operational_admin_assignments SET location_id=location->>'id',responsibility_id=p_state->>'typeId',
      responsibility_name=p_state->>'name',starts_on=first_date,through_date=last_date,starts_at=starting,
      duration_minutes=duration,revision=revision+1 WHERE tenant_id=p_tenant AND id=(teacher->>'id')::uuid;
    DELETE FROM public.operational_admin_occurrences WHERE tenant_id=p_tenant AND assignment_id=(teacher->>'id')::uuid;
    INSERT INTO public.operational_admin_occurrences(tenant_id,assignment_id,date)
      SELECT p_tenant,(teacher->>'id')::uuid,d FROM unnest(offered) d;
    INSERT INTO public.operational_admin_changes(tenant_id,assignment_id,actor_membership_id,auth_source,reason,before_image,after_image)
      VALUES(p_tenant,(teacher->>'id')::uuid,p_actor,p_auth_source,'Updated event schedule',teacher->'before',public.operational_admin_image(p_tenant,(teacher->>'id')::uuid));
  END LOOP;
  PERFORM public.validate_operational_admin(p_tenant);
  UPDATE public.operational_events SET staffing_revision=staffing_revision+1 WHERE tenant_id=p_tenant AND id=p_id;
  FOR activity IN SELECT a FROM jsonb_array_elements(p_state->'activities') a WHERE nullif(a->>'teacher','') IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(previous.state->'activities') old WHERE old->>'teacher'=a->>'teacher') LOOP
$body$);
  definition:=replace(definition,save_marker,$body$
  UPDATE public.operational_event_drafts SET state=p_state,revision=revision+1,updated_at=now(),updated_by=p_actor
    WHERE tenant_id=p_tenant AND id=p_id;
  INSERT INTO public.operational_event_draft_changes(tenant_id,draft_id,revision,actor_membership_id,auth_source,before_image,after_image)
    VALUES(p_tenant,p_id,p_revision+1,p_actor,p_auth_source,previous.state,p_state);
  saved:=jsonb_build_object('revision',p_revision+1);
$body$);
  definition:=replace(definition,'''Event booked from complete editor'',to_jsonb(event)',
    '''Updated saved event configuration'',to_jsonb(event)');
  EXECUTE definition;
END;
$$;
REVOKE ALL ON FUNCTION public.update_operational_event_configuration(uuid,uuid,text,uuid,jsonb,bigint) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.update_operational_event_configuration(uuid,uuid,text,uuid,jsonb,bigint) TO service_role;

-- Exercise the exact writer in a subtransaction and always roll it back. This
-- check leaves no draft, audit, staffing or reservation writes behind.
CREATE OR REPLACE FUNCTION public.check_operational_event_configuration(p_tenant uuid,p_actor uuid,p_auth_source text,
  p_id uuid,p_state jsonb,p_revision bigint,p_editing boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
  BEGIN
    IF p_editing THEN
      PERFORM public.update_operational_event_configuration(p_tenant,p_actor,p_auth_source,p_id,p_state,p_revision);
    ELSE
      PERFORM public.book_operational_event_draft(p_tenant,p_actor,p_auth_source,p_id,p_state,p_revision);
    END IF;
    RAISE EXCEPTION USING ERRCODE='P0099',MESSAGE='Rollback availability check';
  EXCEPTION WHEN SQLSTATE 'P0099' THEN RETURN jsonb_build_object('available',true);
  END;
END;
$$;
REVOKE ALL ON FUNCTION public.check_operational_event_configuration(uuid,uuid,text,uuid,jsonb,bigint,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.check_operational_event_configuration(uuid,uuid,text,uuid,jsonb,bigint,boolean) TO service_role;
COMMIT;