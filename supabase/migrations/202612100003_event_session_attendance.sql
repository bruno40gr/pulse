BEGIN;

-- Historical event-wide flags remain untouched; they cannot identify a date.
CREATE TABLE public.operational_event_attendance (
  tenant_id uuid NOT NULL,
  event_id uuid NOT NULL,
  student_id uuid NOT NULL,
  session_id text NOT NULL,
  date date NOT NULL,
  status text NOT NULL CHECK (status IN ('Present','No-show')),
  updated_by uuid NOT NULL REFERENCES public.tenant_memberships(id),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id,event_id,student_id,session_id,date),
  FOREIGN KEY (tenant_id,event_id,student_id)
    REFERENCES public.operational_event_students(tenant_id,event_id,student_id) ON DELETE CASCADE
);
ALTER TABLE public.operational_event_attendance ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.operational_event_attendance FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.manage_operational_event_roster(
  p_tenant uuid,p_actor uuid,p_auth_source text,p_event uuid,p_changes jsonb DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE result jsonb; student uuid; session text; day date; outcome text;
BEGIN
  -- Reuse the existing membership, scheduling/contact permission and event lock.
  result:=public.manage_operational_event_participation(p_tenant,p_actor,p_auth_source,p_event,
    CASE WHEN p_changes->>'action'='attendance' THEN NULL ELSE p_changes END);
  IF p_changes->>'action'='attendance' THEN
    IF result#>>'{event,status}'<>'scheduled' THEN
      RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='This event is cancelled';
    END IF;
    IF jsonb_typeof(p_changes->'student_id') IS DISTINCT FROM 'string'
      OR jsonb_typeof(p_changes->'session_id') IS DISTINCT FROM 'string'
      OR jsonb_typeof(p_changes->'date') IS DISTINCT FROM 'string'
      OR coalesce(p_changes->>'status','') NOT IN ('Present','No-show') THEN
      RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Choose a valid attendance outcome';
    END IF;
    student:=(p_changes->>'student_id')::uuid; session:=p_changes->>'session_id';
    day:=(p_changes->>'date')::date; outcome:=p_changes->>'status';
    IF NOT EXISTS (SELECT 1 FROM public.operational_event_occurrences o
      WHERE o.tenant_id=p_tenant AND o.event_id=p_event AND o.date=day AND o.status='scheduled')
      OR NOT EXISTS (SELECT 1 FROM public.operational_event_sessions s
        WHERE s.tenant_id=p_tenant AND s.event_id=p_event AND s.id=session)
      OR NOT EXISTS (SELECT 1 FROM public.operational_event_students r
        WHERE r.tenant_id=p_tenant AND r.event_id=p_event AND r.student_id=student
          AND r.status='confirmed' AND (r.session_id IS NULL OR r.session_id=session)) THEN
      RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Choose a booked date, session and confirmed participant';
    END IF;
    INSERT INTO public.operational_event_attendance(tenant_id,event_id,student_id,session_id,date,status,updated_by)
    VALUES(p_tenant,p_event,student,session,day,outcome,p_actor)
    ON CONFLICT(tenant_id,event_id,student_id,session_id,date) DO UPDATE
      SET status=EXCLUDED.status,updated_by=EXCLUDED.updated_by,updated_at=now();
  END IF;
  -- Recorded contact data and complete enrollment relationships use Contacts' badge rules in the client.
  result:=jsonb_set(result,'{students}',coalesce((SELECT jsonb_agg(row.value || jsonb_build_object(
    'email',p.email,'phone',p.phone,'date_of_birth',p.date_of_birth,
    'enrollments',coalesce((SELECT jsonb_agg(jsonb_build_object('status',e.status,'plan_name',e.plan_name,
      'session_name',e.session_name,'service_type',e.service_type,'instrument',e.instrument,
      'lesson_day',e.lesson_day,'lesson_time',e.lesson_time,'custom_fields',e.custom_fields))
      FROM public.students s JOIN public.enrollments e ON e.tenant_id=s.tenant_id AND e.student_id=s.id
      WHERE s.tenant_id=p_tenant AND s.person_id=p.id),'[]'::jsonb)) ORDER BY row.ordinality)
    FROM jsonb_array_elements(result->'students') WITH ORDINALITY row(value,ordinality)
    LEFT JOIN public.people p ON p.tenant_id=p_tenant AND p.id=(row.value->>'person_id')::uuid),'[]'::jsonb));
  RETURN result || jsonb_build_object(
    'dates',coalesce((SELECT jsonb_agg(o.date ORDER BY o.date) FROM public.operational_event_occurrences o
      WHERE o.tenant_id=p_tenant AND o.event_id=p_event AND o.status='scheduled'),'[]'::jsonb),
    'attendance',coalesce((SELECT jsonb_agg(jsonb_build_object('student_id',a.student_id,'session_id',a.session_id,
      'date',a.date,'status',a.status) ORDER BY a.date,a.session_id,a.student_id)
      FROM public.operational_event_attendance a WHERE a.tenant_id=p_tenant AND a.event_id=p_event),'[]'::jsonb));
END;
$$;
REVOKE ALL ON FUNCTION public.manage_operational_event_roster(uuid,uuid,text,uuid,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.manage_operational_event_roster(uuid,uuid,text,uuid,jsonb) TO service_role;
COMMIT;