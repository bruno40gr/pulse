BEGIN;

-- UNAPPLIED. No seeds or grants. Bind only within source-verified provisioning;
-- never widen workspace availability or catch/retry a failed validator.
CREATE OR REPLACE FUNCTION public.bind_provisioned_pupil_review(p_tenant uuid,p_series uuid,p_actor uuid,p_auth_source text)
RETURNS void LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
DECLARE s public.operational_calendar_series; r public.operational_pupil_exception_reviews;
BEGIN
  SELECT * INTO s FROM public.operational_calendar_series WHERE tenant_id=p_tenant AND id=p_series;
  SELECT * INTO r FROM public.operational_pupil_exception_reviews WHERE tenant_id=p_tenant AND enrollment_id=s.enrollment_id;
  IF FOUND THEN
    INSERT INTO public.operational_pupil_exception_bindings(tenant_id,series_id,enrollment_id,review_revision,school_revision,approval,actor_membership_id,auth_source)
      VALUES(p_tenant,p_series,s.enrollment_id,r.revision,r.school_revision,r.approval,p_actor,p_auth_source);
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.matches_bound_pupil_review(p_tenant uuid,p_series uuid,p_occurrence uuid,p_service text,p_location text,p_room text)
RETURNS boolean LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
DECLARE b public.operational_pupil_exception_bindings; r public.operational_pupil_exception_reviews;
  s public.operational_calendar_series; o public.operational_calendar_occurrences;
  e public.enrollments; pupil public.students; client public.people; teacher public.people;
  a jsonb; setup jsonb; current_revision bigint; work jsonb;
BEGIN
  SELECT * INTO b FROM public.operational_pupil_exception_bindings WHERE tenant_id=p_tenant AND series_id=p_series;
  IF NOT FOUND THEN RETURN false; END IF;
  SELECT * INTO r FROM public.operational_pupil_exception_reviews WHERE tenant_id=p_tenant AND enrollment_id=b.enrollment_id;
  SELECT * INTO s FROM public.operational_calendar_series WHERE tenant_id=p_tenant AND id=p_series;
  SELECT * INTO o FROM public.operational_calendar_occurrences WHERE tenant_id=p_tenant AND series_id=p_series AND id=p_occurrence;
  SELECT * INTO e FROM public.enrollments WHERE tenant_id=p_tenant AND id=s.enrollment_id;
  SELECT * INTO pupil FROM public.students WHERE tenant_id=p_tenant AND id=e.student_id;
  SELECT * INTO client FROM public.people WHERE tenant_id=p_tenant AND id=pupil.person_id;
  SELECT * INTO teacher FROM public.people WHERE tenant_id=p_tenant AND id=o.teacher_person_id;
  SELECT revision,state->'setup' INTO current_revision,setup FROM public.academy_workspaces WHERE tenant_id=p_tenant AND state#>'{snapshot,data,demoSchool}'='false'::jsonb;
  a:=b.approval;
  IF r.approval IS DISTINCT FROM a OR r.revision IS DISTINCT FROM b.review_revision
    OR r.school_revision IS DISTINCT FROM b.school_revision OR current_revision IS DISTINCT FROM b.school_revision+1
    OR a->'revoked' IS DISTINCT FROM 'false'::jsonb OR a->>'revision' IS DISTINCT FROM b.review_revision::text
    OR e.id IS NULL OR pupil.id IS NULL OR client.id IS NULL OR teacher.id IS NULL OR o.id IS NULL
    OR e.status IS DISTINCT FROM 'active' OR e.custom_fields->>'status' IS DISTINCT FROM 'active'
    OR to_jsonb(e)->>'service_type' IS DISTINCT FROM 'private'
    OR coalesce(e.custom_fields->>'lesson_format','private')<>'private' OR coalesce(e.custom_fields->>'format','private')<>'private'
    OR lower(concat_ws(' ',to_jsonb(e)->>'plan_name',to_jsonb(e)->>'session_name',e.custom_fields->>'plan_name',e.custom_fields->>'session_name',e.custom_fields->>'service_type',e.custom_fields->>'instrument')) ~ '(rehears|room rental|room booking|studio rental|studio booking|booking|band|group|semi.private)'
    OR a->>'tenant_id' IS DISTINCT FROM p_tenant::text OR a->>'enrollment_id' IS DISTINCT FROM e.id::text
    OR b.enrollment_id IS DISTINCT FROM e.id OR s.student_id IS DISTINCT FROM pupil.id
    OR a->>'student_id' IS DISTINCT FROM pupil.id::text
    OR a->>'teacher_person_id' IS DISTINCT FROM o.teacher_person_id::text
    OR to_jsonb(e)->>'instructor_person_id' IS DISTINCT FROM teacher.id::text
    OR a->>'source_subscription_id' IS DISTINCT FROM e.custom_fields->>'subscription_id'
    OR a->>'source_subscription_id' IS DISTINCT FROM s.source_subscription_id
    OR a->>'source_client_id' IS DISTINCT FROM e.custom_fields->>'source_client_id'
    OR a->>'source_client_id' IS DISTINCT FROM s.source_client_id
    OR a->>'source_client_id' IS DISTINCT FROM client.custom_fields->>'external_id'
    OR a->>'source_staff_id' IS DISTINCT FROM e.custom_fields->>'source_staff_id'
    OR a->>'source_staff_id' IS DISTINCT FROM s.source_staff_id
    OR a->>'source_staff_id' IS DISTINCT FROM teacher.custom_fields->>'external_id'
    OR lower(coalesce(teacher.custom_fields->>'staff_status','active')) IN ('sunset','inactive','ended','archived')
    OR (SELECT count(*) FROM public.instructors WHERE tenant_id=p_tenant AND person_id=teacher.id)<>1
    OR (SELECT count(*) FROM public.enrollments WHERE tenant_id=p_tenant AND custom_fields->>'subscription_id'=s.source_subscription_id)<>1
    OR (SELECT count(*) FROM public.people WHERE tenant_id=p_tenant AND custom_fields->>'external_id'=s.source_client_id)<>1
    OR (SELECT count(*) FROM public.people WHERE tenant_id=p_tenant AND custom_fields->>'external_id'=s.source_staff_id)<>1
    OR a->>'timezone' IS DISTINCT FROM s.timezone OR s.timezone IS DISTINCT FROM setup#>>'{school,0,values,timezone}'
    OR a->>'service_id' IS DISTINCT FROM p_service OR a->>'location_id' IS DISTINCT FROM p_location OR a->>'room_id' IS DISTINCT FROM p_room
    OR a->>'weekday' IS DISTINCT FROM extract(dow FROM o.wall_start)::int::text
    OR a->>'lesson_time' IS DISTINCT FROM to_char(o.wall_start,'HH24:MI:SS')
    OR a->>'duration_minutes' IS DISTINCT FROM o.duration_minutes::text
    OR o.wall_start::date NOT BETWEEN (a->>'effective_from')::date AND (a->>'through_date')::date
    THEN RETURN false; END IF;
  SELECT t INTO work FROM jsonb_array_elements(setup->'teachers') t WHERE t->>'id'=teacher.id::text;
  RETURN coalesce(coalesce(nullif(work#>>'{values,serviceIds}',''),'[]')::jsonb ? p_service,false);
END;
$$;

-- Guarded surgical replacements preserve all other installed checks and the
-- Admin wrapper. Abort atomically on unexpected predecessor definitions rather
-- than replacing a different writer/validator or silently skipping a patch.
DO $$
DECLARE definition text; needle text; replacement text;
BEGIN
  definition:=pg_get_functiondef('public.provision_operational_calendar_before_pupil_binding(uuid,uuid,text,uuid,jsonb)'::regprocedure);
  -- Hosted predecessor uses one-space indentation; local source uses two.
  -- Match the exact statement boundary, not leading whitespace. Keep the
  -- single-match guard: missing/duplicated or changed statements still abort.
  needle:='INSERT INTO public.operational_calendar_segments VALUES(series,start_date,';
  IF (length(definition)-length(replace(definition,needle,'')))/length(needle)<>1 THEN RAISE EXCEPTION 'Unexpected provisioning binding boundary'; END IF;
  replacement:=E'  PERFORM public.bind_provisioned_pupil_review(p_tenant,series,p_actor,p_auth_source);\n'||needle;
  EXECUTE replace(definition,needle,replacement);

  definition:=pg_get_functiondef('public.provision_operational_calendar(uuid,uuid,text,uuid,jsonb)'::regprocedure);
  needle:=E'    INSERT INTO public.operational_pupil_exception_bindings(tenant_id,series_id,enrollment_id,review_revision,school_revision,approval,actor_membership_id,auth_source)\n      VALUES(p_tenant,(p_proposal->>''series_id'')::uuid,review.enrollment_id,review.revision,review.school_revision,a,p_actor,p_auth_source);';
  IF (length(definition)-length(replace(definition,needle,'')))/length(needle)<>1 THEN RAISE EXCEPTION 'Unexpected post-validation binding'; END IF;
  EXECUTE replace(definition,needle,'    -- Binding now occurs inside the original writer, before validation.');

  definition:=pg_get_functiondef('public.validate_operational_reservations_before_admin(uuid,uuid)'::regprocedure);
  needle:='THEN RAISE EXCEPTION ''Outside teacher availability''; END IF;';
  IF (length(definition)-length(replace(definition,needle,'')))/length(needle)<>1 THEN RAISE EXCEPTION 'Unexpected availability predicate'; END IF;
  replacement:='AND (overrides<>0 OR NOT public.matches_bound_pupil_review(p_tenant,p_series,o.id,service,binding.location_id,binding.room_id)) '||needle;
  -- Parenthesize the entire old containment predicate, not just its final OR.
  IF (length(definition)-length(replace(definition,'IF jsonb_typeof(blocks) IS DISTINCT FROM ''array'' OR NOT EXISTS(','')))/length('IF jsonb_typeof(blocks) IS DISTINCT FROM ''array'' OR NOT EXISTS(')<>1 THEN RAISE EXCEPTION 'Unexpected availability containment'; END IF;
  definition:=replace(definition,'IF jsonb_typeof(blocks) IS DISTINCT FROM ''array'' OR NOT EXISTS(', 'IF (jsonb_typeof(blocks) IS DISTINCT FROM ''array'' OR NOT EXISTS(');
  replacement:=') '||replacement;
  EXECUTE replace(definition,needle,replacement);
END;
$$;
REVOKE ALL ON FUNCTION public.bind_provisioned_pupil_review(uuid,uuid,uuid,text),public.matches_bound_pupil_review(uuid,uuid,uuid,text,text,text) FROM PUBLIC,anon,authenticated,service_role;
COMMIT;