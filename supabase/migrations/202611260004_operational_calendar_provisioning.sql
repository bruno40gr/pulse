BEGIN;

-- Unapplied, owner-only provisioning for an EXISTING source-verified private
-- enrollment. No enrollment, identity, billing or sample records are created.
CREATE TABLE public.operational_calendar_provisions (
  series_id uuid PRIMARY KEY REFERENCES public.operational_calendar_series(id),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id),
  actor_membership_id uuid NOT NULL REFERENCES public.tenant_memberships(id),
  auth_source text NOT NULL CHECK (auth_source IN ('supabase','legacy')),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  reason text NOT NULL,
  proposal jsonb NOT NULL,
  school_revision bigint NOT NULL,
  after_image jsonb NOT NULL
);
ALTER TABLE public.operational_calendar_provisions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.operational_calendar_provisions FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.provision_operational_calendar(p_tenant uuid,p_actor uuid,p_auth_source text,p_person uuid,p_proposal jsonb)
RETURNS jsonb LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
DECLARE school public.academy_workspaces; enrollment public.enrollments; student public.students;
  person public.people; teacher public.people; binding public.operational_resource_bindings;
  series uuid; start_date date; end_date date; zone text; policy jsonb; setup jsonb; result jsonb;
  source_sub text; source_client text; source_staff text;
BEGIN
  IF current_setting('transaction_isolation')<>'read committed' THEN RAISE EXCEPTION 'Calendar provisioning requires read committed isolation'; END IF;
  LOCK TABLE public.operational_calendar_series,public.operational_calendar_segments,public.operational_calendar_occurrences,public.operational_calendar_changes IN SHARE ROW EXCLUSIVE MODE;
  LOCK TABLE public.tenant_memberships,public.roles,public.enrollments,public.students,public.people,public.instructors IN SHARE MODE;
  PERFORM public.operational_onboarding_owner(p_tenant,p_actor,p_auth_source);
  LOCK TABLE public.academy_workspaces IN SHARE ROW EXCLUSIVE MODE;
  LOCK TABLE public.operational_resource_bindings IN SHARE MODE;
  IF jsonb_typeof(p_proposal) IS DISTINCT FROM 'object' OR
    (SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(p_proposal) k) IS DISTINCT FROM
      ARRAY['duration_minutes','enrollment_id','lesson_time','location_id','reason','required_people','room_id','series_id','service_id','settings_revision','starts_on','teacher_person_id','through_date','weekday']::text[] OR
    octet_length(p_proposal::text)>16000 THEN RAISE EXCEPTION 'Invalid provisioning proposal'; END IF;
  IF EXISTS(SELECT 1 FROM jsonb_each(p_proposal) x WHERE x.key NOT IN ('duration_minutes','required_people','settings_revision','weekday') AND jsonb_typeof(x.value)<>'string') OR
    EXISTS(SELECT 1 FROM jsonb_each(p_proposal) x WHERE x.key IN ('duration_minutes','required_people','settings_revision','weekday') AND jsonb_typeof(x.value)<>'number') OR
    coalesce(p_proposal->>'settings_revision','') !~ '^[0-9]{1,15}$' OR
    coalesce(p_proposal->>'duration_minutes','') !~ '^[0-9]{1,3}$' OR (p_proposal->>'duration_minutes')::int NOT BETWEEN 1 AND 720 OR
    coalesce(p_proposal->>'required_people','') !~ '^[0-9]{1,6}$' OR (p_proposal->>'required_people')::int<2 OR
    coalesce(p_proposal->>'weekday','') !~ '^[0-6]$' OR
    coalesce(p_proposal->>'lesson_time','') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]:00$' OR
    coalesce(p_proposal->>'starts_on','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' OR
    coalesce(p_proposal->>'through_date','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' OR
    length(trim(p_proposal->>'reason')) NOT BETWEEN 1 AND 2000 OR
    EXISTS(SELECT 1 FROM unnest(ARRAY['location_id','room_id','service_id']) k WHERE length(trim(p_proposal->>k)) NOT BETWEEN 1 AND 200)
    THEN RAISE EXCEPTION 'Invalid provisioning proposal'; END IF;
  series:=(p_proposal->>'series_id')::uuid; start_date:=(p_proposal->>'starts_on')::date; end_date:=(p_proposal->>'through_date')::date;
  IF series IS NULL OR end_date<start_date OR end_date>start_date+366 THEN RAISE EXCEPTION 'Bounded provisioning horizon required'; END IF;
  SELECT * INTO school FROM public.academy_workspaces WHERE tenant_id=p_tenant;
  IF NOT FOUND OR school.state#>'{snapshot,data,demoSchool}' IS DISTINCT FROM 'false'::jsonb THEN RAISE EXCEPTION 'Saved live school settings required'; END IF;
  IF school.revision<>(p_proposal->>'settings_revision')::bigint THEN RAISE EXCEPTION 'Stale school settings revision'; END IF;
  setup:=school.state->'setup'; PERFORM public.validate_operational_setup(p_tenant,setup);
  zone:=setup#>>'{school,0,values,timezone}';
  SELECT * INTO enrollment FROM public.enrollments WHERE id=(p_proposal->>'enrollment_id')::uuid AND tenant_id=p_tenant;
  IF NOT FOUND OR enrollment.status IS DISTINCT FROM 'active' OR enrollment.custom_fields->>'status' IS DISTINCT FROM 'active' OR
    to_jsonb(enrollment)->>'service_type' IS DISTINCT FROM 'private' OR
    lower(concat_ws(' ',to_jsonb(enrollment)->>'plan_name',to_jsonb(enrollment)->>'session_name',enrollment.custom_fields->>'plan_name',enrollment.custom_fields->>'session_name',enrollment.custom_fields->>'service_type',enrollment.custom_fields->>'instrument')) ~ '(rehears|room rental|room booking|studio rental|studio booking|booking|band|group|semi.private)'
    THEN RAISE EXCEPTION 'Active private enrollment required'; END IF;
  SELECT * INTO student FROM public.students WHERE id=enrollment.student_id AND tenant_id=p_tenant AND person_id=p_person;
  IF NOT FOUND THEN RAISE EXCEPTION 'Enrollment student ownership requires review'; END IF;
  SELECT * INTO person FROM public.people WHERE id=p_person AND tenant_id=p_tenant;
  source_sub:=nullif(trim(enrollment.custom_fields->>'subscription_id'),'');
  source_client:=nullif(trim(enrollment.custom_fields->>'source_client_id'),'');
  source_staff:=nullif(trim(enrollment.custom_fields->>'source_staff_id'),'');
  IF source_sub IS NULL OR source_client IS NULL OR source_staff IS NULL OR person.custom_fields->>'external_id' IS DISTINCT FROM source_client OR
    (SELECT count(*) FROM public.enrollments WHERE tenant_id=p_tenant AND custom_fields->>'subscription_id'=source_sub)<>1 OR
    (SELECT count(*) FROM public.people WHERE tenant_id=p_tenant AND custom_fields->>'external_id'=source_client)<>1
    THEN RAISE EXCEPTION 'Source ownership requires review'; END IF;
  SELECT * INTO teacher FROM public.people WHERE id=(p_proposal->>'teacher_person_id')::uuid AND tenant_id=p_tenant;
  IF NOT FOUND OR to_jsonb(enrollment)->>'instructor_person_id' IS DISTINCT FROM teacher.id::text OR
    teacher.custom_fields->>'external_id' IS DISTINCT FROM source_staff OR
    lower(coalesce(teacher.custom_fields->>'staff_status','active')) IN ('sunset','inactive','ended','archived') OR
    (SELECT count(*) FROM public.instructors WHERE tenant_id=p_tenant AND person_id=teacher.id)<>1 OR
    (SELECT count(*) FROM public.people WHERE tenant_id=p_tenant AND custom_fields->>'external_id'=source_staff)<>1
    THEN RAISE EXCEPTION 'Assigned instructor source ownership requires review'; END IF;
  IF EXISTS(SELECT 1 FROM public.operational_calendar_series WHERE id=series OR (tenant_id=p_tenant AND (enrollment_id=enrollment.id OR source_subscription_id=source_sub))) THEN RAISE EXCEPTION 'Schedule already provisioned'; END IF;
  IF (SELECT count(*) FROM public.operational_calendar_series WHERE tenant_id=p_tenant)>=500 THEN RAISE EXCEPTION 'Calendar scope exceeds review limit'; END IF;
  IF EXISTS(SELECT 1 FROM public.operational_calendar_series WHERE tenant_id=p_tenant AND timezone<>zone) THEN RAISE EXCEPTION 'Mixed school timezones require review'; END IF;
  SELECT * INTO binding FROM public.operational_resource_bindings WHERE tenant_id=p_tenant AND location_id=p_proposal->>'location_id' AND room_id=p_proposal->>'room_id';
  IF NOT FOUND THEN RAISE EXCEPTION 'Room identity requires owner review'; END IF;
  INSERT INTO public.operational_calendar_series(id,tenant_id,enrollment_id,student_id,source_subscription_id,source_client_id,source_staff_id,source_evidence,proposal_sha256,timezone,starts_on,through_date)
    VALUES(series,p_tenant,enrollment.id,student.id,source_sub,source_client,source_staff,
      jsonb_build_object('kind','owner_provisioned_existing_enrollment','actor_membership_id',p_actor,'proposal',p_proposal),
      encode(sha256(convert_to(p_proposal::text,'UTF8')),'hex'),zone,start_date,end_date);
  INSERT INTO public.operational_calendar_segments VALUES(series,start_date,(p_proposal->>'weekday')::int,(p_proposal->>'lesson_time')::time,(p_proposal->>'duration_minutes')::int,teacher.id,binding.calendar_location,binding.calendar_room);
  INSERT INTO public.operational_calendar_occurrences(tenant_id,series_id,original_date,wall_start,duration_minutes,teacher_person_id,location,room)
    SELECT p_tenant,series,d::date,d::date+(p_proposal->>'lesson_time')::time,(p_proposal->>'duration_minutes')::int,teacher.id,binding.calendar_location,binding.calendar_room
    FROM generate_series(start_date::timestamp,end_date::timestamp,interval '1 day') d WHERE extract(dow FROM d)::int=(p_proposal->>'weekday')::int;
  IF NOT EXISTS(SELECT 1 FROM public.operational_calendar_occurrences WHERE series_id=series) THEN RAISE EXCEPTION 'Provisioning requires at least one occurrence'; END IF;
  policy:=(setup#>>'{calendarPolicy,0,values,policy}')::jsonb;
  policy:=jsonb_set(policy,'{series}',(policy->'series') || jsonb_build_array(jsonb_build_object('series_id',series,'service_id',p_proposal->>'service_id','required_people',(p_proposal->>'required_people')::int)));
  setup:=jsonb_set(setup,'{calendarPolicy,0,values,policy}',to_jsonb(policy::text));
  UPDATE public.academy_workspaces SET state=jsonb_set(state,'{setup}',setup),revision=revision+1,updated_by=p_actor,updated_at=now() WHERE tenant_id=p_tenant;
  PERFORM public.validate_operational_reservations(p_tenant,series);
  -- Same exclusive resource semantics as corrections. Never infer shared groups.
  IF EXISTS(SELECT 1 FROM public.operational_calendar_occurrences a JOIN public.operational_calendar_occurrences b ON a.id<>b.id AND a.tenant_id=b.tenant_id JOIN public.operational_calendar_series bs ON bs.id=b.series_id
    WHERE a.series_id=series AND a.status='confirmed' AND b.status='confirmed' AND
      (a.teacher_person_id=b.teacher_person_id OR (a.location=b.location AND a.room=b.room) OR student.id=bs.student_id) AND
      tsrange(a.wall_start,a.wall_start+a.duration_minutes*interval '1 minute','[)') && tsrange(b.wall_start,b.wall_start+b.duration_minutes*interval '1 minute','[)')) THEN RAISE EXCEPTION 'Calendar resource overlap'; END IF;
  result:=public.read_operational_calendar_series(p_tenant,p_actor,p_auth_source,series);
  INSERT INTO public.operational_calendar_provisions(series_id,tenant_id,actor_membership_id,auth_source,reason,proposal,school_revision,after_image)
    VALUES(series,p_tenant,p_actor,p_auth_source,trim(p_proposal->>'reason'),p_proposal,school.revision+1,public.operational_calendar_image(series));
  RETURN jsonb_build_object('series',result,'settings_revision',school.revision+1);
END;
$$;

CREATE FUNCTION public.preview_operational_calendar_provision(p_tenant uuid,p_actor uuid,p_auth_source text,p_person uuid,p_proposal jsonb)
RETURNS jsonb LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
DECLARE result jsonb; basis jsonb; occurrences jsonb;
BEGIN
  IF current_setting('transaction_isolation')<>'read committed' THEN RAISE EXCEPTION 'Calendar provisioning requires read committed isolation'; END IF;
  LOCK TABLE public.operational_calendar_series,public.operational_calendar_segments,public.operational_calendar_occurrences,public.operational_calendar_changes IN SHARE ROW EXCLUSIVE MODE;
  LOCK TABLE public.tenant_memberships,public.roles,public.enrollments,public.students,public.people,public.instructors IN SHARE MODE;
  PERFORM public.operational_onboarding_owner(p_tenant,p_actor,p_auth_source);
  LOCK TABLE public.academy_workspaces IN SHARE ROW EXCLUSIVE MODE;
  LOCK TABLE public.operational_resource_bindings IN SHARE MODE;
  SELECT jsonb_build_object('school',to_jsonb(w),'enrollment',(SELECT to_jsonb(e) FROM public.enrollments e WHERE e.id=(p_proposal->>'enrollment_id')::uuid AND e.tenant_id=p_tenant),
    'person',(SELECT to_jsonb(p) FROM public.people p WHERE p.id=p_person AND p.tenant_id=p_tenant),
    'teacher',(SELECT to_jsonb(p) FROM public.people p WHERE p.id=(p_proposal->>'teacher_person_id')::uuid AND p.tenant_id=p_tenant)) INTO basis FROM public.academy_workspaces w WHERE tenant_id=p_tenant;
  BEGIN
    result:=public.provision_operational_calendar(p_tenant,p_actor,p_auth_source,p_person,p_proposal);
    SELECT jsonb_agg(x-'id' ORDER BY x->>'original_date') INTO occurrences FROM jsonb_array_elements(result#>'{series,occurrences}') x;
    result:=jsonb_set(result,'{series,occurrences}',occurrences);
    result:=result || jsonb_build_object('version',1,'fingerprint',encode(sha256(convert_to(jsonb_build_object('basis',basis,'result',result,'proposal',p_proposal)::text,'UTF8')),'hex'));
    RAISE EXCEPTION USING ERRCODE='P0P01',MESSAGE='Rollback provisioning preview';
  EXCEPTION WHEN SQLSTATE 'P0P01' THEN NULL;
  END;
  RETURN result;
END;
$$;

CREATE FUNCTION public.operational_calendar_provision_gateway(p_tenant uuid,p_actor uuid,p_auth_source text,p_person uuid,p_action text,p_proposal jsonb,p_preview_fingerprint text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE preview jsonb;
BEGIN
  IF p_action IS NULL OR p_action NOT IN ('preview','apply') THEN RAISE EXCEPTION 'Explicit provisioning action required'; END IF;
  preview:=public.preview_operational_calendar_provision(p_tenant,p_actor,p_auth_source,p_person,p_proposal);
  IF p_action='preview' THEN RETURN preview; END IF;
  IF p_preview_fingerprint IS NULL OR p_preview_fingerprint IS DISTINCT FROM preview->>'fingerprint' THEN RAISE EXCEPTION 'Provisioning preview changed; review again'; END IF;
  RETURN public.provision_operational_calendar(p_tenant,p_actor,p_auth_source,p_person,p_proposal);
END;
$$;
REVOKE ALL ON FUNCTION public.provision_operational_calendar(uuid,uuid,text,uuid,jsonb),public.preview_operational_calendar_provision(uuid,uuid,text,uuid,jsonb),public.operational_calendar_provision_gateway(uuid,uuid,text,uuid,text,jsonb,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.operational_calendar_provision_gateway(uuid,uuid,text,uuid,text,jsonb,text) TO service_role;
COMMIT;