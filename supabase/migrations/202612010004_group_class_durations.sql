BEGIN;

-- The saved service catalog must expose the intended 45-minute group classes.
-- Keep every other service field unchanged and advance the workspace revision.
UPDATE public.academy_workspaces
SET state = jsonb_set(
      state,
      '{setup,services}',
      (
        SELECT jsonb_agg(
          CASE
            WHEN service->>'id' IN ('svc-little-rockers', 'svc-tiny-keys')
              THEN jsonb_set(service, '{values,durations}', to_jsonb('45'::text), false)
            ELSE service
          END
          ORDER BY ordinality
        )
        FROM jsonb_array_elements(state->'setup'->'services') WITH ORDINALITY AS items(service, ordinality)
      ),
      false
    ),
    revision = revision + 1,
    updated_at = now(),
    updated_by = '9c9208c4-cefa-4f85-8d0a-0f04e2cfbd26'
WHERE tenant_id = '00000000-0000-0000-0000-000000000001';

COMMIT;
