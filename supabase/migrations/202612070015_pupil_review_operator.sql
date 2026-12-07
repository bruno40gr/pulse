BEGIN;

-- UNAPPLIED. Human-readable bound review workflow, not new availability.
ALTER TABLE public.operational_pupil_exception_history ADD COLUMN IF NOT EXISTS operator_reason text
  CHECK(operator_reason IS NULL OR (operator_reason=trim(operator_reason) AND length(operator_reason) BETWEEN 1 AND 2000));

CREATE OR REPLACE FUNCTION public.pupil_exception_operator_gateway(
  p_tenant uuid,p_actor uuid,p_auth_source text,p_mode text,p_series uuid,
  p_school_revision bigint DEFAULT NULL,p_revision bigint DEFAULT NULL,
  p_action text DEFAULT NULL,p_reason text DEFAULT NULL,p_fingerprint text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE saved jsonb; s public.operational_calendar_series; review public.operational_pupil_exception_reviews;
  binding public.operational_pupil_exception_bindings; slot jsonb; result jsonb; fingerprint text; history jsonb;
  setup jsonb; teacher_name text; room_name text;
BEGIN
  -- Existing owner gateway acquires canonical identity/calendar/workspace locks.
  -- Delegated calendar.correct never grants exception-review powers.
  saved:=public.operational_onboarding_gateway(p_tenant,p_actor,p_auth_source,'read');
  IF p_mode IS NULL OR p_mode NOT IN ('read','preview','apply') THEN RAISE EXCEPTION 'Explicit review mode required'; END IF;
  SELECT * INTO s FROM public.operational_calendar_series WHERE tenant_id=p_tenant AND id=p_series;
  IF s.id IS NULL THEN RAISE EXCEPTION 'Calendar series unavailable'; END IF;
  SELECT * INTO binding FROM public.operational_pupil_exception_bindings WHERE tenant_id=p_tenant AND series_id=p_series FOR UPDATE;
  SELECT * INTO review FROM public.operational_pupil_exception_reviews WHERE tenant_id=p_tenant AND enrollment_id=s.enrollment_id FOR UPDATE;
  IF p_mode='read' THEN
    IF p_action IS NOT NULL OR p_reason IS NOT NULL OR p_fingerprint IS NOT NULL OR p_school_revision IS NOT NULL OR p_revision IS NOT NULL THEN RAISE EXCEPTION 'Explicit review read required'; END IF;
    IF binding.series_id IS NULL THEN RETURN jsonb_build_object('series_id',p_series,'school_revision',(saved->>'revision')::bigint,'approval',NULL,'history','[]'::jsonb,'teacher_name','','room_name',''); END IF;
    IF review.approval IS NULL OR binding.review_revision IS DISTINCT FROM review.revision OR binding.approval IS DISTINCT FROM review.approval THEN RAISE EXCEPTION 'Stored pupil review requires verification'; END IF;
    IF (SELECT count(*) FROM public.operational_pupil_exception_history WHERE tenant_id=p_tenant AND enrollment_id=s.enrollment_id)>1000 THEN RAISE EXCEPTION 'Pupil review history exceeds review limit'; END IF;
    SELECT coalesce(jsonb_agg(jsonb_build_object('revision',h.revision,'recorded_at',h.recorded_at,
      'actor_name',coalesce(nullif(trim(concat_ws(' ',to_jsonb(p)->>'first_name',to_jsonb(p)->>'last_name')),''),'School owner (name unavailable)'),
      'reason',coalesce(h.operator_reason,h.after_image#>>'{approval,reason}'),
      'revoked',h.after_image#>'{approval,revoked}') ORDER BY h.revision DESC),'[]'::jsonb) INTO history
      FROM public.operational_pupil_exception_history h
      LEFT JOIN public.tenant_memberships m ON m.id=h.actor_membership_id AND m.tenant_id=h.tenant_id
      LEFT JOIN public.people p ON p.id=(to_jsonb(m)->>'person_id')::uuid AND p.tenant_id=h.tenant_id
      WHERE h.tenant_id=p_tenant AND h.enrollment_id=s.enrollment_id;
    setup:=saved->'setup';
    SELECT coalesce(nullif(trim(concat_ws(' ',to_jsonb(p)->>'first_name',to_jsonb(p)->>'last_name')),''),'Saved instructor') INTO teacher_name
      FROM public.people p WHERE p.tenant_id=p_tenant AND p.id=(review.approval->>'teacher_person_id')::uuid;
    SELECT concat_ws(' / ',l#>>'{values,name}',r->>'name') INTO room_name
      FROM jsonb_array_elements(setup->'locations') l CROSS JOIN LATERAL jsonb_array_elements(l->'rooms') r
      WHERE l->>'id'=review.approval->>'location_id' AND r->>'id'=review.approval->>'room_id';
    RETURN jsonb_build_object('series_id',p_series,'school_revision',(saved->>'revision')::bigint,
      'approval',review.approval,'history',history,'teacher_name',coalesce(teacher_name,'Saved instructor (requires review)'),
      'room_name',coalesce(room_name,'Saved room (requires review)'));
  END IF;
  IF binding.series_id IS NULL OR review.approval IS NULL THEN RAISE EXCEPTION 'Schedule has no reviewed exception binding'; END IF;
  IF binding.review_revision IS DISTINCT FROM review.revision OR binding.approval IS DISTINCT FROM review.approval THEN RAISE EXCEPTION 'Stored pupil review requires verification'; END IF;
  IF p_action IS NULL OR p_action NOT IN ('rereview','revoke') OR p_reason IS NULL OR p_reason<>trim(p_reason) OR length(p_reason) NOT BETWEEN 1 AND 2000 THEN RAISE EXCEPTION 'Review action and reason required'; END IF;
  IF p_action='revoke' AND review.approval->'revoked'='true'::jsonb THEN RAISE EXCEPTION 'Pupil approval already revoked'; END IF;
  -- Derive every identity/resource/time from the bound review; browser cannot
  -- substitute another pupil, teacher or slot. This is exact-slot rereview only.
  IF p_action='rereview' THEN
    slot:=(review.approval-ARRAY['version','tenant_id','enrollment_id','revision','approved_by_membership_id','revoked'])||jsonb_build_object('reason',p_reason);
  END IF;
  result:=public.pupil_exception_review_gateway(p_tenant,p_actor,p_auth_source,'preview',p_school_revision,s.enrollment_id,p_revision,
    CASE WHEN p_action='revoke' THEN 'revoke' ELSE 'approve' END,slot,NULL);
  fingerprint:=encode(sha256(convert_to(jsonb_build_object('inner',result->>'fingerprint','series',p_series,'action',p_action,'reason',p_reason)::text,'UTF8')),'hex');
  IF p_mode='preview' THEN RETURN (result-'fingerprint')||jsonb_build_object('series_id',p_series,'fingerprint',fingerprint,'action',p_action,'reason',p_reason); END IF;
  IF p_fingerprint IS NULL OR p_fingerprint IS DISTINCT FROM fingerprint THEN RAISE EXCEPTION 'Pupil review preview changed; review again'; END IF;
  result:=public.pupil_exception_review_gateway(p_tenant,p_actor,p_auth_source,'apply',p_school_revision,s.enrollment_id,p_revision,
    CASE WHEN p_action='revoke' THEN 'revoke' ELSE 'approve' END,slot,result->>'fingerprint');
  UPDATE public.operational_pupil_exception_history SET operator_reason=p_reason
    WHERE tenant_id=p_tenant AND enrollment_id=s.enrollment_id AND revision=(result#>>'{approval,revision}')::bigint;
  IF NOT FOUND THEN RAISE EXCEPTION 'Pupil review audit not confirmed'; END IF;
  RETURN result||jsonb_build_object('series_id',p_series,'action',p_action,'reason',p_reason);
END;
$$;
REVOKE ALL ON FUNCTION public.pupil_exception_operator_gateway(uuid,uuid,text,text,uuid,bigint,bigint,text,text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.pupil_exception_operator_gateway(uuid,uuid,text,text,uuid,bigint,bigint,text,text,text) TO service_role;
COMMIT;