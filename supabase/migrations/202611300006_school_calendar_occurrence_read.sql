BEGIN;

-- Read-only projection of the school's operational calendar for the dashboard
-- calendar. Service-role only; the API route authorizes the signed-in member
-- before calling it. No policy, no writes.
CREATE OR REPLACE FUNCTION public.read_school_calendar_occurrences(p_tenant uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'id', o.id,
    'series_id', s.id,
    'enrollment_id', s.enrollment_id,
    'student_id', s.student_id,
    'student_person_id', st.person_id,
    'student_name', btrim(concat_ws(' ', sp.first_name, sp.last_name)),
    'teacher_person_id', o.teacher_person_id,
    'teacher_name', btrim(concat_ws(' ', tp.first_name, tp.last_name)),
    'date', o.original_date,
    'wall_start', o.wall_start,
    'duration_minutes', o.duration_minutes,
    'location', o.location,
    'room', o.room,
    'room_id', b.room_id,
    'location_id', b.location_id,
    'instrument', e.instrument,
    'level', e.custom_fields->>'level',
    'service_type', e.service_type,
    'status', o.status
  ) ORDER BY o.wall_start, o.id), '[]'::jsonb)
  FROM public.operational_calendar_series s
  JOIN public.operational_calendar_occurrences o ON o.series_id = s.id AND o.tenant_id = s.tenant_id
  LEFT JOIN public.enrollments e ON e.id = s.enrollment_id
  LEFT JOIN public.students st ON st.id = s.student_id
  LEFT JOIN public.people sp ON sp.id = st.person_id
  LEFT JOIN public.people tp ON tp.id = o.teacher_person_id
  LEFT JOIN public.operational_resource_bindings b ON b.tenant_id = s.tenant_id AND b.calendar_room = o.room AND b.calendar_location = o.location
  WHERE s.tenant_id = p_tenant;
$$;
REVOKE ALL ON FUNCTION public.read_school_calendar_occurrences(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.read_school_calendar_occurrences(uuid) TO service_role;
COMMIT;
