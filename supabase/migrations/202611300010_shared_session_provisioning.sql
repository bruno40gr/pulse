BEGIN;

-- Create one shared session and its roster. The anchor enrolment remains the
-- series owner for compatibility; every member gets a roster seat.
CREATE OR REPLACE FUNCTION public.provision_shared_operational_calendar(
  p_tenant uuid, p_actor uuid, p_auth_source text, p_person uuid, p_proposal jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  school public.academy_workspaces;
  anchor public.enrollments;
  anchor_student public.students;
  anchor_person public.people;
  teacher public.people;
  member public.enrollments;
  member_student public.students;
  member_person public.people;
  setup jsonb;
  zone text;
  member_ids uuid[];
  member_student_ids uuid[] := ARRAY[]::uuid[];
  member_count integer;
  found_count integer := 0;
  capacity integer;
  calendar_location text;
  calendar_room text;
  series uuid;
  start_date date;
  end_date date;
  anchor_key text;
  member_key text;
  teacher_external text;
  result jsonb;
BEGIN
  IF current_setting('transaction_isolation') <> 'read committed' THEN
    RAISE EXCEPTION 'Shared calendar provisioning requires read committed isolation';
  END IF;
  LOCK TABLE public.operational_calendar_series, public.operational_calendar_segments,
    public.operational_calendar_occurrences, public.operational_calendar_changes,
    public.operational_calendar_series_students IN SHARE ROW EXCLUSIVE MODE;
  LOCK TABLE public.tenant_memberships, public.roles, public.enrollments,
    public.students, public.people, public.instructors IN SHARE MODE;
  PERFORM public.operational_onboarding_owner(p_tenant, p_actor, p_auth_source);
  LOCK TABLE public.academy_workspaces IN SHARE ROW EXCLUSIVE MODE;
  LOCK TABLE public.operational_resource_bindings IN SHARE MODE;

  IF jsonb_typeof(p_proposal) IS DISTINCT FROM 'object'
     OR (SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(p_proposal) k) IS DISTINCT FROM
        ARRAY['duration_minutes','enrollment_ids','lesson_time','location_id','reason','room_id',
              'series_id','service_id','settings_revision','starts_on','teacher_person_id',
              'through_date','weekday']::text[]
     OR octet_length(p_proposal::text) > 24000 THEN
    RAISE EXCEPTION 'Invalid shared provisioning proposal';
  END IF;
  IF jsonb_typeof(p_proposal->'enrollment_ids') IS DISTINCT FROM 'array'
     OR jsonb_array_length(p_proposal->'enrollment_ids') NOT BETWEEN 1 AND 30
     OR EXISTS (SELECT 1 FROM jsonb_array_elements_text(p_proposal->'enrollment_ids') x
                WHERE x !~ '^[0-9a-fA-F-]{36}$') THEN
    RAISE EXCEPTION 'Shared provisioning requires 1 to 30 enrolments';
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_each(p_proposal) x
             WHERE x.key NOT IN ('duration_minutes','settings_revision','weekday','enrollment_ids')
               AND jsonb_typeof(x.value) <> 'string')
     OR EXISTS (SELECT 1 FROM jsonb_each(p_proposal) x
                WHERE x.key IN ('duration_minutes','settings_revision','weekday')
                  AND jsonb_typeof(x.value) <> 'number')
     OR coalesce(p_proposal->>'settings_revision','') !~ '^[0-9]{1,15}$'
     OR coalesce(p_proposal->>'duration_minutes','') !~ '^[0-9]{1,3}$'
     OR (p_proposal->>'duration_minutes')::int NOT BETWEEN 1 AND 720
     OR coalesce(p_proposal->>'weekday','') !~ '^[0-6]$'
     OR coalesce(p_proposal->>'lesson_time','') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]:00$'
     OR coalesce(p_proposal->>'starts_on','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
     OR coalesce(p_proposal->>'through_date','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
     OR length(trim(p_proposal->>'reason')) NOT BETWEEN 1 AND 2000
     OR EXISTS (SELECT 1 FROM unnest(ARRAY['location_id','service_id']) k
                WHERE length(trim(p_proposal->>k)) NOT BETWEEN 1 AND 200)
     OR length(coalesce(p_proposal->>'room_id','')) > 200 THEN
    RAISE EXCEPTION 'Invalid shared provisioning proposal';
  END IF;

  member_ids := ARRAY(SELECT value::uuid FROM jsonb_array_elements_text(p_proposal->'enrollment_ids') value);
  member_count := array_length(member_ids, 1);
  IF (SELECT count(DISTINCT x) FROM unnest(member_ids) x) <> member_count THEN
    RAISE EXCEPTION 'Shared provisioning received the same enrolment twice';
  END IF;
  series := (p_proposal->>'series_id')::uuid;
  start_date := (p_proposal->>'starts_on')::date;
  end_date := (p_proposal->>'through_date')::date;
  IF series IS NULL OR end_date < start_date OR end_date > start_date + 366 THEN
    RAISE EXCEPTION 'Bounded provisioning horizon required';
  END IF;

  SELECT * INTO school FROM public.academy_workspaces WHERE tenant_id = p_tenant;
  IF NOT FOUND OR school.state#>'{snapshot,data,demoSchool}' IS DISTINCT FROM 'false'::jsonb THEN
    RAISE EXCEPTION 'Saved live school settings required';
  END IF;
  IF school.revision <> (p_proposal->>'settings_revision')::bigint THEN
    RAISE EXCEPTION 'Stale school settings revision';
  END IF;
  setup := school.state->'setup';
  zone := setup#>>'{school,0,values,timezone}';

  SELECT * INTO anchor FROM public.enrollments
   WHERE id = member_ids[1] AND tenant_id = p_tenant;
  IF NOT FOUND OR anchor.status IS DISTINCT FROM 'active'
     OR anchor.custom_fields->>'status' IS DISTINCT FROM 'active'
     OR anchor.service_type NOT IN ('group','band','semi-private') THEN
    RAISE EXCEPTION 'Active shared enrollment required';
  END IF;
  SELECT * INTO anchor_student FROM public.students WHERE id = anchor.student_id AND tenant_id = p_tenant;
  IF NOT FOUND THEN RAISE EXCEPTION 'Enrollment student ownership requires review'; END IF;
  SELECT * INTO anchor_person FROM public.people WHERE id = anchor_student.person_id AND tenant_id = p_tenant;
  IF NOT FOUND THEN RAISE EXCEPTION 'Enrollment student ownership requires review'; END IF;
  anchor_key := coalesce(nullif(trim(anchor.custom_fields->>'band_name'),''),
                         nullif(trim(anchor.session_name),''),
                         nullif(trim(anchor.plan_name),''));

  SELECT * INTO teacher FROM public.people
   WHERE id = (p_proposal->>'teacher_person_id')::uuid AND tenant_id = p_tenant;
  teacher_external := teacher.custom_fields->>'external_id';
  IF NOT FOUND OR anchor.instructor_person_id IS DISTINCT FROM teacher.id
     OR (SELECT count(*) FROM public.instructors WHERE tenant_id = p_tenant AND person_id = teacher.id) <> 1
     OR teacher_external IS NULL
     OR anchor.custom_fields->>'source_staff_id' IS DISTINCT FROM teacher_external
     OR lower(coalesce(teacher.custom_fields->>'staff_status','active')) IN ('sunset','inactive','ended','archived') THEN
    RAISE EXCEPTION 'Assigned instructor source ownership requires review';
  END IF;

  FOR member IN SELECT e.* FROM public.enrollments e
                WHERE e.tenant_id = p_tenant AND e.id = ANY(member_ids) LOOP
    found_count := found_count + 1;
    IF member.status IS DISTINCT FROM 'active'
       OR member.custom_fields->>'status' IS DISTINCT FROM 'active'
       OR member.service_type IS DISTINCT FROM anchor.service_type
       OR member.instrument IS DISTINCT FROM anchor.instrument
       OR member.instructor_person_id IS DISTINCT FROM teacher.id THEN
      RAISE EXCEPTION 'Shared roster member requires review';
    END IF;
    member_key := coalesce(nullif(trim(member.custom_fields->>'band_name'),''),
                           nullif(trim(member.session_name),''),
                           nullif(trim(member.plan_name),''));
    IF member_key IS DISTINCT FROM anchor_key THEN
      RAISE EXCEPTION 'Shared roster members must share one session identity';
    END IF;
    IF nullif(trim(member.custom_fields->>'subscription_id'),'') IS NULL
       OR nullif(trim(member.custom_fields->>'source_client_id'),'') IS NULL
       OR nullif(trim(member.custom_fields->>'source_staff_id'),'') IS NULL
       OR member.custom_fields->>'source_staff_id' IS DISTINCT FROM teacher_external THEN
      RAISE EXCEPTION 'Shared roster source ownership requires review';
    END IF;
    SELECT * INTO member_student FROM public.students
     WHERE id = member.student_id AND tenant_id = p_tenant;
    IF NOT FOUND THEN RAISE EXCEPTION 'Shared roster student ownership requires review'; END IF;
    SELECT * INTO member_person FROM public.people
     WHERE id = member_student.person_id AND tenant_id = p_tenant;
    IF NOT FOUND OR member_person.custom_fields->>'external_id' IS DISTINCT FROM member.custom_fields->>'source_client_id' THEN
      RAISE EXCEPTION 'Shared roster client identity requires review';
    END IF;
    IF EXISTS (SELECT 1 FROM public.operational_calendar_series s
               WHERE s.tenant_id = p_tenant
                 AND (s.enrollment_id = member.id OR s.source_subscription_id = member.custom_fields->>'subscription_id'))
       OR EXISTS (SELECT 1 FROM public.operational_calendar_series_students m
                  WHERE m.tenant_id = p_tenant AND m.enrollment_id = member.id AND m.left_on IS NULL) THEN
      RAISE EXCEPTION 'Schedule already provisioned for a roster member';
    END IF;
    member_student_ids := member_student_ids || member_student.id;
  END LOOP;
  IF found_count <> member_count THEN
    RAISE EXCEPTION 'Shared roster enrolment ownership requires review';
  END IF;
  IF (SELECT count(*) FROM public.operational_calendar_series WHERE tenant_id = p_tenant) >= 500 THEN
    RAISE EXCEPTION 'Calendar scope exceeds review limit';
  END IF;
  IF EXISTS (SELECT 1 FROM public.operational_calendar_series WHERE tenant_id = p_tenant AND timezone <> zone) THEN
    RAISE EXCEPTION 'Mixed school timezones require review';
  END IF;

  IF coalesce(trim(p_proposal->>'room_id'),'') = '' THEN
    SELECT l#>>'{values,name}' INTO calendar_location
      FROM jsonb_array_elements(setup->'locations') l
     WHERE l->>'id' = p_proposal->>'location_id';
    IF calendar_location IS NULL THEN RAISE EXCEPTION 'Room identity requires owner review'; END IF;
    calendar_room := '';
    capacity := NULL;
    IF anchor.service_type = 'band' THEN
      RAISE EXCEPTION 'Band sessions require a room';
    END IF;
  ELSE
    SELECT b.calendar_location, b.calendar_room INTO calendar_location, calendar_room
      FROM public.operational_resource_bindings b
     WHERE b.tenant_id = p_tenant
       AND b.location_id = p_proposal->>'location_id'
       AND b.room_id = p_proposal->>'room_id';
    IF NOT FOUND THEN RAISE EXCEPTION 'Room identity requires owner review'; END IF;
    SELECT (r->>'capacity')::int INTO capacity
      FROM jsonb_array_elements(setup->'locations') l,
           jsonb_array_elements(l->'rooms') r
     WHERE l->>'id' = p_proposal->>'location_id'
       AND r->>'id' = p_proposal->>'room_id';
    IF capacity IS NULL OR capacity < member_count THEN
      RAISE EXCEPTION 'Room capacity is too small for this roster';
    END IF;
  END IF;

  INSERT INTO public.operational_calendar_series(
    id, tenant_id, enrollment_id, student_id, source_subscription_id, source_client_id,
    source_staff_id, source_evidence, proposal_sha256, timezone, starts_on, through_date, capacity)
  VALUES (
    series, p_tenant, anchor.id, anchor.student_id,
    anchor.custom_fields->>'subscription_id', anchor.custom_fields->>'source_client_id',
    teacher_external,
    jsonb_build_object('kind','owner_provisioned_shared_session','actor_membership_id',p_actor,
                       'member_count',member_count,'proposal',p_proposal),
    encode(sha256(convert_to(p_proposal::text,'UTF8')),'hex'), zone, start_date, end_date, capacity);

  INSERT INTO public.operational_calendar_series_students(
    series_id, tenant_id, enrollment_id, student_id, source_subscription_id, source_client_id)
  SELECT series, p_tenant, e.id, e.student_id,
         e.custom_fields->>'subscription_id', e.custom_fields->>'source_client_id'
    FROM public.enrollments e
   WHERE e.tenant_id = p_tenant AND e.id = ANY(member_ids);

  INSERT INTO public.operational_calendar_segments(
    series_id, effective_from, weekday, lesson_time, duration_minutes, teacher_person_id, location, room)
  VALUES (series, start_date, (p_proposal->>'weekday')::int, (p_proposal->>'lesson_time')::time,
          (p_proposal->>'duration_minutes')::int, teacher.id, calendar_location, calendar_room);

  INSERT INTO public.operational_calendar_occurrences(
    tenant_id, series_id, original_date, wall_start, duration_minutes, teacher_person_id, location, room)
  SELECT p_tenant, series, d::date, d::date + (p_proposal->>'lesson_time')::time,
         (p_proposal->>'duration_minutes')::int, teacher.id, calendar_location, calendar_room
    FROM generate_series(start_date::timestamp, end_date::timestamp, interval '1 day') d
   WHERE extract(dow FROM d)::int = (p_proposal->>'weekday')::int;
  IF NOT EXISTS (SELECT 1 FROM public.operational_calendar_occurrences WHERE series_id = series) THEN
    RAISE EXCEPTION 'Provisioning requires at least one occurrence';
  END IF;

  IF EXISTS (
    SELECT 1
      FROM public.operational_calendar_occurrences a
      JOIN public.operational_calendar_occurrences b
        ON b.id <> a.id AND b.tenant_id = a.tenant_id
      JOIN public.operational_calendar_series bs ON bs.id = b.series_id
     WHERE a.series_id = series AND a.status = 'confirmed' AND b.status = 'confirmed'
       AND tsrange(a.wall_start, a.wall_start + a.duration_minutes * interval '1 minute', '[)')
           && tsrange(b.wall_start, b.wall_start + b.duration_minutes * interval '1 minute', '[)')
       AND (
         a.teacher_person_id = b.teacher_person_id
         OR (a.room <> '' AND a.location = b.location AND a.room = b.room)
         OR bs.student_id = ANY(member_student_ids)
         OR EXISTS (SELECT 1 FROM public.operational_calendar_series_students r2
                     WHERE r2.series_id = bs.id AND r2.left_on IS NULL
                       AND r2.student_id = ANY(member_student_ids))
       )
  ) THEN
    RAISE EXCEPTION 'Calendar resource overlap';
  END IF;

  result := public.read_operational_calendar_series(p_tenant, p_actor, p_auth_source, series);
  INSERT INTO public.operational_calendar_provisions(
    series_id, tenant_id, actor_membership_id, auth_source, reason, proposal, school_revision, after_image)
  VALUES (series, p_tenant, p_actor, p_auth_source, trim(p_proposal->>'reason'), p_proposal,
          school.revision, public.operational_calendar_image(series));
  RETURN jsonb_build_object('series', result, 'member_count', member_count);
END;
$$;

REVOKE ALL ON FUNCTION public.provision_shared_operational_calendar(uuid,uuid,text,uuid,jsonb) FROM PUBLIC;
DO $roles$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON FUNCTION public.provision_shared_operational_calendar(uuid,uuid,text,uuid,jsonb) FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON FUNCTION public.provision_shared_operational_calendar(uuid,uuid,text,uuid,jsonb) FROM authenticated;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    GRANT EXECUTE ON FUNCTION public.provision_shared_operational_calendar(uuid,uuid,text,uuid,jsonb) TO service_role;
  END IF;
END;
$roles$;

COMMIT;

