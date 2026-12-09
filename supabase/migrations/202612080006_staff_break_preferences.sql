BEGIN;

-- Break preferences are the teacher's own answer to the school's rulebook: whether they take their
-- 10-minute breaks, their lunch, or neither. They belong on the teacher record next to availability,
-- so they are written through the same staff-only path, and they are excluded from the reconciliation
-- gate for the same reason duties are: the answer changes where a break falls, never a lesson, a
-- booking or a working hour.
DO $install$
BEGIN
  -- Already installed: keep the live definition and move on.
  IF to_regprocedure('public.save_staff_work_settings(uuid,uuid,text,bigint,uuid,jsonb)') IS NULL THEN
    RAISE EXCEPTION 'Installed staff work settings required' USING ERRCODE='55000';
  END IF;
  IF pg_get_functiondef('public.save_staff_work_settings(uuid,uuid,text,bigint,uuid,jsonb)'::regprocedure) NOT LIKE '%waivesRestBreaks%' THEN
    EXECUTE $create$CREATE OR REPLACE FUNCTION public.save_staff_work_settings(p_tenant uuid,p_actor uuid,p_auth_source text,p_revision bigint,p_person uuid,p_values jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE saved jsonb; setup jsonb; teacher jsonb; next_teacher jsonb; item record;
  target_series uuid; matches int; revision bigint; allowed text[] := ARRAY[
    'assignments','serviceIds','service','levelIds','location','locationIds',
    'availability','availabilityWeeks','availabilityOverrides','timeOff','canPerformAdmin',
    'adminResponsibilityIds','waivesRestBreaks','waivesMealBreaks'];
BEGIN
  -- Acquires the existing membership/calendar/workspace locks in canonical order.
  saved:=public.operational_onboarding_gateway(p_tenant,p_actor,p_auth_source,'read');
  revision:=(saved->>'revision')::bigint;
  IF p_revision IS NULL OR p_revision<0 THEN RAISE EXCEPTION 'Revision required'; END IF;
  IF revision<>p_revision THEN RETURN jsonb_build_object('conflict',true,'revision',revision); END IF;
  IF p_person IS NULL OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(saved->'instructors') i WHERE i->>'id'=p_person::text) THEN RAISE EXCEPTION 'Active native instructor required'; END IF;
  IF p_values IS NULL OR jsonb_typeof(p_values) IS DISTINCT FROM 'object' OR octet_length(p_values::text)>200000 THEN RAISE EXCEPTION 'Invalid staff values'; END IF;
  FOR item IN SELECT key,value FROM jsonb_each(p_values) LOOP
    IF NOT item.key=ANY(allowed) OR jsonb_typeof(item.value) IS DISTINCT FROM 'string' THEN RAISE EXCEPTION 'Only staff work settings may change'; END IF;
  END LOOP;
  IF p_values ? 'canPerformAdmin' AND p_values->>'canPerformAdmin' NOT IN ('yes','no') THEN RAISE EXCEPTION 'Invalid administrative time eligibility'; END IF;
  -- A break preference is a yes or a no. Nothing else reaches the teacher record.
  IF (p_values ? 'waivesRestBreaks' AND p_values->>'waivesRestBreaks' NOT IN ('yes','no'))
    OR (p_values ? 'waivesMealBreaks' AND p_values->>'waivesMealBreaks' NOT IN ('yes','no')) THEN RAISE EXCEPTION 'Invalid break preference'; END IF;

  setup:=saved->'setup';
  IF setup IS NULL OR jsonb_typeof(setup->'teachers') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Saved school settings required'; END IF;
  SELECT count(*) INTO matches FROM jsonb_array_elements(setup->'teachers') t WHERE t->>'id'=p_person::text;
  IF matches>1 THEN RAISE EXCEPTION 'Ambiguous staff identity'; END IF;
  SELECT t INTO teacher FROM jsonb_array_elements(setup->'teachers') t WHERE t->>'id'=p_person::text;
  IF teacher IS NULL THEN
    IF EXISTS(SELECT 1 FROM jsonb_array_elements(setup->'teachers') t
      WHERE NOT EXISTS(SELECT 1 FROM jsonb_array_elements(saved->'instructors') i WHERE i->>'id'=t->>'id'))
    THEN RAISE EXCEPTION 'Saved teacher identities require reconciliation'; END IF;
    teacher:=jsonb_build_object('id',p_person,'values',jsonb_build_object('name',(SELECT i->>'name' FROM jsonb_array_elements(saved->'instructors') i WHERE i->>'id'=p_person::text),'availability','[]','availabilityWeeks','[]','availabilityOverrides','[]','timeOff','[]'));
  END IF;
  next_teacher:=jsonb_set(teacher,'{values}',coalesce(teacher->'values','{}'::jsonb)||p_values);
  IF next_teacher=teacher AND matches=1 THEN RETURN jsonb_build_object('revision',revision,'unchanged',true); END IF;
  -- Duties are identity and eligibility only. Validate the submitted list against
  -- the saved catalogue before it can reach the teacher row.
  IF p_values ? 'adminResponsibilityIds' THEN
    IF jsonb_typeof((p_values->>'adminResponsibilityIds')::jsonb) IS DISTINCT FROM 'array' OR
      (SELECT count(*) FROM jsonb_array_elements_text((p_values->>'adminResponsibilityIds')::jsonb)) > 1000 OR
      EXISTS(SELECT 1 FROM jsonb_array_elements_text((p_values->>'adminResponsibilityIds')::jsonb) chosen
        WHERE btrim(chosen)='') OR
      (SELECT count(*) FROM jsonb_array_elements_text((p_values->>'adminResponsibilityIds')::jsonb)) <>
      (SELECT count(DISTINCT chosen) FROM jsonb_array_elements_text((p_values->>'adminResponsibilityIds')::jsonb) chosen)
    THEN RAISE EXCEPTION 'Valid administrative duties required'; END IF;
    IF EXISTS(SELECT 1 FROM jsonb_array_elements_text((p_values->>'adminResponsibilityIds')::jsonb) chosen
      WHERE NOT EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(setup->'adminResponsibilities','[]'::jsonb)) duty
        WHERE duty->>'id'=chosen AND coalesce(duty#>>'{values,enabled}','Yes')<>'No')
      AND NOT (coalesce(nullif(teacher#>>'{values,adminResponsibilityIds}',''),'[]')::jsonb ? chosen))
    THEN RAISE EXCEPTION 'Choose available duties'; END IF;
    -- A saved admin assignment keeps its duty even when the person no longer picks it.
    IF EXISTS(SELECT 1 FROM jsonb_array_elements_text(coalesce(nullif(teacher#>>'{values,adminResponsibilityIds}',''),'[]')::jsonb) old_value
      WHERE NOT ((p_values->>'adminResponsibilityIds')::jsonb ? old_value)
      AND EXISTS(SELECT 1 FROM public.operational_admin_assignments a
        WHERE a.tenant_id=p_tenant AND a.person_id=p_person AND a.responsibility_id=old_value))
    THEN RAISE EXCEPTION 'Existing administrative assignments require this duty'; END IF;
  END IF;
  -- Unimported legacy commitments are not certified by the operational calendar.
  -- Duty, eligibility and break preferences cannot alter a lesson or its hours.
  -- Every scheduling field still requires reconciled commitments.
  IF (p_values - ARRAY['adminResponsibilityIds','canPerformAdmin','waivesRestBreaks','waivesMealBreaks']) <> '{}'::jsonb AND
    EXISTS(SELECT 1 FROM public.enrollments e WHERE e.tenant_id=p_tenant AND e.instructor_person_id=p_person
    AND lower(coalesce(e.status,'active')) NOT IN ('cancelled','canceled','inactive','ended','archived')
    AND NOT EXISTS(SELECT 1 FROM public.operational_calendar_series s WHERE s.tenant_id=p_tenant AND s.enrollment_id=e.id))
  THEN RAISE EXCEPTION 'Existing teaching commitments require reconciliation before editing staff settings'; END IF;
  IF p_values ? 'serviceIds' THEN
    IF jsonb_typeof((p_values->>'serviceIds')::jsonb) IS DISTINCT FROM 'array' OR EXISTS(
      SELECT 1 FROM jsonb_array_elements((p_values->>'serviceIds')::jsonb) id
      WHERE jsonb_typeof(id) IS DISTINCT FROM 'string' OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(setup->'services') s WHERE s->'id'=id)
    ) THEN RAISE EXCEPTION 'Valid service qualifications required'; END IF;
  END IF;
  IF matches=0 THEN setup:=jsonb_set(setup,'{teachers}',(setup->'teachers')||jsonb_build_array(next_teacher));
  ELSE setup:=jsonb_set(setup,'{teachers}',(SELECT jsonb_agg(CASE WHEN t->>'id'=p_person::text THEN next_teacher ELSE t END ORDER BY ord) FROM jsonb_array_elements(setup->'teachers') WITH ORDINALITY AS rows(t,ord)));
  END IF;
  -- Do not reuse onboarding's save operation: that operation can install room
  -- bindings. Staff must not change resources or any other school configuration.
  UPDATE public.academy_workspaces w SET state=jsonb_set(w.state,'{setup}',setup),
    revision=w.revision+1,updated_at=now(),updated_by=p_actor WHERE w.tenant_id=p_tenant;
  saved:=jsonb_build_object('revision',p_revision+1);
  -- Run after the update within this transaction: any failure rolls back both
  -- the workspace and revision, leaving every existing reservation unchanged.
  -- The policy-based checks stay for installations that still have a policy.
  IF (p_values - ARRAY['adminResponsibilityIds','canPerformAdmin','waivesRestBreaks','waivesMealBreaks']) <> '{}'::jsonb AND setup ? 'calendarPolicy' THEN
    FOR target_series IN SELECT DISTINCT s.id FROM public.operational_calendar_series s
      JOIN public.operational_calendar_occurrences o ON o.series_id=s.id AND o.tenant_id=s.tenant_id
      WHERE s.tenant_id=p_tenant AND o.teacher_person_id=p_person AND o.status='confirmed'
    LOOP
      IF EXISTS(SELECT 1 FROM public.operational_calendar_occurrences o
        JOIN LATERAL jsonb_array_elements((setup#>>'{calendarPolicy,0,values,policy}')::jsonb->'series') reviewed ON reviewed->>'series_id'=o.series_id::text
        WHERE o.tenant_id=p_tenant AND o.series_id=target_series AND o.teacher_person_id=p_person AND o.status='confirmed'
        AND NOT (coalesce(nullif(next_teacher#>>'{values,serviceIds}',''),'[]')::jsonb ? (reviewed->>'service_id')))
      THEN RAISE EXCEPTION 'Existing lessons require this teaching qualification'; END IF;
      PERFORM public.validate_operational_reservations(p_tenant,target_series);
    END LOOP;
  END IF;
  RETURN saved;
END;
$$;$create$;
  END IF;
END;
$install$;

REVOKE ALL ON FUNCTION public.save_staff_work_settings(uuid,uuid,text,bigint,uuid,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.save_staff_work_settings(uuid,uuid,text,bigint,uuid,jsonb) TO service_role;
COMMIT;
