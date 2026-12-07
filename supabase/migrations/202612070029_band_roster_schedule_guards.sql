-- Keep existing Band roster/profile writers from silently orphaning reviewed
-- class reservations. No data import or production enablement.
BEGIN;
CREATE OR REPLACE FUNCTION public.guard_scheduled_band_roster()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE old_row jsonb := to_jsonb(OLD); new_row jsonb := to_jsonb(NEW); policy jsonb;
BEGIN
  IF TG_OP='INSERT' THEN
    IF new_row->>'status' IS DISTINCT FROM 'archived' THEN RETURN NEW; END IF;
    old_row := new_row;
  END IF;
  LOCK TABLE public.operational_calendar_series,public.operational_calendar_segments,public.operational_calendar_occurrences,public.operational_calendar_changes IN SHARE ROW EXCLUSIVE MODE;
  LOCK TABLE public.academy_workspaces IN SHARE MODE;
  SELECT (state#>>'{setup,calendarPolicy,0,values,policy}')::jsonb INTO policy FROM public.academy_workspaces WHERE tenant_id=(old_row->>'tenant_id')::uuid;
  IF TG_TABLE_NAME='band_memberships' AND TG_OP='UPDATE' AND new_row->>'tenant_id'=old_row->>'tenant_id'
    AND new_row->>'person_id'=old_row->>'person_id' AND new_row->>'band_name'=old_row->>'band_name'
    AND new_row->>'membership' IS NOT DISTINCT FROM old_row->>'membership' THEN RETURN NEW; END IF;
  IF TG_TABLE_NAME='band_profiles' AND TG_OP='UPDATE' AND new_row->>'tenant_id'=old_row->>'tenant_id'
    AND new_row->>'band_name'=old_row->>'band_name' AND new_row->>'status' IS DISTINCT FROM 'archived' THEN RETURN NEW; END IF;
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(policy->'weekly_commitments','[]')) r
    WHERE r->>'ensemble'=old_row->>'band_name' AND coalesce((r->>'ends_on')::date,'infinity'::date)>=current_date
    AND (TG_TABLE_NAME='band_profiles' OR EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(r->'members','[]')) m WHERE m->>'person_id'=old_row->>'person_id'
      AND coalesce((m->>'through')::date,'infinity'::date)>=current_date)))
    THEN RAISE EXCEPTION 'Review scheduled Band membership and class end dates before removing, renaming or archiving this roster'; END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;
DO $$
BEGIN
  IF to_regclass('public.band_memberships') IS NOT NULL THEN
    CREATE OR REPLACE TRIGGER protect_scheduled_band_membership BEFORE UPDATE OR DELETE ON public.band_memberships FOR EACH ROW EXECUTE FUNCTION public.guard_scheduled_band_roster();
  END IF;
  IF to_regclass('public.band_profiles') IS NOT NULL THEN
    CREATE OR REPLACE TRIGGER protect_scheduled_band_profile BEFORE INSERT OR UPDATE OR DELETE ON public.band_profiles FOR EACH ROW EXECUTE FUNCTION public.guard_scheduled_band_roster();
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.guard_scheduled_band_roster() FROM PUBLIC,anon,authenticated,service_role;
COMMIT;