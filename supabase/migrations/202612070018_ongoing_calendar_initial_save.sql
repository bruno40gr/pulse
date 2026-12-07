BEGIN;

-- UNAPPLIED, private integration only. No gateway grants or application wiring.
-- A reviewed importer/native lifecycle writer is still required. Missing source
-- evidence MUST NOT mean "no end or holds". No existing enrollment is converted.
CREATE TABLE IF NOT EXISTS public.operational_enrollment_lifecycles (
  tenant_id uuid NOT NULL REFERENCES public.tenants(id),
  enrollment_id uuid PRIMARY KEY REFERENCES public.enrollments(id),
  revision bigint NOT NULL CHECK (revision>=0),
  enrollment_sha256 text NOT NULL CHECK (enrollment_sha256 ~ '^[a-f0-9]{64}$'),
  source_sha256 text NOT NULL CHECK (source_sha256 ~ '^[a-f0-9]{64}$'),
  timezone text NOT NULL,
  starts_on date NOT NULL,
  ends_on date CHECK (ends_on>=starts_on),
  -- Normalized school-local half-open intervals. No raw export dates guessed here.
  holds tsmultirange NOT NULL,
  reviewed_by uuid NOT NULL REFERENCES public.tenant_memberships(id),
  reviewed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(tenant_id,enrollment_id)
);
ALTER TABLE public.operational_enrollment_lifecycles ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.operational_enrollment_lifecycles FROM PUBLIC,anon,authenticated,service_role;

CREATE TABLE IF NOT EXISTS public.operational_enrollment_lifecycle_history (
  tenant_id uuid NOT NULL,
  enrollment_id uuid NOT NULL,
  revision bigint NOT NULL CHECK (revision>=0),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  before_image jsonb,
  after_image jsonb NOT NULL,
  PRIMARY KEY(enrollment_id,revision),
  FOREIGN KEY(tenant_id,enrollment_id) REFERENCES public.operational_enrollment_lifecycles(tenant_id,enrollment_id)
);
ALTER TABLE public.operational_enrollment_lifecycle_history ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.operational_enrollment_lifecycle_history FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.validate_operational_enrollment_lifecycle()
RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
DECLARE e public.enrollments;
BEGIN
  SELECT * INTO e FROM public.enrollments WHERE tenant_id=NEW.tenant_id AND id=NEW.enrollment_id FOR SHARE;
  IF NOT FOUND OR NEW.enrollment_sha256 IS DISTINCT FROM encode(sha256(convert_to(to_jsonb(e)::text,'UTF8')),'hex')
    THEN RAISE EXCEPTION 'Lifecycle enrollment evidence requires review'; END IF;
  PERFORM public.operational_onboarding_owner(NEW.tenant_id,NEW.reviewed_by,'supabase');
  IF NOT EXISTS(SELECT 1 FROM pg_timezone_names WHERE name=NEW.timezone) OR position('/' IN NEW.timezone)=0
    OR EXISTS(SELECT 1 FROM unnest(NEW.holds) h WHERE lower_inf(h) OR upper_inf(h) OR NOT lower_inc(h) OR upper_inc(h))
    THEN RAISE EXCEPTION 'Normalized lifecycle timezone and holds required'; END IF;
  IF TG_OP='INSERT' THEN
    IF NEW.revision<>0 THEN RAISE EXCEPTION 'Initial lifecycle revision required'; END IF;
  ELSE
    IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id OR NEW.enrollment_id IS DISTINCT FROM OLD.enrollment_id
      OR NEW.revision<>OLD.revision+1 THEN RAISE EXCEPTION 'Stale lifecycle revision or identity'; END IF;
    -- Do not accept a changed end/hold while existing lessons remain unchecked.
    -- A future lifecycle reconciliation writer must validate/cancel them atomically.
    IF EXISTS(SELECT 1 FROM public.operational_calendar_recurrences r
      JOIN public.operational_calendar_series s ON s.id=r.series_id
      WHERE s.tenant_id=OLD.tenant_id AND s.enrollment_id=OLD.enrollment_id)
      THEN RAISE EXCEPTION 'Ongoing lifecycle reconciliation required'; END IF;
  END IF;
  NEW.reviewed_at:=clock_timestamp();
  RETURN NEW;
END;
$$;
CREATE OR REPLACE TRIGGER operational_enrollment_lifecycle_validate BEFORE INSERT OR UPDATE
  ON public.operational_enrollment_lifecycles FOR EACH ROW EXECUTE FUNCTION public.validate_operational_enrollment_lifecycle();

CREATE OR REPLACE FUNCTION public.audit_operational_enrollment_lifecycle()
RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN
  INSERT INTO public.operational_enrollment_lifecycle_history(tenant_id,enrollment_id,revision,before_image,after_image)
    VALUES(NEW.tenant_id,NEW.enrollment_id,NEW.revision,CASE WHEN TG_OP='UPDATE' THEN to_jsonb(OLD) ELSE NULL END,to_jsonb(NEW));
  RETURN NEW;
END;
$$;
CREATE OR REPLACE TRIGGER operational_enrollment_lifecycle_audit AFTER INSERT OR UPDATE
  ON public.operational_enrollment_lifecycles FOR EACH ROW EXECUTE FUNCTION public.audit_operational_enrollment_lifecycle();

-- Private caller only: maintain the established calendar/source/workspace lock
-- order, then lifecycle locks. No new ordering with existing correction writers.
CREATE OR REPLACE FUNCTION public.save_initial_calendar_recurrence(
  p_tenant uuid,p_actor uuid,p_auth_source text,p_person uuid,p_action text,
  p_proposal jsonb,p_preserve_time boolean,p_preview_fingerprint text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
DECLARE l public.operational_enrollment_lifecycles; e public.enrollments;
  saved jsonb; result jsonb; preview jsonb; recurrence jsonb; fingerprint text;
BEGIN
  saved:=public.operational_onboarding_gateway(p_tenant,p_actor,p_auth_source,'read');
  IF p_action IS NULL OR p_action NOT IN ('preview','apply') OR p_preserve_time IS NULL
    THEN RAISE EXCEPTION 'Explicit ongoing schedule action required'; END IF;
  LOCK TABLE public.operational_enrollment_lifecycles IN SHARE MODE;
  SELECT * INTO e FROM public.enrollments WHERE tenant_id=p_tenant AND id=(p_proposal->>'enrollment_id')::uuid;
  SELECT * INTO l FROM public.operational_enrollment_lifecycles WHERE tenant_id=p_tenant AND enrollment_id=e.id;
  IF l.enrollment_id IS NULL OR l.enrollment_sha256 IS DISTINCT FROM encode(sha256(convert_to(to_jsonb(e)::text,'UTF8')),'hex')
    OR l.timezone IS DISTINCT FROM saved#>>'{setup,school,0,values,timezone}'
    THEN RAISE EXCEPTION 'Current enrollment lifecycle evidence required'; END IF;
  IF (p_proposal->>'starts_on')::date<l.starts_on OR
    (l.ends_on IS NOT NULL AND (p_proposal->>'through_date')::date>l.ends_on)
    THEN RAISE EXCEPTION 'Initial coverage exceeds enrollment lifecycle'; END IF;
  -- Fail closed until initial materialization can omit held dates BEFORE the
  -- existing reservation validator/receipt. Never book held lessons then delete.
  IF EXISTS(SELECT 1 FROM generate_series((p_proposal->>'starts_on')::date::timestamp,
    (p_proposal->>'through_date')::date::timestamp,interval '1 day') d
    WHERE extract(dow FROM d)::int=(p_proposal->>'weekday')::int
      AND l.holds && tsmultirange(tsrange(d::date+(p_proposal->>'lesson_time')::time,
        d::date+(p_proposal->>'lesson_time')::time+(p_proposal->>'duration_minutes')::int*interval '1 minute','[)')))
    THEN RAISE EXCEPTION 'Initial hold materialization requires reconciliation'; END IF;
  recurrence:=jsonb_build_object('revision',0,'ends_on',l.ends_on,
    'materialized_through',p_proposal->'through_date','generation_status','ready',
    'blocked_reason',NULL,'lifecycle_revision',l.revision);
  BEGIN
    IF p_preserve_time THEN
      preview:=public.preserve_pupil_schedule_gateway(p_tenant,p_actor,p_auth_source,p_person,'preview',p_proposal);
    ELSE
      preview:=public.operational_calendar_provision_gateway(p_tenant,p_actor,p_auth_source,p_person,'preview',p_proposal);
    END IF;
    fingerprint:=encode(sha256(convert_to(jsonb_build_object('domain','ongoing-initial-save-v1',
      'actor',p_actor,'auth',p_auth_source,'person',p_person,'tenant',p_tenant,
      'preserve_time',p_preserve_time,'lifecycle',to_jsonb(l),'preview',preview,'recurrence',recurrence)::text,'UTF8')),'hex');
    IF p_action='apply' AND p_preview_fingerprint IS DISTINCT FROM fingerprint
      THEN RAISE EXCEPTION 'Ongoing preview changed; review again'; END IF;
    IF p_preserve_time THEN
      result:=public.preserve_pupil_schedule_gateway(p_tenant,p_actor,p_auth_source,p_person,'apply',p_proposal,preview->>'fingerprint');
    ELSE
      result:=public.operational_calendar_provision_gateway(p_tenant,p_actor,p_auth_source,p_person,'apply',p_proposal,preview->>'fingerprint');
    END IF;
    INSERT INTO public.operational_calendar_recurrences(tenant_id,series_id,ends_on,materialized_through,created_by_membership_id,updated_by_membership_id)
      VALUES(p_tenant,(p_proposal->>'series_id')::uuid,l.ends_on,(p_proposal->>'through_date')::date,p_actor,p_actor);
    -- Receipt covers intent as well as the existing reservation image.
    UPDATE public.operational_calendar_provisions SET after_image=after_image||jsonb_build_object('recurrence',recurrence)
      WHERE tenant_id=p_tenant AND series_id=(p_proposal->>'series_id')::uuid;
    IF NOT FOUND THEN RAISE EXCEPTION 'Ongoing schedule receipt required'; END IF;
    result:=result||jsonb_build_object('recurrence',recurrence);
    IF p_action='preview' THEN
      result:=jsonb_set(result,'{series,occurrences}',preview#>'{series,occurrences}')||jsonb_build_object('version',1,'fingerprint',fingerprint);
      RAISE EXCEPTION USING ERRCODE='P0R01',MESSAGE='Rollback ongoing initial preview';
    END IF;
  EXCEPTION WHEN SQLSTATE 'P0R01' THEN NULL;
  END;
  RETURN result;
END;
$$;
REVOKE ALL ON FUNCTION public.validate_operational_enrollment_lifecycle(),
  public.audit_operational_enrollment_lifecycle(),
  public.save_initial_calendar_recurrence(uuid,uuid,text,uuid,text,jsonb,boolean,text)
  FROM PUBLIC,anon,authenticated,service_role;
COMMIT;