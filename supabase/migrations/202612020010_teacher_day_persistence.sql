BEGIN;

-- Attendance and lesson notes belong to one operational occurrence and one
-- student person. They are separate from enrolment-level imported attendance.
CREATE TABLE IF NOT EXISTS public.operational_lesson_attendance (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  occurrence_id uuid NOT NULL REFERENCES public.operational_calendar_occurrences(id) ON DELETE CASCADE,
  student_person_id uuid NOT NULL REFERENCES public.people(id) ON DELETE CASCADE,
  status text NOT NULL,
  marked_by_membership_id uuid REFERENCES public.tenant_memberships(id) ON DELETE SET NULL,
  marked_by_person_id uuid REFERENCES public.people(id) ON DELETE SET NULL,
  marked_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT operational_lesson_attendance_status_check
    CHECK (status IN ('Present', 'No-show', 'Excused absence'))
);

CREATE UNIQUE INDEX IF NOT EXISTS operational_lesson_attendance_unique
  ON public.operational_lesson_attendance (tenant_id, occurrence_id, student_person_id);
CREATE INDEX IF NOT EXISTS operational_lesson_attendance_occurrence
  ON public.operational_lesson_attendance (tenant_id, occurrence_id);

CREATE TABLE IF NOT EXISTS public.operational_lesson_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  occurrence_id uuid NOT NULL REFERENCES public.operational_calendar_occurrences(id) ON DELETE CASCADE,
  student_person_id uuid NOT NULL REFERENCES public.people(id) ON DELETE CASCADE,
  body text NOT NULL,
  author_membership_id uuid REFERENCES public.tenant_memberships(id) ON DELETE SET NULL,
  author_person_id uuid REFERENCES public.people(id) ON DELETE SET NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT operational_lesson_notes_body_check
    CHECK (length(btrim(body)) BETWEEN 1 AND 12000)
);

CREATE UNIQUE INDEX IF NOT EXISTS operational_lesson_notes_unique
  ON public.operational_lesson_notes (tenant_id, occurrence_id, student_person_id);
CREATE INDEX IF NOT EXISTS operational_lesson_notes_occurrence
  ON public.operational_lesson_notes (tenant_id, occurrence_id);

ALTER TABLE public.operational_lesson_attendance ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.operational_lesson_notes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.operational_lesson_attendance FROM PUBLIC;
REVOKE ALL ON TABLE public.operational_lesson_notes FROM PUBLIC;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.operational_lesson_attendance TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.operational_lesson_notes TO service_role;
-- The teacher-day POST validates the occurrence before writing.
GRANT SELECT ON TABLE public.operational_calendar_occurrences TO service_role;

COMMIT;
