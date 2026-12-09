BEGIN;

ALTER TABLE public.operational_event_students
  ADD COLUMN status text NOT NULL DEFAULT 'confirmed'
    CHECK (status IN ('prospect', 'interested', 'waitlisted', 'confirmed')),
  ADD COLUMN waitlisted_at timestamptz,
  ADD CONSTRAINT operational_event_students_waitlisted_at_check
    CHECK ((status = 'waitlisted') = (waitlisted_at IS NOT NULL));

-- Keep a single writer. In particular, the old RPC must not count prospects
-- or waitlisted students as occupied seats after this migration.
DROP FUNCTION public.operational_event_roster(uuid, uuid, text, uuid, uuid);

CREATE FUNCTION public.operational_event_roster(
  p_tenant uuid, p_actor uuid, p_auth_source text, p_event uuid,
  p_student uuid DEFAULT NULL, p_status text DEFAULT 'confirmed'
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  v_event public.operational_events;
  v_previous text;
  v_confirmed bigint;
  v_roster jsonb;
BEGIN
  PERFORM public.operational_enrollment_member(p_tenant, p_actor, p_auth_source);

  IF p_student IS NULL THEN
    SELECT * INTO v_event FROM public.operational_events WHERE tenant_id = p_tenant AND id = p_event;
  ELSE
    IF current_setting('transaction_isolation') <> 'read committed' THEN
      RAISE EXCEPTION 'Event enrollment requires read committed isolation';
    END IF;
    SELECT * INTO v_event FROM public.operational_events WHERE tenant_id = p_tenant AND id = p_event FOR UPDATE;
  END IF;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Event unavailable';
  END IF;

  IF p_student IS NOT NULL THEN
    IF p_status IS NULL OR p_status NOT IN ('prospect', 'interested', 'waitlisted', 'confirmed') THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Choose a participant status';
    END IF;
    IF v_event.status <> 'scheduled' THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'This event is cancelled';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.students WHERE tenant_id = p_tenant AND id = p_student) THEN
      RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Student unavailable';
    END IF;

    SELECT status INTO v_previous FROM public.operational_event_students
    WHERE tenant_id = p_tenant AND event_id = p_event AND student_id = p_student;
    IF v_previous IS DISTINCT FROM p_status THEN
      IF p_status IN ('confirmed', 'waitlisted') THEN
        SELECT count(*) INTO v_confirmed FROM public.operational_event_students
        WHERE tenant_id = p_tenant AND event_id = p_event AND status = 'confirmed' AND student_id <> p_student;
        IF p_status = 'confirmed' AND v_confirmed >= v_event.capacity THEN
          RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'This event is full';
        END IF;
        IF p_status = 'waitlisted' AND v_confirmed < v_event.capacity THEN
          RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'A spot is available';
        END IF;
      END IF;

      INSERT INTO public.operational_event_students
        (tenant_id, event_id, student_id, added_by_membership_id, status, waitlisted_at)
      VALUES (p_tenant, p_event, p_student, p_actor, p_status,
        CASE WHEN p_status = 'waitlisted' THEN clock_timestamp() END)
      ON CONFLICT (tenant_id, event_id, student_id)
      DO UPDATE SET status = EXCLUDED.status, waitlisted_at = EXCLUDED.waitlisted_at;
    END IF;
  END IF;

  SELECT coalesce(jsonb_agg(
    jsonb_build_object('student_id', s.id, 'first_name', p.first_name, 'last_name', p.last_name,
      'status', r.status, 'waitlisted_at', r.waitlisted_at)
    ORDER BY r.waitlisted_at NULLS LAST, p.last_name, p.first_name, s.id), '[]'::jsonb)
  INTO v_roster
  FROM public.operational_event_students r
  JOIN public.students s ON s.id = r.student_id AND s.tenant_id = r.tenant_id
  LEFT JOIN public.people p ON p.id = s.person_id AND p.tenant_id = s.tenant_id
  WHERE r.tenant_id = p_tenant AND r.event_id = p_event;

  RETURN jsonb_build_object('event', to_jsonb(v_event) - 'tenant_id', 'students', v_roster);
END;
$$;

REVOKE ALL ON FUNCTION public.operational_event_roster(uuid, uuid, text, uuid, uuid, text)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.operational_event_roster(uuid, uuid, text, uuid, uuid, text) TO service_role;

CREATE OR REPLACE FUNCTION public.search_operational_event_students(
  p_tenant uuid, p_actor uuid, p_auth_source text, p_event uuid, p_query text
) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  v_query text := lower(btrim(p_query));
BEGIN
  PERFORM public.operational_enrollment_member(p_tenant, p_actor, p_auth_source);
  IF NOT EXISTS (SELECT 1 FROM public.operational_events WHERE tenant_id = p_tenant AND id = p_event) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Event unavailable';
  END IF;
  IF v_query IS NULL OR length(v_query) NOT BETWEEN 2 AND 100 THEN
    RETURN '[]'::jsonb;
  END IF;

  RETURN coalesce((
    SELECT jsonb_agg(to_jsonb(candidate) ORDER BY candidate.last_name, candidate.first_name, candidate.student_id)
    FROM (
      SELECT s.id AS student_id, p.first_name, p.last_name, r.status,
        coalesce(r.status = 'confirmed', false) AS enrolled
      FROM public.students s
      JOIN public.people p ON p.tenant_id = s.tenant_id AND p.id = s.person_id
      LEFT JOIN public.operational_event_students r
        ON r.tenant_id = s.tenant_id AND r.event_id = p_event AND r.student_id = s.id
      WHERE s.tenant_id = p_tenant
        AND strpos(lower(concat_ws(' ', p.first_name, p.last_name)), v_query) > 0
      ORDER BY p.last_name, p.first_name, s.id
      LIMIT 25
    ) candidate
  ), '[]'::jsonb);
END;
$$;

COMMIT;