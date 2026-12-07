BEGIN;

-- UNAPPLIED storage foundation only. Existing bounded series are NOT converted.
-- No browser/service grants, gateway or automatic generation is introduced here.
-- An eventual trusted writer must atomically save intent with initial lessons.
CREATE TABLE IF NOT EXISTS public.operational_calendar_recurrences (
  tenant_id uuid NOT NULL,
  series_id uuid PRIMARY KEY,
  revision bigint NOT NULL DEFAULT 0 CHECK (revision >= 0),
  -- NULL is ongoing. Never default this to the materialized lesson boundary.
  ends_on date,
  materialized_through date NOT NULL,
  generation_status text NOT NULL DEFAULT 'ready' CHECK (generation_status IN ('ready','blocked')),
  -- Stable allowlisted codes only, never raw SQL/source errors containing PII.
  blocked_reason text CHECK (blocked_reason IN ('lifecycle','identity','qualification','availability','conflict','capacity','commitment_coverage','approval_scope','timezone','recovery')),
  created_by_membership_id uuid NOT NULL REFERENCES public.tenant_memberships(id),
  updated_by_membership_id uuid NOT NULL REFERENCES public.tenant_memberships(id),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (tenant_id,series_id),
  FOREIGN KEY (tenant_id,series_id) REFERENCES public.operational_calendar_series(tenant_id,id),
  CHECK ((generation_status='ready' AND blocked_reason IS NULL) OR
    (generation_status='blocked' AND blocked_reason IS NOT NULL))
);

CREATE TABLE IF NOT EXISTS public.operational_calendar_recurrence_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  series_id uuid NOT NULL,
  revision bigint NOT NULL,
  actor_membership_id uuid NOT NULL REFERENCES public.tenant_memberships(id),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  before_image jsonb,
  after_image jsonb NOT NULL,
  UNIQUE (series_id,revision),
  FOREIGN KEY (tenant_id,series_id) REFERENCES public.operational_calendar_recurrences(tenant_id,series_id)
);

ALTER TABLE public.operational_calendar_recurrences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.operational_calendar_recurrence_history ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.operational_calendar_recurrences,public.operational_calendar_recurrence_history
  FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.validate_calendar_recurrence_state()
RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
DECLARE s public.operational_calendar_series;
BEGIN
  SELECT * INTO s FROM public.operational_calendar_series
    WHERE tenant_id=NEW.tenant_id AND id=NEW.series_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Recurrence series unavailable'; END IF;
  IF NEW.materialized_through IS DISTINCT FROM s.through_date OR
    (NEW.ends_on IS NOT NULL AND NEW.ends_on<s.starts_on)
    THEN RAISE EXCEPTION 'Recurrence coverage or end boundary requires review'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.tenant_memberships WHERE id=NEW.updated_by_membership_id AND tenant_id=NEW.tenant_id)
    OR NOT EXISTS(SELECT 1 FROM public.tenant_memberships WHERE id=NEW.created_by_membership_id AND tenant_id=NEW.tenant_id)
    THEN RAISE EXCEPTION 'Recurrence actor tenant mismatch'; END IF;
  IF TG_OP='INSERT' THEN
    IF NEW.revision<>0 OR NEW.created_by_membership_id IS DISTINCT FROM NEW.updated_by_membership_id
      THEN RAISE EXCEPTION 'Initial recurrence revision or actor requires review'; END IF;
    NEW.created_at:=clock_timestamp();
  ELSE
    IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id OR NEW.series_id IS DISTINCT FROM OLD.series_id OR
      NEW.created_by_membership_id IS DISTINCT FROM OLD.created_by_membership_id OR NEW.created_at IS DISTINCT FROM OLD.created_at
      THEN RAISE EXCEPTION 'Recurrence origin is immutable'; END IF;
    IF NEW.revision<>OLD.revision+1 THEN RAISE EXCEPTION 'Stale recurrence revision'; END IF;
    IF NEW.materialized_through<OLD.materialized_through THEN RAISE EXCEPTION 'Recurrence coverage cannot move backwards'; END IF;
  END IF;
  NEW.updated_at:=clock_timestamp();
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.audit_calendar_recurrence_state()
RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN
  INSERT INTO public.operational_calendar_recurrence_history(
    tenant_id,series_id,revision,actor_membership_id,before_image,after_image)
  VALUES(NEW.tenant_id,NEW.series_id,NEW.revision,NEW.updated_by_membership_id,
    CASE WHEN TG_OP='UPDATE' THEN to_jsonb(OLD) ELSE NULL END,to_jsonb(NEW));
  RETURN NEW;
END;
$$;

CREATE OR REPLACE TRIGGER operational_calendar_recurrence_validate BEFORE INSERT OR UPDATE
  ON public.operational_calendar_recurrences FOR EACH ROW EXECUTE FUNCTION public.validate_calendar_recurrence_state();
CREATE OR REPLACE TRIGGER operational_calendar_recurrence_audit AFTER INSERT OR UPDATE
  ON public.operational_calendar_recurrences FOR EACH ROW EXECUTE FUNCTION public.audit_calendar_recurrence_state();

-- Updating a series' coverage must update its recurrence metadata atomically.
-- Write series coverage first, then matching recurrence state before commit.
CREATE OR REPLACE FUNCTION public.check_calendar_recurrence_coverage()
RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN
  IF EXISTS(SELECT 1 FROM public.operational_calendar_series s
    JOIN public.operational_calendar_recurrences r ON r.tenant_id=s.tenant_id AND r.series_id=s.id
    WHERE s.id=NEW.id AND (r.materialized_through IS DISTINCT FROM s.through_date OR
      (r.ends_on IS NOT NULL AND r.ends_on<s.starts_on)))
    THEN RAISE EXCEPTION 'Series and recurrence coverage must save together'; END IF;
  RETURN NULL;
END;
$$;
CREATE CONSTRAINT TRIGGER operational_calendar_recurrence_coverage
  AFTER UPDATE ON public.operational_calendar_series DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION public.check_calendar_recurrence_coverage();

REVOKE ALL ON FUNCTION public.validate_calendar_recurrence_state(),
  public.audit_calendar_recurrence_state(),public.check_calendar_recurrence_coverage()
  FROM PUBLIC,anon,authenticated,service_role;
COMMIT;