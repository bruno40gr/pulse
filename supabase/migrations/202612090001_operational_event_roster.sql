BEGIN;

CREATE TABLE public.operational_event_students (
  tenant_id uuid NOT NULL,
  event_id uuid NOT NULL,
  student_id uuid NOT NULL REFERENCES public.students(id) ON DELETE RESTRICT,
  added_by_membership_id uuid NOT NULL REFERENCES public.tenant_memberships(id),
  added_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, event_id, student_id),
  FOREIGN KEY (tenant_id, event_id) REFERENCES public.operational_events(tenant_id, id)
);

ALTER TABLE public.operational_event_students ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.operational_event_students FROM PUBLIC, anon, authenticated, service_role;

-- Lock the event before checking capacity. Enrollment and cancellation then
-- serialize on the same record, including when different staff act together.
CREATE FUNCTION public.operational_event_roster(
  p_tenant uuid, p_actor uuid, p_auth_source text, p_event uuid,
  p_student uuid DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  v_event public.operational_events;
  v_roster jsonb;
BEGIN
  PERFORM public.operational_enrollment_member(p_tenant, p_actor, p_auth_source);

  IF p_student IS NULL THEN
    SELECT e.* INTO v_event FROM public.operational_events e
    WHERE e.tenant_id = p_tenant AND e.id = p_event;
  ELSE
    IF current_setting('transaction_isolation') <> 'read committed' THEN
      RAISE EXCEPTION 'Event enrollment requires read committed isolation';
    END IF;
    SELECT e.* INTO v_event FROM public.operational_events e
    WHERE e.tenant_id = p_tenant AND e.id = p_event FOR UPDATE;
  END IF;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Event unavailable';
  END IF;

  IF p_student IS NOT NULL THEN
    IF v_event.status <> 'scheduled' THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'This event is cancelled';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.students s WHERE s.tenant_id = p_tenant AND s.id = p_student) THEN
      RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Student unavailable';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM public.operational_event_students r
      WHERE r.tenant_id = p_tenant AND r.event_id = p_event AND r.student_id = p_student
    ) THEN
      IF (SELECT count(*) FROM public.operational_event_students r
          WHERE r.tenant_id = p_tenant AND r.event_id = p_event) >= v_event.capacity THEN
        RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'This event is full';
      END IF;
      INSERT INTO public.operational_event_students (tenant_id, event_id, student_id, added_by_membership_id)
      VALUES (p_tenant, p_event, p_student, p_actor);
    END IF;
  END IF;

  SELECT coalesce(jsonb_agg(
    jsonb_build_object('student_id', s.id, 'first_name', p.first_name, 'last_name', p.last_name)
    ORDER BY p.last_name, p.first_name, s.id), '[]'::jsonb)
  INTO v_roster
  FROM public.operational_event_students r
  JOIN public.students s ON s.id = r.student_id AND s.tenant_id = r.tenant_id
  LEFT JOIN public.people p ON p.id = s.person_id AND p.tenant_id = s.tenant_id
  WHERE r.tenant_id = p_tenant AND r.event_id = p_event;

  RETURN jsonb_build_object('event', to_jsonb(v_event) - 'tenant_id', 'students', v_roster);
END;
$$;

REVOKE ALL ON FUNCTION public.operational_event_roster(uuid, uuid, text, uuid, uuid)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.operational_event_roster(uuid, uuid, text, uuid, uuid) TO service_role;

COMMIT;