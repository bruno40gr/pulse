BEGIN;

-- Empty room selections explicitly mean assignment later. Selected rooms retain
-- the existing transaction-wide conflict validation and rollback behavior.
DO $$
DECLARE definition text:=pg_get_functiondef('public.book_operational_event_draft(uuid,uuid,text,uuid,jsonb,bigint)'::regprocedure);
BEGIN
  IF strpos(definition,'FOR room_name IN SELECT jsonb_array_elements_text(room_names) LOOP')=0 THEN
    RAISE EXCEPTION 'Unexpected event booking predecessor';
  END IF;
  definition:=replace(definition,'FOR room_name IN SELECT jsonb_array_elements_text(room_names) LOOP',
    'FOR room_name IN SELECT value FROM jsonb_array_elements_text(room_names) WHERE value<>'''' LOOP');
  definition:=replace(definition,'SET room_id=(SELECT min(room_id) FROM public.operational_event_session_rooms WHERE tenant_id=p_tenant AND event_id=p_id)',
    'SET room_id=coalesce((SELECT min(room_id) FROM public.operational_event_session_rooms WHERE tenant_id=p_tenant AND event_id=p_id),'''')');
  EXECUTE definition;
END;
$$;

-- Extend the existing roster transaction, keeping its access, locking and
-- capacity authority. Removal affects the registration only, never the person.
DO $$
DECLARE definition text:=pg_get_functiondef('public.operational_event_roster(uuid,uuid,text,uuid,uuid,text)'::regprocedure);
  marker text:='  SELECT coalesce(jsonb_agg(';
  removed text:=$body$
    IF p_status='removed' THEN
      DELETE FROM public.operational_event_students
      WHERE tenant_id=p_tenant AND event_id=p_event AND student_id=p_student;
      RETURN public.operational_event_roster(p_tenant,p_actor,p_auth_source,p_event);
    END IF;
$body$;
  opportunity text:=$body$
  IF p_student IS NOT NULL AND p_status IN ('prospect','interested') THEN
    -- One open opportunity per person/event, independent of lesson enrollment
    -- and unrelated open inquiries. The event row lock serializes retries.
    IF NOT EXISTS (SELECT 1 FROM public.lead_intakes l JOIN public.students s
      ON s.tenant_id=l.tenant_id AND s.person_id=l.person_id
      WHERE s.tenant_id=p_tenant AND s.id=p_student
        AND l.payload->>'event_id'=p_event::text
        AND l.status NOT IN ('won','lost','ghosted_us','ghosted','spam')) THEN
      INSERT INTO public.lead_intakes(tenant_id,person_id,contact_id,intake_type,source_system,source_form,service_label,payload)
      SELECT p_tenant,p.id,NULL,'service_inquiry','pulse-manual','contact-event-opportunity',v_event.name,
        jsonb_build_object('student_name',trim(concat_ws(' ',p.first_name,p.last_name)),
          'service_type','event','event_id',p_event,'event_name',v_event.name,'opportunity_origin','staff_initiated')
      FROM public.students s JOIN public.people p ON p.tenant_id=s.tenant_id AND p.id=s.person_id
      WHERE s.tenant_id=p_tenant AND s.id=p_student;
      IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='P0002',MESSAGE='Student identity unavailable'; END IF;
    END IF;
  END IF;
$body$;
BEGIN
  IF strpos(definition,marker)=0 OR strpos(definition,'    SELECT status INTO v_previous')=0 THEN
    RAISE EXCEPTION 'Unexpected event roster predecessor';
  END IF;
  definition:=replace(definition,'''waitlisted'', ''confirmed'') THEN','''waitlisted'', ''confirmed'', ''removed'') THEN');
  definition:=replace(definition,'    SELECT status INTO v_previous',removed||'    SELECT status INTO v_previous');
  EXECUTE replace(definition,marker,opportunity||marker);
END;
$$;

COMMIT;