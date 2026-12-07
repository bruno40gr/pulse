BEGIN;
-- UNAPPLIED. Save the owner's initial exact approval and lessons atomically.
CREATE OR REPLACE FUNCTION public.preserve_pupil_schedule_gateway(
  p_tenant uuid,p_actor uuid,p_auth_source text,p_person uuid,p_action text,
  p_proposal jsonb,p_preview_fingerprint text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE saved jsonb; e public.enrollments; review_revision bigint; slot jsonb;
  result jsonb; fingerprint text;
BEGIN
  saved:=public.operational_onboarding_gateway(p_tenant,p_actor,p_auth_source,'read');
  IF p_action IS NULL OR p_action NOT IN ('preview','apply') THEN RAISE EXCEPTION 'Explicit provisioning action required'; END IF;
  IF EXISTS(SELECT 1 FROM public.operational_calendar_series WHERE tenant_id=p_tenant AND enrollment_id=(p_proposal->>'enrollment_id')::uuid)
    THEN RAISE EXCEPTION 'Schedule already provisioned'; END IF;
  SELECT * INTO e FROM public.enrollments WHERE tenant_id=p_tenant AND id=(p_proposal->>'enrollment_id')::uuid;
  IF e.id IS NULL OR NOT EXISTS(SELECT 1 FROM public.students WHERE tenant_id=p_tenant AND id=e.student_id AND person_id=p_person)
    THEN RAISE EXCEPTION 'Student enrollment ownership required'; END IF;
  SELECT revision INTO review_revision FROM public.operational_pupil_exception_reviews
    WHERE tenant_id=p_tenant AND enrollment_id=e.id FOR UPDATE;
  review_revision:=coalesce(review_revision,-1);
  slot:=jsonb_build_object('student_id',e.student_id,'teacher_person_id',p_proposal->'teacher_person_id',
    'source_subscription_id',e.custom_fields->'subscription_id','source_client_id',e.custom_fields->'source_client_id',
    'source_staff_id',e.custom_fields->'source_staff_id','service_id',p_proposal->'service_id',
    'location_id',p_proposal->'location_id','room_id',p_proposal->'room_id','timezone',saved#>'{setup,school,0,values,timezone}',
    'weekday',p_proposal->'weekday','lesson_time',p_proposal->'lesson_time','duration_minutes',p_proposal->'duration_minutes',
    'effective_from',p_proposal->'starts_on','through_date',p_proposal->'through_date','reason',p_proposal->'reason');
  BEGIN
    PERFORM public.review_existing_pupil_exception(p_tenant,p_actor,p_auth_source,(p_proposal->>'settings_revision')::bigint,e.id,review_revision,'approve',slot);
    UPDATE public.operational_pupil_exception_history SET operator_reason=p_proposal->>'reason'
      WHERE tenant_id=p_tenant AND enrollment_id=e.id AND revision=review_revision+1;
    result:=public.operational_calendar_provision_gateway(p_tenant,p_actor,p_auth_source,p_person,'preview',p_proposal);
    fingerprint:=encode(sha256(convert_to(jsonb_build_object('domain','preserve-pupil-schedule-v1','preview',result,'previous_review',review_revision,'person',p_person,'actor',p_actor,'auth',p_auth_source)::text,'UTF8')),'hex');
    RAISE EXCEPTION USING ERRCODE='P0S01',MESSAGE='Rollback preserved schedule preview';
  EXCEPTION WHEN SQLSTATE 'P0S01' THEN NULL;
  END;
  IF p_action='preview' THEN RETURN result||jsonb_build_object('fingerprint',fingerprint); END IF;
  IF p_preview_fingerprint IS NULL OR p_preview_fingerprint IS DISTINCT FROM fingerprint THEN RAISE EXCEPTION 'Provisioning preview changed; review again'; END IF;
  PERFORM public.review_existing_pupil_exception(p_tenant,p_actor,p_auth_source,(p_proposal->>'settings_revision')::bigint,e.id,review_revision,'approve',slot);
  UPDATE public.operational_pupil_exception_history SET operator_reason=p_proposal->>'reason'
    WHERE tenant_id=p_tenant AND enrollment_id=e.id AND revision=review_revision+1;
  RETURN public.operational_calendar_provision_gateway(p_tenant,p_actor,p_auth_source,p_person,'apply',p_proposal,result->>'fingerprint');
END;
$$;
REVOKE ALL ON FUNCTION public.preserve_pupil_schedule_gateway(uuid,uuid,text,uuid,text,jsonb,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.preserve_pupil_schedule_gateway(uuid,uuid,text,uuid,text,jsonb,text) TO service_role;
COMMIT;