BEGIN;

-- The grid has to tell an à la carte booking from a recurring enrolment, and the plan
-- name is where the school records that. Same function, two added fields.
CREATE OR REPLACE FUNCTION public.read_school_calendar_occurrences(p_tenant uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'pg_catalog', 'public' AS $function$
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'id', o.id,
    'series_id', s.id,
    'revision', s.revision,
    'enrollment_id', s.enrollment_id,
    'plan_name', e.custom_fields->>'plan_name',
    'subscription_id', e.custom_fields->>'subscription_id',
    'student_id', s.student_id,
    'student_person_id', st.person_id,
    'student_name', btrim(concat_ws(' ', sp.first_name, sp.last_name)),
    'student_person_ids', CASE WHEN roster.person_ids IS NOT NULL THEN roster.person_ids ELSE ARRAY[st.person_id] END,
    'student_names', CASE WHEN roster.names IS NOT NULL THEN roster.names ELSE ARRAY[btrim(concat_ws(' ', sp.first_name, sp.last_name))] END,
    'roster_count', CASE WHEN coalesce(roster.member_count, 0) > 0 THEN roster.member_count ELSE 1 END,
    'capacity', s.capacity,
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
  LEFT JOIN LATERAL (
    SELECT array_agg(rs.person_id ORDER BY rp.first_name, rp.last_name) AS person_ids,
           array_agg(btrim(concat_ws(' ', rp.first_name, rp.last_name)) ORDER BY rp.first_name, rp.last_name) AS names,
           count(*) AS member_count
    FROM public.operational_calendar_series_students m
    JOIN public.students rs ON rs.id = m.student_id
    JOIN public.people rp ON rp.id = rs.person_id
    WHERE m.series_id = s.id AND m.left_on IS NULL
  ) roster ON true
  WHERE s.tenant_id = p_tenant;
$function$;

DO $grants$
BEGIN
  EXECUTE 'REVOKE ALL ON FUNCTION public.read_school_calendar_occurrences(uuid) FROM PUBLIC';
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN EXECUTE 'REVOKE ALL ON FUNCTION public.read_school_calendar_occurrences(uuid) FROM anon'; END IF;
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN EXECUTE 'REVOKE ALL ON FUNCTION public.read_school_calendar_occurrences(uuid) FROM authenticated'; END IF;
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.read_school_calendar_occurrences(uuid) TO service_role'; END IF;
END $grants$;

COMMENT ON FUNCTION public.read_school_calendar_occurrences(uuid)
  IS 'The school calendar for the grid. revision is the series revision a correction must quote; plan_name and subscription_id identify the enrollment kind.';

COMMIT;
