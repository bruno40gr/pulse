BEGIN;
UPDATE public.academy_workspaces
SET state = jsonb_set(state, '{setup,services}', (state->'setup'->'services') || jsonb_build_array(jsonb_build_object('id','svc-studio-booking','values',jsonb_build_object('name','Studio booking','image','','formats','[]','planIds','[]','levelIds','[]','durations','30, 60, 90, 120','scheduling','["Single appointments"]','bookingKind','room'))), false),
    revision=revision+1, updated_at=now(), updated_by='9c9208c4-cefa-4f85-8d0a-0f04e2cfbd26'
WHERE tenant_id='00000000-0000-0000-0000-000000000001'
  AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(state->'setup'->'services') s WHERE s->>'id'='svc-studio-booking');
COMMIT;
