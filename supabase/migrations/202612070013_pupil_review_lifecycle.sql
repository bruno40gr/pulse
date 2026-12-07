BEGIN;

-- UNAPPLIED. Optimistic revisions protect requests. Saved, exact-source reviews
-- are revalidated against current rules, not invalidated by unrelated counters.
DO $$
DECLARE definition text; needle text;
BEGIN
  definition:=pg_get_functiondef('public.matches_bound_pupil_review(uuid,uuid,uuid,text,text,text)'::regprocedure);
  needle:='OR r.school_revision IS DISTINCT FROM b.school_revision OR current_revision IS DISTINCT FROM b.school_revision+1';
  IF (length(definition)-length(replace(definition,needle,'')))/length(needle)<>1 THEN RAISE EXCEPTION 'Unexpected bound revision check'; END IF;
  EXECUTE replace(definition,needle,'OR r.school_revision IS DISTINCT FROM b.school_revision OR current_revision IS NULL');
END;
$$;

-- Every settings change rechecks all bound confirmed lessons, including changes
-- unrelated to the selected teacher. Failure rolls back settings and revision.
CREATE OR REPLACE FUNCTION public.validate_bound_pupil_settings()
RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
DECLARE target uuid;
BEGIN
  FOR target IN SELECT b.series_id FROM public.operational_pupil_exception_bindings b
    WHERE b.tenant_id=NEW.tenant_id ORDER BY b.series_id
  LOOP
    PERFORM public.validate_operational_reservations(NEW.tenant_id,target);
  END LOOP;
  RETURN NEW;
END;
$$;
CREATE OR REPLACE TRIGGER operational_pupil_settings AFTER UPDATE ON public.academy_workspaces
  FOR EACH ROW EXECUTE FUNCTION public.validate_bound_pupil_settings();

-- Retain the original strict parser/source checker and atomic before/after audit.
-- Only its staging-only guard is removed for a new private reservation-aware path.
ALTER FUNCTION public.review_existing_pupil_exception(uuid,uuid,text,bigint,uuid,bigint,text,jsonb)
  RENAME TO review_existing_pupil_exception_before_lifecycle;
DO $$
DECLARE definition text; needle text;
BEGIN
  definition:=pg_get_functiondef('public.review_existing_pupil_exception_before_lifecycle(uuid,uuid,text,bigint,uuid,bigint,text,jsonb)'::regprocedure);
  needle:=E'  IF EXISTS(SELECT 1 FROM public.operational_calendar_series WHERE tenant_id=p_tenant AND enrollment_id=p_enrollment)\n    THEN RAISE EXCEPTION ''Provisioned exception requires reservation review''; END IF;';
  IF (length(definition)-length(replace(definition,needle,'')))/length(needle)<>1 THEN RAISE EXCEPTION 'Unexpected review lifecycle boundary'; END IF;
  EXECUTE replace(definition,needle,'  -- Caller now rebinds and validates reservations in the same transaction.');
END;
$$;

CREATE OR REPLACE FUNCTION public.review_existing_pupil_exception(
  p_tenant uuid,p_actor uuid,p_auth_source text,p_school_revision bigint,
  p_enrollment uuid,p_revision bigint,p_action text,p_slot jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE result jsonb; target uuid;
BEGIN
  -- Acquire canonical owner/calendar/source/workspace locks before binding rows.
  PERFORM public.operational_onboarding_gateway(p_tenant,p_actor,p_auth_source,'read');
  IF EXISTS(SELECT 1 FROM public.operational_calendar_series s WHERE s.tenant_id=p_tenant AND s.enrollment_id=p_enrollment
    AND NOT EXISTS(SELECT 1 FROM public.operational_pupil_exception_bindings b WHERE b.tenant_id=s.tenant_id AND b.series_id=s.id))
    THEN RAISE EXCEPTION 'Schedule has no reviewed exception binding'; END IF;
  result:=public.review_existing_pupil_exception_before_lifecycle(p_tenant,p_actor,p_auth_source,p_school_revision,p_enrollment,p_revision,p_action,p_slot);
  UPDATE public.operational_pupil_exception_bindings SET review_revision=(result#>>'{approval,revision}')::bigint,
    school_revision=p_school_revision,approval=result->'approval',actor_membership_id=p_actor,auth_source=p_auth_source,recorded_at=clock_timestamp()
    WHERE tenant_id=p_tenant AND enrollment_id=p_enrollment;
  FOR target IN SELECT series_id FROM public.operational_pupil_exception_bindings
    WHERE tenant_id=p_tenant AND enrollment_id=p_enrollment ORDER BY series_id
  LOOP
    PERFORM public.validate_operational_reservations(p_tenant,target);
  END LOOP;
  RETURN result;
END;
$$;

-- Existing service callers still get the reservation-aware implementation.
-- UI integration is deferred; this bounded gateway uses the established rollback
-- preview pattern and fingerprints current school + series + review before image.
CREATE OR REPLACE FUNCTION public.pupil_exception_review_gateway(
  p_tenant uuid,p_actor uuid,p_auth_source text,p_mode text,p_school_revision bigint,
  p_enrollment uuid,p_revision bigint,p_action text,p_slot jsonb,p_fingerprint text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE saved jsonb; result jsonb; fingerprint text; basis jsonb;
BEGIN
  saved:=public.operational_onboarding_gateway(p_tenant,p_actor,p_auth_source,'read');
  IF p_mode IS NULL OR p_mode NOT IN ('preview','apply') THEN RAISE EXCEPTION 'Explicit review mode required'; END IF;
  SELECT jsonb_build_object('review',(SELECT to_jsonb(r) FROM public.operational_pupil_exception_reviews r WHERE r.tenant_id=p_tenant AND r.enrollment_id=p_enrollment),
    'series',(SELECT jsonb_agg(public.operational_calendar_image(s.id) ORDER BY s.id) FROM public.operational_calendar_series s WHERE s.tenant_id=p_tenant AND s.enrollment_id=p_enrollment)) INTO basis;
  BEGIN
    result:=public.review_existing_pupil_exception(p_tenant,p_actor,p_auth_source,p_school_revision,p_enrollment,p_revision,p_action,p_slot);
    fingerprint:=encode(sha256(convert_to(jsonb_build_object('result',result,'basis',basis,'school',saved,'actor',p_actor,'auth',p_auth_source,'action',p_action,'slot',p_slot)::text,'UTF8')),'hex');
    RAISE EXCEPTION USING ERRCODE='P0R01',MESSAGE='Rollback pupil review preview';
  EXCEPTION WHEN SQLSTATE 'P0R01' THEN NULL;
  END;
  IF p_mode='preview' THEN RETURN result||jsonb_build_object('fingerprint',fingerprint); END IF;
  IF p_fingerprint IS NULL OR p_fingerprint IS DISTINCT FROM fingerprint THEN RAISE EXCEPTION 'Pupil review preview changed; review again'; END IF;
  RETURN public.review_existing_pupil_exception(p_tenant,p_actor,p_auth_source,p_school_revision,p_enrollment,p_revision,p_action,p_slot);
END;
$$;
REVOKE ALL ON FUNCTION public.validate_bound_pupil_settings(),public.review_existing_pupil_exception_before_lifecycle(uuid,uuid,text,bigint,uuid,bigint,text,jsonb),public.review_existing_pupil_exception(uuid,uuid,text,bigint,uuid,bigint,text,jsonb),public.pupil_exception_review_gateway(uuid,uuid,text,text,bigint,uuid,bigint,text,jsonb,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.review_existing_pupil_exception(uuid,uuid,text,bigint,uuid,bigint,text,jsonb),public.pupil_exception_review_gateway(uuid,uuid,text,text,bigint,uuid,bigint,text,jsonb,text) TO service_role;
COMMIT;