-- Studio engineering is a staff expertise, like an instrument specialty.
-- Drew Johnson's record omitted the key entirely, which made the calendar treat
-- him as unable to engineer. Create the missing key and save Level 2.
BEGIN;
UPDATE public.academy_workspaces
SET state = jsonb_set(
      state,
      '{setup,teachers}',
      (
        SELECT jsonb_agg(
          CASE
            WHEN teacher->>'id' = '2cee918e-72f0-4956-a3d4-1fae3f63a910'
              THEN jsonb_set(teacher, '{values,engineeringLevel}', to_jsonb('2'::text), true)
            ELSE teacher
          END
          ORDER BY ordinality
        )
        FROM jsonb_array_elements(state->'setup'->'teachers') WITH ORDINALITY AS items(teacher, ordinality)
      ),
      false
    ),
    revision = revision + 1,
    updated_at = now(),
    updated_by = '9c9208c4-cefa-4f85-8d0a-0f04e2cfbd26'
WHERE tenant_id = '00000000-0000-0000-0000-000000000001'
  AND EXISTS (
    SELECT 1
    FROM jsonb_array_elements(state->'setup'->'teachers') teacher
    WHERE teacher->>'id' = '2cee918e-72f0-4956-a3d4-1fae3f63a910'
      AND teacher->'values'->>'engineeringLevel' IS DISTINCT FROM '2'
  );
COMMIT;
