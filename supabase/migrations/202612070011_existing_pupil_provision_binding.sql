BEGIN;

-- UNAPPLIED. Atomic review binding only. Availability validators, Admin wrapper
-- and workspace trigger are intentionally unchanged: outside hours still deny.
CREATE TABLE IF NOT EXISTS public.operational_pupil_exception_bindings (
  tenant_id uuid NOT NULL,
  series_id uuid PRIMARY KEY,
  enrollment_id uuid NOT NULL,
  review_revision bigint NOT NULL,
  school_revision bigint NOT NULL,
  approval jsonb NOT NULL,
  actor_membership_id uuid NOT NULL REFERENCES public.tenant_memberships(id),
  auth_source text NOT NULL CHECK (auth_source IN ('supabase','legacy')),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(tenant_id,enrollment_id),
  FOREIGN KEY(tenant_id,series_id) REFERENCES public.operational_calendar_series(tenant_id,id),
  FOREIGN KEY(tenant_id,enrollment_id,review_revision) REFERENCES public.operational_pupil_exception_history(tenant_id,enrollment_id,revision)
);
ALTER TABLE public.operational_pupil_exception_bindings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.operational_pupil_exception_bindings FROM PUBLIC,anon,authenticated,service_role;

DO $rename$ BEGIN IF to_regprocedure('public.provision_operational_calendar(uuid,uuid,text,uuid,jsonb)') IS NOT NULL AND to_regprocedure('public.provision_operational_calendar_before_pupil_binding(uuid,uuid,text,uuid,jsonb)') IS NULL THEN ALTER FUNCTION public.provision_operational_calendar(uuid,uuid,text,uuid,jsonb) RENAME TO provision_operational_calendar_before_pupil_binding; END IF; END $rename$;
CREATE OR REPLACE FUNCTION public.provision_operational_calendar(p_tenant uuid,p_actor uuid,p_auth_source text,p_person uuid,p_proposal jsonb)
RETURNS jsonb LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
DECLARE saved jsonb; review public.operational_pupil_exception_reviews;
  e public.enrollments; a jsonb; result jsonb; teacher jsonb;
BEGIN
  saved:=public.operational_onboarding_gateway(p_tenant,p_actor,p_auth_source,'read');
  LOCK TABLE public.operational_resource_bindings IN SHARE MODE;
  SELECT * INTO review FROM public.operational_pupil_exception_reviews
    WHERE tenant_id=p_tenant AND enrollment_id=(p_proposal->>'enrollment_id')::uuid FOR UPDATE;
  IF FOUND THEN
    IF review.school_revision IS DISTINCT FROM (saved->>'revision')::bigint
      OR review.school_revision IS DISTINCT FROM (p_proposal->>'settings_revision')::bigint
      THEN RAISE EXCEPTION 'Stale school settings revision'; END IF;
    a:=review.approval;
    SELECT * INTO e FROM public.enrollments WHERE tenant_id=p_tenant AND id=review.enrollment_id;
    IF a->'revoked' IS DISTINCT FROM 'false'::jsonb OR a->>'revision' IS DISTINCT FROM review.revision::text
      OR a->>'tenant_id' IS DISTINCT FROM p_tenant::text OR a->>'enrollment_id' IS DISTINCT FROM e.id::text
      OR a->>'student_id' IS DISTINCT FROM e.student_id::text
      OR a->>'teacher_person_id' IS DISTINCT FROM to_jsonb(e)->>'instructor_person_id'
      OR a->>'source_subscription_id' IS DISTINCT FROM e.custom_fields->>'subscription_id'
      OR a->>'source_client_id' IS DISTINCT FROM e.custom_fields->>'source_client_id'
      OR a->>'source_staff_id' IS DISTINCT FROM e.custom_fields->>'source_staff_id'
      OR a->>'timezone' IS DISTINCT FROM saved#>>'{setup,school,0,values,timezone}'
      OR coalesce(e.custom_fields->>'lesson_format','private')<>'private'
      OR coalesce(e.custom_fields->>'format','private')<>'private'
      OR EXISTS(SELECT 1 FROM unnest(ARRAY['teacher_person_id','service_id','location_id','room_id','weekday','lesson_time','duration_minutes']) k WHERE a->k IS DISTINCT FROM p_proposal->k)
      OR (p_proposal->>'starts_on')::date<(a->>'effective_from')::date
      OR (p_proposal->>'through_date')::date>(a->>'through_date')::date
      THEN RAISE EXCEPTION 'Existing pupil review no longer matches'; END IF;
    SELECT t INTO teacher FROM jsonb_array_elements(saved#>'{setup,teachers}') t WHERE t->>'id'=a->>'teacher_person_id';
    IF teacher IS NULL OR NOT (coalesce(nullif(teacher#>>'{values,serviceIds}',''),'[]')::jsonb ? (a->>'service_id'))
      THEN RAISE EXCEPTION 'Reviewed teaching qualification required'; END IF;
  END IF;
  -- Original writer still enforces source ownership/private lifecycle, resource
  -- identity, horizon, DST, availability, time off, overlaps, Admin and receipt.
  result:=public.provision_operational_calendar_before_pupil_binding(p_tenant,p_actor,p_auth_source,p_person,p_proposal);
  IF review.approval IS NOT NULL THEN
    INSERT INTO public.operational_pupil_exception_bindings(tenant_id,series_id,enrollment_id,review_revision,school_revision,approval,actor_membership_id,auth_source)
      VALUES(p_tenant,(p_proposal->>'series_id')::uuid,review.enrollment_id,review.revision,review.school_revision,a,p_actor,p_auth_source);
    -- Stable metadata enters the existing preview fingerprint. No timestamps or
    -- generated IDs: identical preview/apply inputs have identical binding data.
    result:=result||jsonb_build_object('exception_review',jsonb_build_object('enrollment_id',review.enrollment_id,
      'review_revision',review.revision,'school_revision',review.school_revision,'approval',a));
  END IF;
  RETURN result;
END;
$$;
REVOKE ALL ON FUNCTION public.provision_operational_calendar(uuid,uuid,text,uuid,jsonb),public.provision_operational_calendar_before_pupil_binding(uuid,uuid,text,uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;
COMMIT;