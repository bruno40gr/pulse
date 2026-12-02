BEGIN;

-- Native group enrollment creates one shared calendar series and a roster.
-- The private path remains behind a renamed helper; the public wrapper dispatches.
ALTER FUNCTION public.create_native_enrollment(uuid, uuid, text, jsonb) RENAME TO create_native_private_enrollment;

CREATE OR REPLACE FUNCTION public.create_native_group_enrollment(
  p_tenant uuid, p_actor uuid, p_auth_source text, p_proposal jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  school public.academy_workspaces; setup jsonb; zone text; operation uuid;
  contact uuid; account uuid; person uuid; student uuid; ids jsonb := '{}'; student_ids jsonb := '{}';
  value jsonb; lesson jsonb; service jsonb; teacher jsonb; binding public.operational_resource_bindings;
  enrollment uuid; series uuid; starts date; through_date date; answer jsonb; results jsonb := '[]'; name text;
  group_service text; group_teacher uuid; group_location text; group_room text; group_time text;
  group_duration integer; group_starts date; group_through date; group_level text; group_frequency text;
  member_ids uuid[] := ARRAY[]::uuid[]; member_student_ids uuid[] := ARRAY[]::uuid[]; member_count integer := 0;
  capacity integer; calendar_location text; calendar_room text;
BEGIN
  IF current_setting('transaction_isolation') <> 'read committed' THEN RAISE EXCEPTION 'Enrollment requires read committed isolation'; END IF;
  LOCK TABLE public.operational_calendar_series, public.operational_calendar_segments, public.operational_calendar_occurrences, public.operational_calendar_changes IN SHARE ROW EXCLUSIVE MODE;
  LOCK TABLE public.tenant_memberships, public.roles, public.enrollments, public.students, public.people, public.instructors IN SHARE ROW EXCLUSIVE MODE;
  PERFORM public.operational_onboarding_owner(p_tenant, p_actor, p_auth_source);
  LOCK TABLE public.academy_workspaces IN SHARE ROW EXCLUSIVE MODE;
  LOCK TABLE public.operational_resource_bindings IN SHARE MODE;
  LOCK TABLE public.accounts, public.account_holders, public.student_accounts, public.native_enrollment_operations, public.native_enrollment_identities IN SHARE ROW EXCLUSIVE MODE;
  IF jsonb_typeof(p_proposal) IS DISTINCT FROM 'object' OR octet_length(p_proposal::text) > 60000 OR
    (SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(p_proposal) k) IS DISTINCT FROM ARRAY['contact','lessons','operation_id','settings_revision','students']::text[] OR
    jsonb_typeof(p_proposal->'settings_revision') IS DISTINCT FROM 'number' OR coalesce(p_proposal->>'settings_revision','') !~ '^[0-9]{1,15}$' OR
    jsonb_typeof(p_proposal->'students') IS DISTINCT FROM 'array' OR jsonb_array_length(p_proposal->'students') NOT BETWEEN 1 AND 30 OR
    jsonb_typeof(p_proposal->'lessons') IS DISTINCT FROM 'array' OR jsonb_array_length(p_proposal->'lessons') NOT BETWEEN 1 AND 30 OR
    coalesce(p_proposal->>'operation_id','') !~ '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$'
  THEN RAISE EXCEPTION 'Invalid native group enrollment proposal'; END IF;
  operation := (p_proposal->>'operation_id')::uuid;
  IF EXISTS (SELECT 1 FROM public.native_enrollment_operations WHERE tenant_id=p_tenant AND operation_id=operation) THEN RAISE EXCEPTION 'Enrollment operation already saved; reconcile result'; END IF;
  SELECT * INTO school FROM public.academy_workspaces WHERE tenant_id=p_tenant;
  IF NOT FOUND OR school.state#>'{snapshot,data,demoSchool}' IS DISTINCT FROM 'false'::jsonb THEN RAISE EXCEPTION 'Saved live school settings required'; END IF;
  IF school.revision <> (p_proposal->>'settings_revision')::bigint THEN RAISE EXCEPTION 'Stale school settings revision'; END IF;
  setup := school.state->'setup'; PERFORM public.validate_operational_setup(p_tenant, setup);
  zone := setup#>>'{school,0,values,timezone}';
  IF (SELECT count(*) FROM public.operational_calendar_series WHERE tenant_id=p_tenant) + 1 > 500 THEN RAISE EXCEPTION 'Calendar scope exceeds review limit'; END IF;
  IF EXISTS (SELECT 1 FROM public.operational_calendar_series WHERE tenant_id=p_tenant AND timezone<>zone) THEN RAISE EXCEPTION 'Mixed school timezones require review'; END IF;
  IF coalesce(trim(p_proposal#>>'{contact,email}'),'') = '' AND coalesce(trim(p_proposal#>>'{contact,phone}'),'') = '' THEN RAISE EXCEPTION 'Account holder contact details required'; END IF;
  IF p_proposal#>>'{contact,id}' LIKE 'account:%' THEN
    account := substring(p_proposal#>>'{contact,id}' from 9)::uuid;
    IF NOT EXISTS (SELECT 1 FROM public.accounts WHERE tenant_id=p_tenant AND id=account) THEN RAISE EXCEPTION 'Account payer requires an existing school account'; END IF;
    contact := NULL;
  ELSE contact := public.native_enrollment_person(p_tenant, p_proposal->'contact'); END IF;
  IF (SELECT count(*) FROM public.account_holders h JOIN public.accounts a ON a.id=h.account_id AND a.tenant_id=h.tenant_id WHERE h.tenant_id=p_tenant AND h.person_id=contact) > 1 THEN RAISE EXCEPTION 'Account selection requires review'; END IF;
  IF account IS NULL THEN SELECT h.account_id INTO account FROM public.account_holders h JOIN public.accounts a ON a.id=h.account_id AND a.tenant_id=h.tenant_id WHERE h.tenant_id=p_tenant AND h.person_id=contact; END IF;
  IF account IS NULL THEN
    INSERT INTO public.accounts(tenant_id,name,email,phone) VALUES(p_tenant,trim(concat_ws(' ',p_proposal#>>'{contact,firstName}',p_proposal#>>'{contact,lastName}')),nullif(p_proposal#>>'{contact,email}',''),nullif(p_proposal#>>'{contact,phone}','')) RETURNING id INTO account;
    INSERT INTO public.account_holders(tenant_id,account_id,person_id,relationship,is_primary) VALUES(p_tenant,account,contact,'Account holder',true);
  END IF;
  FOR value IN SELECT * FROM jsonb_array_elements(p_proposal->'students') LOOP
    IF ids ? (value->>'id') THEN RAISE EXCEPTION 'Duplicate student'; END IF;
    IF value->>'id' = p_proposal#>>'{contact,id}' THEN
      IF value IS DISTINCT FROM p_proposal->'contact' THEN RAISE EXCEPTION 'Contact and student details differ'; END IF;
      person := contact;
    ELSE person := public.native_enrollment_person(p_tenant, value); END IF;
    IF EXISTS (SELECT 1 FROM public.instructors WHERE tenant_id=p_tenant AND person_id=person) THEN RAISE EXCEPTION 'Staff learner enrollment requires separate review'; END IF;
    IF (SELECT count(*) FROM public.students WHERE tenant_id=p_tenant AND person_id=person) > 1 THEN RAISE EXCEPTION 'Student identity ambiguous'; END IF;
    SELECT id INTO student FROM public.students WHERE tenant_id=p_tenant AND person_id=person AND account_id=account;
    IF student IS NULL AND EXISTS (SELECT 1 FROM public.students WHERE tenant_id=p_tenant AND person_id=person) THEN RAISE EXCEPTION 'Student account does not match selected holder'; END IF;
    IF student IS NULL THEN
      INSERT INTO public.students(tenant_id,person_id,account_id,client_status) VALUES(p_tenant,person,account,'active') RETURNING id INTO student;
      INSERT INTO public.student_accounts(student_id,account_id,relationship,is_primary) VALUES(student,account,CASE WHEN person=contact THEN 'Self' ELSE 'Dependent' END,true);
    END IF;
    ids := ids || jsonb_build_object(value->>'id',person); student_ids := student_ids || jsonb_build_object(value->>'id',student);
  END LOOP;
  FOR lesson IN SELECT * FROM jsonb_array_elements(p_proposal->'lessons') LOOP
    IF jsonb_typeof(lesson) IS DISTINCT FROM 'object' OR
      (SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(lesson) k) IS DISTINCT FROM ARRAY['duration_minutes','enrollment_id','format','frequency','lesson_time','level_id','location_id','room_id','series_id','service_id','starts_on','student_key','teacher_person_id','through_date']::text[] OR
      EXISTS (SELECT 1 FROM jsonb_each(lesson) x WHERE x.key<>'duration_minutes' AND jsonb_typeof(x.value)<>'string') OR
      jsonb_typeof(lesson->'duration_minutes') IS DISTINCT FROM 'number' OR coalesce(lesson->>'duration_minutes','') !~ '^[0-9]{1,3}$' OR
      (lesson->>'duration_minutes')::int NOT BETWEEN 5 AND 480 OR lesson->>'format' IS DISTINCT FROM 'group' OR nullif(trim(lesson->>'level_id'),'') IS NULL OR
      lesson->>'frequency' NOT IN ('Monthly subscription','À-la-carte') OR NOT (ids ? (lesson->>'student_key')) OR
      coalesce(lesson->>'lesson_time','') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]:00$' OR
      coalesce(lesson->>'starts_on','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' OR coalesce(lesson->>'through_date','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
    THEN RAISE EXCEPTION 'Invalid native group lesson proposal'; END IF;
    enrollment := (lesson->>'enrollment_id')::uuid; series := (lesson->>'series_id')::uuid;
    person := (ids->>(lesson->>'student_key'))::uuid; student := (student_ids->>(lesson->>'student_key'))::uuid;
    starts := (lesson->>'starts_on')::date; through_date := (lesson->>'through_date')::date;
    IF enrollment IS NULL OR series IS NULL OR starts < (current_timestamp AT TIME ZONE zone)::date OR through_date < starts OR through_date > starts + 366 OR (lesson->>'frequency'='À-la-carte' AND starts<>through_date) THEN RAISE EXCEPTION 'Invalid native group enrollment horizon'; END IF;
    IF member_count >= 30 THEN RAISE EXCEPTION 'Group class exceeds roster limit'; END IF;
    SELECT x INTO service FROM jsonb_array_elements(setup->'services') x WHERE x->>'id'=lesson->>'service_id';
    IF service IS NULL OR coalesce(service#>>'{values,bookingKind}','lesson')<>'lesson' OR NOT (coalesce(nullif(service#>>'{values,formats}',''),'[]')::jsonb ? 'group') OR NOT (coalesce(nullif(service#>>'{values,levelIds}',''),'[]')::jsonb ? (lesson->>'level_id')) OR nullif(trim(setup#>>ARRAY['school','0','values',lesson->>'level_id']),'') IS NULL OR NOT EXISTS (SELECT 1 FROM unnest(string_to_array(service#>>'{values,durations}',',')) d WHERE trim(d)=(lesson->>'duration_minutes')) OR nullif(trim(service#>>'{values,name}'),'') IS NULL THEN RAISE EXCEPTION 'Verified group service and duration required'; END IF;
    SELECT x INTO teacher FROM jsonb_array_elements(setup->'teachers') x WHERE x->>'id'=lesson->>'teacher_person_id';
    IF teacher IS NULL OR NOT (coalesce(nullif(teacher#>>'{values,serviceIds}',''),'[]')::jsonb ? (lesson->>'service_id')) OR (SELECT count(*) FROM public.instructors i JOIN public.people p ON p.id=i.person_id AND p.tenant_id=i.tenant_id WHERE i.tenant_id=p_tenant AND p.id=(lesson->>'teacher_person_id')::uuid AND lower(coalesce(p.custom_fields->>'staff_status','active')) NOT IN ('sunset','inactive','ended','archived')) <> 1 THEN RAISE EXCEPTION 'Instructor service qualification requires review'; END IF;
    IF nullif(trim(lesson->>'room_id'),'') IS NULL THEN RAISE EXCEPTION 'Group sessions require a room'; END IF;
    SELECT * INTO binding FROM public.operational_resource_bindings WHERE tenant_id=p_tenant AND location_id=lesson->>'location_id' AND room_id=lesson->>'room_id';
    IF NOT FOUND THEN RAISE EXCEPTION 'Room identity requires owner review'; END IF;
    name := service#>>'{values,name}';
    IF group_service IS NULL THEN
      group_service := lesson->>'service_id'; group_teacher := (lesson->>'teacher_person_id')::uuid; group_location := lesson->>'location_id'; group_room := lesson->>'room_id';
      group_time := lesson->>'lesson_time'; group_duration := (lesson->>'duration_minutes')::int; group_starts := starts; group_through := through_date; group_level := lesson->>'level_id'; group_frequency := lesson->>'frequency';
      series := (lesson->>'series_id')::uuid; calendar_location := binding.calendar_location; calendar_room := binding.calendar_room;
    ELSIF group_service IS DISTINCT FROM lesson->>'service_id' OR group_teacher IS DISTINCT FROM (lesson->>'teacher_person_id')::uuid OR group_location IS DISTINCT FROM lesson->>'location_id' OR group_room IS DISTINCT FROM lesson->>'room_id' OR group_time IS DISTINCT FROM lesson->>'lesson_time' OR group_duration IS DISTINCT FROM (lesson->>'duration_minutes')::int OR group_starts IS DISTINCT FROM starts OR group_through IS DISTINCT FROM through_date OR group_level IS DISTINCT FROM lesson->>'level_id' OR group_frequency IS DISTINCT FROM lesson->>'frequency' OR series IS DISTINCT FROM (lesson->>'series_id')::uuid THEN RAISE EXCEPTION 'Group lessons must share one service, teacher, room, time, level and cadence'; END IF;
    INSERT INTO public.enrollments(id,tenant_id,student_id,status,instrument,service_type,plan_name,instructor_person_id,lesson_day,lesson_time,custom_fields)
      VALUES(enrollment,p_tenant,student,'active',name,'group',CASE WHEN lesson->>'frequency'='À-la-carte' THEN 'Single lesson' ELSE 'Ongoing subscription' END,(lesson->>'teacher_person_id')::uuid,trim(to_char(starts,'Day')),lesson->>'lesson_time',jsonb_build_object('origin','native_group_enrollment_v1','operation_id',operation,'status','active','duration',(lesson->>'duration_minutes')::int,'service_id',lesson->>'service_id','level_id',lesson->>'level_id','level',setup#>>ARRAY['school','0','values',lesson->>'level_id'],'lesson_format','group','payment_status','not_collected','registration_status','required','subscription_id','native:group:'||operation::text||':'||enrollment::text));
    member_ids := member_ids || enrollment; member_student_ids := member_student_ids || student; member_count := member_count + 1;
  END LOOP;
  IF member_count = 0 OR group_service IS NULL THEN RAISE EXCEPTION 'Group class requires a roster'; END IF;
  SELECT (r->>'capacity')::int INTO capacity FROM jsonb_array_elements(setup->'locations') l, jsonb_array_elements(l->'rooms') r WHERE l->>'id'=group_location AND r->>'id'=group_room;
  IF capacity IS NULL OR capacity < member_count THEN RAISE EXCEPTION 'Room capacity is too small for this group roster'; END IF;
  INSERT INTO public.operational_calendar_series(id,tenant_id,enrollment_id,student_id,source_subscription_id,source_client_id,source_staff_id,source_evidence,proposal_sha256,timezone,starts_on,through_date,capacity)
    VALUES(series,p_tenant,member_ids[1],member_student_ids[1],'native:group:'||operation::text,'native:group:'||operation::text,(SELECT custom_fields->>'external_id' FROM public.people WHERE id=group_teacher AND tenant_id=p_tenant),jsonb_build_object('kind','native_group_enrollment_v1','operation_id',operation,'actor_membership_id',p_actor,'member_count',member_count),encode(sha256(convert_to(p_proposal::text,'UTF8')),'hex'),zone,group_starts,group_through,capacity);
  INSERT INTO public.operational_calendar_series_students(series_id,tenant_id,enrollment_id,student_id,source_subscription_id,source_client_id)
    SELECT series,p_tenant,e.id,e.student_id,e.custom_fields->>'subscription_id',e.custom_fields->>'source_client_id' FROM public.enrollments e WHERE e.tenant_id=p_tenant AND e.id=ANY(member_ids);
  INSERT INTO public.operational_calendar_segments(series_id,effective_from,weekday,lesson_time,duration_minutes,teacher_person_id,location,room)
    VALUES(series,group_starts,extract(dow FROM group_starts)::int,group_time::time,group_duration,group_teacher,calendar_location,calendar_room);
  INSERT INTO public.operational_calendar_occurrences(tenant_id,series_id,original_date,wall_start,duration_minutes,teacher_person_id,location,room)
    SELECT p_tenant,series,d::date,d::date+group_time::time,group_duration,group_teacher,calendar_location,calendar_room FROM generate_series(group_starts::timestamp,group_through::timestamp,interval '1 day') d WHERE extract(dow FROM d)::int=extract(dow FROM group_starts)::int;
  IF NOT EXISTS (SELECT 1 FROM public.operational_calendar_occurrences WHERE series_id=series) THEN RAISE EXCEPTION 'Group session requires at least one occurrence'; END IF;
  IF EXISTS (SELECT 1 FROM public.operational_calendar_occurrences a JOIN public.operational_calendar_occurrences b ON b.id<>a.id AND b.tenant_id=a.tenant_id JOIN public.operational_calendar_series bs ON bs.id=b.series_id WHERE a.series_id=series AND a.status='confirmed' AND b.status='confirmed' AND tsrange(a.wall_start,a.wall_start+a.duration_minutes*interval '1 minute','[)') && tsrange(b.wall_start,b.wall_start+b.duration_minutes*interval '1 minute','[)') AND (a.teacher_person_id=b.teacher_person_id OR (a.room<>'' AND a.location=b.location AND a.room=b.room) OR bs.student_id=ANY(member_student_ids) OR EXISTS (SELECT 1 FROM public.operational_calendar_series_students r2 WHERE r2.series_id=bs.id AND r2.left_on IS NULL AND r2.student_id=ANY(member_student_ids)))) THEN RAISE EXCEPTION 'Calendar resource overlap'; END IF;
  UPDATE public.academy_workspaces SET revision=revision+1,updated_by=p_actor,updated_at=now() WHERE tenant_id=p_tenant;
  FOR lesson IN SELECT * FROM jsonb_array_elements(p_proposal->'lessons') LOOP
    enrollment := (lesson->>'enrollment_id')::uuid; student := (student_ids->>(lesson->>'student_key'))::uuid; person := (ids->>(lesson->>'student_key'))::uuid;
    INSERT INTO public.native_enrollment_identities(enrollment_id,tenant_id,operation_id,student_id,person_id,account_id,teacher_person_id,series_id) VALUES(enrollment,p_tenant,operation,student,person,account,group_teacher,series);
  END LOOP;
  FOR lesson IN SELECT * FROM jsonb_array_elements(p_proposal->'lessons') LOOP
    person := (ids->>(lesson->>'student_key'))::uuid; student := (student_ids->>(lesson->>'student_key'))::uuid;
    results := results || jsonb_build_array(jsonb_build_object('enrollment_id',lesson->>'enrollment_id','person_id',person,'student_id',student,'series',public.read_operational_calendar_series(p_tenant,p_actor,p_auth_source,series)));
  END LOOP;
  answer := jsonb_build_object('operation_id',operation,'account_id',account,'contact_person_id',contact,'settings_revision',school.revision+1,'registration_status','required','payment_status','not_collected','enrollments',results);
  INSERT INTO public.native_enrollment_operations VALUES(p_tenant,operation,p_actor,p_auth_source,p_proposal,answer,now());
  RETURN answer;
END;
$$;

CREATE OR REPLACE FUNCTION public.create_native_enrollment(p_tenant uuid, p_actor uuid, p_auth_source text, p_proposal jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  IF jsonb_typeof(p_proposal->'lessons')='array' AND EXISTS (SELECT 1 FROM jsonb_array_elements(p_proposal->'lessons') l WHERE l->>'format'='group') THEN
    RETURN public.create_native_group_enrollment(p_tenant,p_actor,p_auth_source,p_proposal);
  END IF;
  RETURN public.create_native_private_enrollment(p_tenant,p_actor,p_auth_source,p_proposal);
END;
$$;

REVOKE ALL ON FUNCTION public.create_native_group_enrollment(uuid,uuid,text,jsonb), public.create_native_enrollment(uuid,uuid,text,jsonb) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.create_native_group_enrollment(uuid,uuid,text,jsonb), public.create_native_enrollment(uuid,uuid,text,jsonb) TO service_role;

COMMIT;
