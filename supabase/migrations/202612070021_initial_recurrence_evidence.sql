BEGIN;

-- UNAPPLIED gated integration; helpers have no runtime grants. Evidence is loaded from
-- reviewed tables, never echoed from request JSON or derived from save output.
CREATE OR REPLACE FUNCTION public.read_initial_recurrence_evidence(
  p_tenant uuid,p_actor uuid,p_auth_source text,p_person uuid,p_proposal jsonb)
RETURNS jsonb LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
DECLARE saved jsonb; e public.enrollments; l public.operational_enrollment_lifecycles;
  b public.operational_resource_bindings; holds jsonb;
BEGIN
  saved:=public.operational_onboarding_gateway(p_tenant,p_actor,p_auth_source,'read');
  LOCK TABLE public.operational_resource_bindings IN SHARE MODE;
  LOCK TABLE public.operational_enrollment_lifecycles IN SHARE MODE;
  SELECT * INTO e FROM public.enrollments WHERE tenant_id=p_tenant AND id=(p_proposal->>'enrollment_id')::uuid;
  IF NOT FOUND OR e.status IS DISTINCT FROM 'active' OR e.custom_fields->>'status' IS DISTINCT FROM 'active'
    OR NOT EXISTS(SELECT 1 FROM public.students WHERE tenant_id=p_tenant AND id=e.student_id AND person_id=p_person)
    THEN RAISE EXCEPTION 'Active student enrollment ownership required'; END IF;
  SELECT * INTO l FROM public.operational_enrollment_lifecycles WHERE tenant_id=p_tenant AND enrollment_id=e.id;
  IF NOT FOUND OR l.enrollment_sha256 IS DISTINCT FROM encode(sha256(convert_to(to_jsonb(e)::text,'UTF8')),'hex')
    OR l.timezone IS DISTINCT FROM saved#>>'{setup,school,0,values,timezone}'
    THEN RAISE EXCEPTION 'Current enrollment lifecycle evidence required'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.people WHERE tenant_id=p_tenant AND id=p_person AND custom_fields->>'external_id'=e.custom_fields->>'source_client_id')
    OR (SELECT count(*) FROM public.people WHERE tenant_id=p_tenant AND custom_fields->>'external_id'=e.custom_fields->>'source_client_id')<>1
    OR (SELECT count(*) FROM public.enrollments WHERE tenant_id=p_tenant AND custom_fields->>'subscription_id'=e.custom_fields->>'subscription_id')<>1
    OR NOT EXISTS(SELECT 1 FROM public.people WHERE tenant_id=p_tenant AND id=(p_proposal->>'teacher_person_id')::uuid
      AND id=e.instructor_person_id AND custom_fields->>'external_id'=e.custom_fields->>'source_staff_id')
    THEN RAISE EXCEPTION 'Source ownership requires review'; END IF;
  SELECT * INTO b FROM public.operational_resource_bindings WHERE tenant_id=p_tenant
    AND location_id=p_proposal->>'location_id' AND room_id=p_proposal->>'room_id';
  IF NOT FOUND THEN RAISE EXCEPTION 'Room identity requires owner review'; END IF;
  -- Do not truncate seconds or infinity into a misleading minute-aligned hold.
  IF EXISTS(SELECT 1 FROM unnest(l.holds) h WHERE lower_inf(h) OR upper_inf(h)
    OR NOT isfinite(lower(h)) OR NOT isfinite(upper(h)) OR NOT lower_inc(h) OR upper_inc(h)
    OR date_trunc('minute',lower(h))<>lower(h) OR date_trunc('minute',upper(h))<>upper(h))
    THEN RAISE EXCEPTION 'Lifecycle hold precision requires review'; END IF;
  SELECT coalesce(jsonb_agg(jsonb_build_object('starts_at',to_char(lower(h),'YYYY-MM-DD"T"HH24:MI:SS'),
    'ends_at',to_char(upper(h),'YYYY-MM-DD"T"HH24:MI:SS')) ORDER BY lower(h)),'[]'::jsonb)
    INTO holds FROM unnest(l.holds) h;
  RETURN jsonb_build_object('tenant_id',p_tenant,'enrollment_id',e.id,'revision',l.revision,
    'timezone',l.timezone,'starts_on',l.starts_on,'ends_on',l.ends_on,'holds',holds,
    'source_subscription_id',e.custom_fields->>'subscription_id','source_client_id',e.custom_fields->>'source_client_id',
    'source_staff_id',e.custom_fields->>'source_staff_id','location',b.calendar_location,'room',b.calendar_room);
END;
$$;

-- One transaction retains calendar/source/workspace/lifecycle locks across the
-- independent evidence read and actual preview/save. Runtime access remains off.
CREATE OR REPLACE FUNCTION public.initial_recurrence_review(
  p_tenant uuid,p_actor uuid,p_auth_source text,p_person uuid,p_action text,
  p_proposal jsonb,p_preserve_time boolean,p_preview_fingerprint text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
DECLARE evidence jsonb; result jsonb;
BEGIN
  evidence:=public.read_initial_recurrence_evidence(p_tenant,p_actor,p_auth_source,p_person,p_proposal);
  result:=public.save_initial_calendar_recurrence(p_tenant,p_actor,p_auth_source,p_person,
    p_action,p_proposal,p_preserve_time,p_preview_fingerprint);
  RETURN jsonb_build_object('evidence',evidence,'result',result);
END;
$$;
REVOKE ALL ON FUNCTION public.read_initial_recurrence_evidence(uuid,uuid,text,uuid,jsonb),
  public.initial_recurrence_review(uuid,uuid,text,uuid,text,jsonb,boolean,text)
  FROM PUBLIC,anon,authenticated,service_role;

-- Only this narrow gateway may run with owner privileges. Installing this local
-- migration does not enable the separately gated application route or a worker.
CREATE OR REPLACE FUNCTION public.initial_recurrence_gateway(
  p_tenant uuid,p_actor uuid,p_auth_source text,p_person uuid,p_action text,
  p_proposal jsonb,p_preserve_time boolean,p_preview_fingerprint text DEFAULT NULL)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
  SELECT public.initial_recurrence_review(p_tenant,p_actor,p_auth_source,p_person,
    p_action,p_proposal,p_preserve_time,p_preview_fingerprint);
$$;
REVOKE ALL ON FUNCTION public.initial_recurrence_gateway(uuid,uuid,text,uuid,text,jsonb,boolean,text)
  FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.initial_recurrence_gateway(uuid,uuid,text,uuid,text,jsonb,boolean,text)
  TO service_role;
COMMIT;