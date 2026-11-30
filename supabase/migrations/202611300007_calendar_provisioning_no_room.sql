BEGIN;

-- Allow a series with no room assigned. The location is still required, the
-- teacher and overlap checks still run, and room conflicts ignore empty rooms.
-- No policy is required.
DO $preflight$
BEGIN
  IF to_regprocedure('public.provision_operational_calendar(uuid,uuid,text,uuid,jsonb)') IS NULL THEN
    RAISE EXCEPTION 'Installed calendar provisioning required' USING ERRCODE='55000';
  END IF;
  IF pg_get_functiondef('public.provision_operational_calendar(uuid,uuid,text,uuid,jsonb)'::regprocedure) LIKE '%Allow a series with no room%' THEN
    RAISE EXCEPTION 'No-room provisioning is already installed' USING ERRCODE='55000';
  END IF;
END;
$preflight$;

CREATE OR REPLACE FUNCTION public.provision_operational_calendar(p_tenant uuid,p_actor uuid,p_auth_source text,p_person uuid,p_proposal jsonb)
RETURNS jsonb LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
DECLARE school public.academy_workspaces; enrollment public.enrollments; student public.students;
  person public.people; teacher public.people; calendar_location text; calendar_room text;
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
    EXISTS(SELECT 1 FROM unnest(ARRAY['location_id','service_id']) k WHERE length(trim(p_proposal->>k)) NOT BETWEEN 1 AND 200) OR length(coalesce(p_proposal->>'room_id',''))>200
    THEN RAISE EXCEPTION 'Invalid provisioning proposal'; END IF;
  series:=(p_proposal->>'series_id')::uuid; start_date:=(p_proposal->>'starts_on')::date; end_date:=(p_proposal->>'through_date')::date;
  IF series IS NULL OR end_date<start_date OR end_date>start_date+366 THEN RAISE EXCEPTION 'Bounded provisioning horizon required'; END IF;
  SELECT * INTO school FROM public.academy_workspaces WHERE tenant_id=p_tenant;
  IF NOT FOUND OR school.state#>'{snapshot,data,demoSchool}' IS DISTINCT FROM 'false'::jsonb THEN RAISE EXCEPTION 'Saved live school settings required'; END IF;
  IF school.revision<>(p_proposal->>'settings_revision')::bigint THEN RAISE EXCEPTION 'Stale school settings revision'; END IF;
  setup:=school.state->'setup';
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
  IF coalesce(trim(p_proposal->>'room_id'),'')='' THEN
    SELECT l#>>'{values,name}' INTO calendar_location FROM jsonb_array_elements(setup->'locations') l WHERE l->>'id'=p_proposal->>'location_id';
    calendar_room:='';
    IF calendar_location IS NULL THEN RAISE EXCEPTION 'Room identity requires owner review'; END IF;
  ELSE
    SELECT b.calendar_location,b.calendar_room INTO calendar_location,calendar_room FROM public.operational_resource_bindings b WHERE b.tenant_id=p_tenant AND b.location_id=p_proposal->>'location_id' AND b.room_id=p_proposal->>'room_id';
    IF NOT FOUND THEN RAISE EXCEPTION 'Room identity requires owner review'; END IF;
  END IF;
  INSERT INTO public.operational_calendar_series(id,tenant_id,enrollment_id,student_id,source_subscription_id,source_client_id,source_staff_id,source_evidence,proposal_sha256,timezone,starts_on,through_date)
    VALUES(series,p_tenant,enrollment.id,student.id,source_sub,source_client,source_staff,
      jsonb_build_object('kind','owner_provisioned_existing_enrollment','actor_membership_id',p_actor,'proposal',p_proposal),
      encode(sha256(convert_to(p_proposal::text,'UTF8')),'hex'),zone,start_date,end_date);
  INSERT INTO public.operational_calendar_segments VALUES(series,start_date,(p_proposal->>'weekday')::int,(p_proposal->>'lesson_time')::time,(p_proposal->>'duration_minutes')::int,teacher.id,calendar_location,calendar_room);
  INSERT INTO public.operational_calendar_occurrences(tenant_id,series_id,original_date,wall_start,duration_minutes,teacher_person_id,location,room)
    SELECT p_tenant,series,d::date,d::date+(p_proposal->>'lesson_time')::time,(p_proposal->>'duration_minutes')::int,teacher.id,calendar_location,calendar_room
    FROM generate_series(start_date::timestamp,end_date::timestamp,interval '1 day') d WHERE extract(dow FROM d)::int=(p_proposal->>'weekday')::int;
  IF NOT EXISTS(SELECT 1 FROM public.operational_calendar_occurrences WHERE series_id=series) THEN RAISE EXCEPTION 'Provisioning requires at least one occurrence'; END IF;
  UPDATE public.academy_workspaces SET state=jsonb_set(state,'{setup}',setup),revision=revision+1,updated_by=p_actor,updated_at=now() WHERE tenant_id=p_tenant;
  -- Same exclusive resource semantics as corrections. Never infer shared groups.
  IF EXISTS(SELECT 1 FROM public.operational_calendar_occurrences a JOIN public.operational_calendar_occurrences b ON a.id<>b.id AND a.tenant_id=b.tenant_id JOIN public.operational_calendar_series bs ON bs.id=b.series_id
    WHERE a.series_id=series AND a.status='confirmed' AND b.status='confirmed' AND
      (a.teacher_person_id=b.teacher_person_id OR (a.location=b.location AND a.room<>'' AND a.room=b.room) OR student.id=bs.student_id) AND
      tsrange(a.wall_start,a.wall_start+a.duration_minutes*interval '1 minute','[)') && tsrange(b.wall_start,b.wall_start+b.duration_minutes*interval '1 minute','[)')) THEN RAISE EXCEPTION 'Calendar resource overlap'; END IF;
  result:=public.read_operational_calendar_series(p_tenant,p_actor,p_auth_source,series);
  INSERT INTO public.operational_calendar_provisions(series_id,tenant_id,actor_membership_id,auth_source,reason,proposal,school_revision,after_image)
    VALUES(series,p_tenant,p_actor,p_auth_source,trim(p_proposal->>'reason'),p_proposal,school.revision+1,public.operational_calendar_image(series));
  RETURN jsonb_build_object('series',result,'settings_revision',school.revision+1);
END;
$$;
COMMIT;
