BEGIN;

-- Root cause of adults being treated as minors: students.is_minor defaulted to true, so
-- every student inserted without an explicit value - which is every student the importer
-- creates - became a minor by omission. 300 of 302 students were flagged minor, 179 of them
-- with a birthdate that says otherwise.
--
-- Fixing the default stops new rows inheriting it. Minors are then derived from the
-- birthdate where one exists; a student with no birthdate keeps whatever was recorded,
-- because guessing an age is worse than an explicit flag either way.
ALTER TABLE public.students ALTER COLUMN is_minor SET DEFAULT false;

UPDATE public.students s
   SET is_minor = (p.date_of_birth > (current_date - interval '18 years'))
  FROM public.people p
 WHERE p.id = s.person_id
   AND p.date_of_birth IS NOT NULL
   AND s.is_minor IS DISTINCT FROM (p.date_of_birth > (current_date - interval '18 years'));

COMMENT ON COLUMN public.students.is_minor
  IS 'Minor status. Defaults to false: it must be stated, never inherited. Derived from date_of_birth when one exists.';

COMMIT;
