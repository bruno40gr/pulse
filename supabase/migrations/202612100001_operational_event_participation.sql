BEGIN;

ALTER TABLE public.operational_event_students
  DROP CONSTRAINT operational_event_students_status_check,
  ADD CONSTRAINT operational_event_students_status_check CHECK (status IN
    ('prospect','interested','waitlisted','confirmed','awaiting_approval','awaiting_payment','cancelled')),
  ADD COLUMN session_id text,
  ADD COLUMN attended boolean NOT NULL DEFAULT false,
  ADD CONSTRAINT operational_event_students_session_fk FOREIGN KEY (tenant_id,event_id,session_id)
    REFERENCES public.operational_event_sessions(tenant_id,event_id,id) DEFERRABLE INITIALLY DEFERRED,
  ADD CONSTRAINT operational_event_students_attendance_check CHECK (NOT attended OR status='confirmed');

CREATE TABLE public.operational_event_messages (
  tenant_id uuid NOT NULL,
  event_id uuid NOT NULL,
  message text NOT NULL CHECK (length(message)<=20000),
  revision bigint NOT NULL CHECK (revision>=1),
  updated_by uuid NOT NULL REFERENCES public.tenant_memberships(id),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id,event_id),
  FOREIGN KEY (tenant_id,event_id) REFERENCES public.operational_events(tenant_id,id)
);
ALTER TABLE public.operational_event_messages ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.operational_event_messages FROM PUBLIC,anon,authenticated,service_role;

-- One serialized authority for registration, session capacity, attendance and
-- unsent participant messages. Whole-event registrations occupy every session.
CREATE FUNCTION public.manage_operational_event_participation(
  p_tenant uuid,p_actor uuid,p_auth_source text,p_event uuid,p_changes jsonb DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE
  event public.operational_events;
  previous public.operational_event_students;
  student uuid;
  registration text;
  session text;
  checked_in boolean;
  target record;
  occupied bigint;
  is_full boolean:=false;
  students jsonb;
  sessions jsonb;
  message public.operational_event_messages;
BEGIN
  PERFORM public.operational_enrollment_member(p_tenant,p_actor,p_auth_source);
  IF NOT EXISTS (SELECT 1 FROM public.tenant_memberships m JOIN public.roles r ON r.id=m.role_id AND r.tenant_id=m.tenant_id
    WHERE m.tenant_id=p_tenant AND m.id=p_actor AND (r.key='owner' OR (
      EXISTS (SELECT 1 FROM public.role_permissions rp JOIN public.permissions p ON p.id=rp.permission_id WHERE rp.role_id=r.id AND p.key='scheduling.manage')
      AND EXISTS (SELECT 1 FROM public.role_permissions rp JOIN public.permissions p ON p.id=rp.permission_id WHERE rp.role_id=r.id AND p.key='contacts.read')))) THEN
    RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='Scheduling and student access required';
  END IF;
  IF p_changes IS NOT NULL AND current_setting('transaction_isolation')<>'read committed' THEN
    RAISE EXCEPTION 'Event enrollment requires read committed isolation';
  END IF;
  SELECT * INTO event FROM public.operational_events WHERE tenant_id=p_tenant AND id=p_event FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='P0002',MESSAGE='Event unavailable'; END IF;
  IF p_changes IS NOT NULL THEN
    IF event.status<>'scheduled' THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='This event is cancelled'; END IF;
    IF jsonb_typeof(p_changes)<>'object' THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Invalid participant change'; END IF;
    IF p_changes->>'action'='message' THEN
      IF jsonb_typeof(p_changes->'message') IS DISTINCT FROM 'string' OR length(p_changes->>'message')>20000
        OR jsonb_typeof(p_changes->'revision') IS DISTINCT FROM 'number' THEN
        RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Invalid message draft';
      END IF;
      SELECT * INTO message FROM public.operational_event_messages WHERE tenant_id=p_tenant AND event_id=p_event;
      IF (p_changes->>'revision')::bigint<>coalesce(message.revision,0) THEN
        RAISE EXCEPTION USING ERRCODE='P0003',MESSAGE='The message draft has changed. Reload it before saving.';
      END IF;
      INSERT INTO public.operational_event_messages(tenant_id,event_id,message,revision,updated_by)
      VALUES(p_tenant,p_event,p_changes->>'message',1,p_actor)
      ON CONFLICT(tenant_id,event_id) DO UPDATE SET message=EXCLUDED.message,
        revision=operational_event_messages.revision+1,updated_by=p_actor,updated_at=now();
    ELSIF p_changes->>'action'='participant' THEN
      student:=(p_changes->>'student_id')::uuid;
      IF NOT EXISTS(SELECT 1 FROM public.students WHERE tenant_id=p_tenant AND id=student) THEN
        RAISE EXCEPTION USING ERRCODE='P0002',MESSAGE='Student unavailable';
      END IF;
      SELECT * INTO previous FROM public.operational_event_students WHERE tenant_id=p_tenant AND event_id=p_event AND student_id=student;
      registration:=coalesce(p_changes->>'status',previous.status,'confirmed');
      IF registration='prospect' THEN registration:='interested'; END IF;
      IF registration NOT IN ('interested','waitlisted','confirmed','awaiting_approval','awaiting_payment','cancelled','removed') THEN
        RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Choose a participant status';
      END IF;
      IF registration='removed' THEN
        DELETE FROM public.operational_event_students WHERE tenant_id=p_tenant AND event_id=p_event AND student_id=student;
      ELSE
        session:=CASE WHEN p_changes ? 'session_id' THEN p_changes->>'session_id' ELSE previous.session_id END;
        IF session IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.operational_event_sessions WHERE tenant_id=p_tenant AND event_id=p_event AND id=session) THEN
          RAISE EXCEPTION USING ERRCODE='P0002',MESSAGE='Session unavailable';
        END IF;
        IF p_changes ? 'attended' AND jsonb_typeof(p_changes->'attended') IS DISTINCT FROM 'boolean' THEN
          RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Invalid attendance';
        END IF;
        checked_in:=CASE WHEN registration='confirmed' THEN coalesce((p_changes->>'attended')::boolean,previous.attended,false) ELSE false END;
        IF registration<>'confirmed' AND p_changes->>'attended'='true' THEN
          RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='Only confirmed participants can check in';
        END IF;
        IF registration IN ('confirmed','waitlisted') THEN
          FOR target IN
            SELECT s.id,s.capacity FROM public.operational_event_sessions s
            WHERE s.tenant_id=p_tenant AND s.event_id=p_event AND (session IS NULL OR s.id=session)
            UNION ALL SELECT NULL,event.capacity WHERE NOT EXISTS(
              SELECT 1 FROM public.operational_event_sessions s WHERE s.tenant_id=p_tenant AND s.event_id=p_event)
          LOOP
            SELECT count(*) INTO occupied FROM public.operational_event_students r
            WHERE r.tenant_id=p_tenant AND r.event_id=p_event AND r.student_id<>student AND r.status='confirmed'
              AND (target.id IS NULL OR r.session_id IS NULL OR r.session_id=target.id);
            is_full:=is_full OR occupied>=target.capacity;
          END LOOP;
          IF registration='confirmed' AND is_full THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='This event is full'; END IF;
          IF registration='waitlisted' AND NOT is_full AND NOT (previous.status='waitlisted' AND previous.session_id IS NOT DISTINCT FROM session) THEN
            RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='A spot is available';
          END IF;
        END IF;
        INSERT INTO public.operational_event_students(tenant_id,event_id,student_id,added_by_membership_id,status,session_id,attended,waitlisted_at)
        VALUES(p_tenant,p_event,student,p_actor,registration,session,checked_in,
          CASE WHEN registration='waitlisted' THEN coalesce(previous.waitlisted_at,clock_timestamp()) END)
        ON CONFLICT(tenant_id,event_id,student_id) DO UPDATE SET status=EXCLUDED.status,session_id=EXCLUDED.session_id,
          attended=EXCLUDED.attended,waitlisted_at=EXCLUDED.waitlisted_at;
        IF registration='interested' AND NOT EXISTS(
          SELECT 1 FROM public.lead_intakes l JOIN public.students s ON s.tenant_id=l.tenant_id AND s.person_id=l.person_id
          WHERE s.tenant_id=p_tenant AND s.id=student AND l.payload->>'event_id'=p_event::text
            AND l.status NOT IN ('won','lost','ghosted_us','ghosted','spam')) THEN
          INSERT INTO public.lead_intakes(tenant_id,person_id,contact_id,intake_type,source_system,source_form,service_label,payload)
          SELECT p_tenant,p.id,NULL,'service_inquiry','pulse-manual','contact-event-opportunity',event.name,
            jsonb_build_object('student_name',trim(concat_ws(' ',p.first_name,p.last_name)),
              'service_type','event','event_id',p_event,'event_name',event.name,'opportunity_origin','staff_initiated')
          FROM public.students s JOIN public.people p ON p.tenant_id=s.tenant_id AND p.id=s.person_id
          WHERE s.tenant_id=p_tenant AND s.id=student;
          IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='P0002',MESSAGE='Student identity unavailable'; END IF;
        END IF;
      END IF;
    ELSE RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Invalid participant action';
    END IF;
  END IF;
  SELECT coalesce(jsonb_agg(jsonb_build_object('student_id',s.id,'person_id',p.id,'first_name',p.first_name,'last_name',p.last_name,
    'status',r.status,'waitlisted_at',r.waitlisted_at,'session_id',r.session_id,'attended',r.attended)
    ORDER BY r.waitlisted_at NULLS LAST,p.last_name,p.first_name,s.id),'[]'::jsonb) INTO students
  FROM public.operational_event_students r JOIN public.students s ON s.tenant_id=r.tenant_id AND s.id=r.student_id
  LEFT JOIN public.people p ON p.tenant_id=s.tenant_id AND p.id=s.person_id WHERE r.tenant_id=p_tenant AND r.event_id=p_event;
  SELECT coalesce(jsonb_agg(jsonb_build_object('id',s.id,'name',s.name,'capacity',s.capacity,'confirmed',
    (SELECT count(*) FROM public.operational_event_students r WHERE r.tenant_id=p_tenant AND r.event_id=p_event
      AND r.status='confirmed' AND (r.session_id IS NULL OR r.session_id=s.id))) ORDER BY s.name,s.id),'[]'::jsonb) INTO sessions
  FROM public.operational_event_sessions s WHERE s.tenant_id=p_tenant AND s.event_id=p_event;
  SELECT * INTO message FROM public.operational_event_messages WHERE tenant_id=p_tenant AND event_id=p_event;
  RETURN jsonb_build_object('event',to_jsonb(event)-'tenant_id','students',students,'sessions',sessions,
    'message',coalesce(message.message,(SELECT d.state->>'message' FROM public.operational_event_drafts d WHERE d.tenant_id=p_tenant AND d.id=p_event),''),'message_revision',coalesce(message.revision,0));
END;
$$;
REVOKE ALL ON FUNCTION public.manage_operational_event_participation(uuid,uuid,text,uuid,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.manage_operational_event_participation(uuid,uuid,text,uuid,jsonb) TO service_role;

-- Preserve all existing callers; there is no legacy writer that bypasses seats.
CREATE OR REPLACE FUNCTION public.operational_event_roster(p_tenant uuid,p_actor uuid,p_auth_source text,p_event uuid,
  p_student uuid DEFAULT NULL,p_status text DEFAULT 'confirmed') RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
  SELECT public.manage_operational_event_participation(p_tenant,p_actor,p_auth_source,p_event,
    CASE WHEN p_student IS NOT NULL THEN jsonb_build_object('action','participant','student_id',p_student,'status',p_status) END);
$$;

-- Configuration edits retain assigned session IDs and their occupied seats.
-- The original whole-event minimum no longer bounds disjoint session rosters.
DO $$
DECLARE definition text:=pg_get_functiondef('public.update_operational_event_configuration(uuid,uuid,text,uuid,jsonb,bigint)'::regprocedure);
  marker text:=$old$  IF total_capacity < (SELECT count(*) FROM public.operational_event_students WHERE tenant_id=p_tenant AND event_id=p_id AND status='confirmed') THEN
    RAISE EXCEPTION USING ERRCODE='P0004',MESSAGE='Capacity cannot be lower than the confirmed participant count.';
  END IF;$old$;
BEGIN
  IF strpos(definition,marker)=0 THEN RAISE EXCEPTION 'Unexpected event configuration predecessor'; END IF;
  EXECUTE replace(definition,marker,$new$
  IF EXISTS (SELECT 1 FROM public.operational_event_students r WHERE r.tenant_id=p_tenant AND r.event_id=p_id AND r.session_id IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(p_state->'activities') a WHERE a->>'id'=r.session_id)) THEN
    RAISE EXCEPTION USING ERRCODE='P0004',MESSAGE='Reassign participants before removing their session.';
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(p_state->'activities') a WHERE (a->>'capacity')::integer <
    (SELECT count(*) FROM public.operational_event_students r WHERE r.tenant_id=p_tenant AND r.event_id=p_id AND r.status='confirmed'
      AND (r.session_id IS NULL OR r.session_id=a->>'id'))) THEN
    RAISE EXCEPTION USING ERRCODE='P0004',MESSAGE='Capacity cannot be lower than the confirmed participant count.';
  END IF;
$new$);
END;
$$;

COMMIT;