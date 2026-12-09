BEGIN;

-- Event types feed new event choices. Saved events retain their type ID/name, so
-- this catalogue cannot change existing bookings, assignments or room bindings.
-- Use the existing owner-only catalogue path and keep its revision and triggers.
CREATE OR REPLACE FUNCTION public.academy_workspace_operational_settings(p_setup jsonb)
RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,public AS $$
  SELECT (p_setup - 'eventTypes') || jsonb_build_object(
    'school', (SELECT coalesce(jsonb_agg(jsonb_set(r,'{values}',
      (r->'values')-ARRAY['catalogueSettings','level1','level2','level3','level4','level5']) ORDER BY ord),'[]'::jsonb)
      FROM jsonb_array_elements(p_setup->'school') WITH ORDINALITY AS rows(r,ord)),
    'services', (SELECT coalesce(jsonb_agg(r-'curriculum' ORDER BY ord),'[]'::jsonb)
      FROM jsonb_array_elements(p_setup->'services') WITH ORDINALITY AS rows(r,ord))
  );
$$;
REVOKE ALL ON FUNCTION public.academy_workspace_operational_settings(jsonb)
  FROM PUBLIC,anon,authenticated,service_role;
COMMIT;