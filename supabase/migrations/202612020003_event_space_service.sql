-- Event space is a dated, single-capacity room booking, not a lesson.
BEGIN;
UPDATE public.academy_workspaces
SET state = jsonb_set(
      state,
      '{setup,services}',
      (state->'setup'->'services') || jsonb_build_array(
        jsonb_build_object(
          'id', 'svc-event-space',
          'values', jsonb_build_object(
            'name', 'Event space',
            'image', '',
            'formats', '[]',
            'planIds', '[]',
            'levelIds', '[]',
            'durations', '60, 120, 180, 240',
            'scheduling', '["Single appointments"]',
            'bookingKind', 'event'
          )
        )
      ),
      false
    ),
    revision = revision + 1,
    updated_at = now(),
    updated_by = '9c9208c4-cefa-4f85-8d0a-0f04e2cfbd26'
WHERE tenant_id = '00000000-0000-0000-0000-000000000001'
  AND NOT EXISTS (
    SELECT 1
    FROM jsonb_array_elements(state->'setup'->'services') service
    WHERE service->>'id' = 'svc-event-space'
  );
COMMIT;
