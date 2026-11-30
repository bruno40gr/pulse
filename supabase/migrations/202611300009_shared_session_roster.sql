BEGIN;

-- Shared sessions keep one series and a roster of students. The series anchor
-- remains the first member so existing readers and audits stay compatible.
CREATE TABLE IF NOT EXISTS public.operational_calendar_series_students (
  series_id uuid NOT NULL REFERENCES public.operational_calendar_series(id) ON DELETE CASCADE,
  tenant_id uuid NOT NULL,
  enrollment_id uuid NOT NULL REFERENCES public.enrollments(id) ON DELETE RESTRICT,
  student_id uuid NOT NULL REFERENCES public.students(id) ON DELETE RESTRICT,
  source_subscription_id text NOT NULL,
  source_client_id text NOT NULL,
  joined_on date NOT NULL DEFAULT current_date,
  left_on date,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  PRIMARY KEY (series_id, enrollment_id),
  CHECK (length(TRIM(BOTH FROM source_subscription_id)) BETWEEN 1 AND 200),
  CHECK (length(TRIM(BOTH FROM source_client_id)) BETWEEN 1 AND 200),
  CHECK (left_on IS NULL OR left_on >= joined_on)
);

-- An enrolment may hold only one active seat. History keeps past memberships.
CREATE UNIQUE INDEX IF NOT EXISTS operational_calendar_series_students_active_enrollment
  ON public.operational_calendar_series_students (tenant_id, enrollment_id)
  WHERE left_on IS NULL;
CREATE INDEX IF NOT EXISTS operational_calendar_series_students_active_student
  ON public.operational_calendar_series_students (tenant_id, student_id)
  WHERE left_on IS NULL;

ALTER TABLE public.operational_calendar_series_students ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.operational_calendar_series_students FROM PUBLIC;

DO $roles$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON TABLE public.operational_calendar_series_students FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON TABLE public.operational_calendar_series_students FROM authenticated;
  END IF;
END;
$roles$;

-- Capacity is the room's saved seat count when the session is provisioned.
ALTER TABLE public.operational_calendar_series ADD COLUMN IF NOT EXISTS capacity integer;
DO $capacity$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.operational_calendar_series'::regclass
      AND conname = 'operational_calendar_series_capacity_check'
  ) THEN
    ALTER TABLE public.operational_calendar_series
      ADD CONSTRAINT operational_calendar_series_capacity_check
      CHECK (capacity IS NULL OR capacity BETWEEN 1 AND 500);
  END IF;
END;
$capacity$;

-- Read every student on the session. Private series without roster rows fall
-- back to the series anchor, so existing lessons are unchanged.
CREATE OR REPLACE FUNCTION public.read_school_calendar_occurrences(p_tenant uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'pg_catalog', 'public' AS $function$
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'id', o.id,
    'series_id', s.id,
    'enrollment_id', s.enrollment_id,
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

COMMIT;
