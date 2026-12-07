-- The enrolment schema, so a database can be built from this repository.
-- Taken from the live schema on 5 December 2026 and made re-runnable: a database that already has
-- these objects is left alone. Every read and write goes through native_enrollment_gateway, which
-- is SECURITY DEFINER, so the application role needs no privileges on the tables below.

-- Tables

CREATE TABLE IF NOT EXISTS public.native_enrollment_drafts (
    tenant_id uuid NOT NULL,
    id uuid NOT NULL,
    actor_membership_id uuid NOT NULL,
    revision bigint DEFAULT 0 NOT NULL,
    record jsonb NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS public.native_enrollment_identities (
    enrollment_id uuid NOT NULL,
    tenant_id uuid NOT NULL,
    operation_id uuid NOT NULL,
    student_id uuid NOT NULL,
    person_id uuid NOT NULL,
    account_id uuid NOT NULL,
    teacher_person_id uuid NOT NULL,
    series_id uuid NOT NULL,
    registration_status text DEFAULT 'required'::text NOT NULL,
    payment_status text DEFAULT 'not_collected'::text NOT NULL,
    CONSTRAINT native_enrollment_identities_payment_status_check CHECK ((payment_status = 'not_collected'::text)),
    CONSTRAINT native_enrollment_identities_registration_status_check CHECK ((registration_status = 'required'::text))
);

CREATE TABLE IF NOT EXISTS public.native_enrollment_operations (
    tenant_id uuid NOT NULL,
    operation_id uuid NOT NULL,
    actor_membership_id uuid NOT NULL,
    auth_source text NOT NULL,
    proposal jsonb NOT NULL,
    result jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

do $$ begin
  if not exists (select 1 from pg_constraint c join pg_class t on t.oid = c.conrelid where t.relname = 'native_enrollment_drafts' and c.conname = 'native_enrollment_drafts_pkey') then
    ALTER TABLE ONLY public.native_enrollment_drafts ADD CONSTRAINT native_enrollment_drafts_pkey PRIMARY KEY (tenant_id, id);
  end if;
end $$;

do $$ begin
  if not exists (select 1 from pg_constraint c join pg_class t on t.oid = c.conrelid where t.relname = 'native_enrollment_identities' and c.conname = 'native_enrollment_identities_pkey') then
    ALTER TABLE ONLY public.native_enrollment_identities ADD CONSTRAINT native_enrollment_identities_pkey PRIMARY KEY (enrollment_id);
  end if;
end $$;

do $$ begin
  if not exists (select 1 from pg_constraint c join pg_class t on t.oid = c.conrelid where t.relname = 'native_enrollment_operations' and c.conname = 'native_enrollment_operations_pkey') then
    ALTER TABLE ONLY public.native_enrollment_operations ADD CONSTRAINT native_enrollment_operations_pkey PRIMARY KEY (tenant_id, operation_id);
  end if;
end $$;

CREATE UNIQUE INDEX IF NOT EXISTS native_enrollment_identities_tenant_series_enrollment_key ON public.native_enrollment_identities USING btree (tenant_id, series_id, enrollment_id);

do $$ begin
  if not exists (select 1 from pg_constraint c join pg_class t on t.oid = c.conrelid where t.relname = 'native_enrollment_drafts' and c.conname = 'native_enrollment_drafts_actor_membership_id_fkey') then
    ALTER TABLE ONLY public.native_enrollment_drafts ADD CONSTRAINT native_enrollment_drafts_actor_membership_id_fkey FOREIGN KEY (actor_membership_id) REFERENCES public.tenant_memberships(id);
  end if;
end $$;

do $$ begin
  if not exists (select 1 from pg_constraint c join pg_class t on t.oid = c.conrelid where t.relname = 'native_enrollment_drafts' and c.conname = 'native_enrollment_drafts_tenant_id_fkey') then
    ALTER TABLE ONLY public.native_enrollment_drafts ADD CONSTRAINT native_enrollment_drafts_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id);
  end if;
end $$;

do $$ begin
  if not exists (select 1 from pg_constraint c join pg_class t on t.oid = c.conrelid where t.relname = 'native_enrollment_identities' and c.conname = 'native_enrollment_identities_account_id_fkey') then
    ALTER TABLE ONLY public.native_enrollment_identities ADD CONSTRAINT native_enrollment_identities_account_id_fkey FOREIGN KEY (account_id) REFERENCES public.accounts(id);
  end if;
end $$;

do $$ begin
  if not exists (select 1 from pg_constraint c join pg_class t on t.oid = c.conrelid where t.relname = 'native_enrollment_identities' and c.conname = 'native_enrollment_identities_enrollment_id_fkey') then
    ALTER TABLE ONLY public.native_enrollment_identities ADD CONSTRAINT native_enrollment_identities_enrollment_id_fkey FOREIGN KEY (enrollment_id) REFERENCES public.enrollments(id);
  end if;
end $$;

do $$ begin
  if not exists (select 1 from pg_constraint c join pg_class t on t.oid = c.conrelid where t.relname = 'native_enrollment_identities' and c.conname = 'native_enrollment_identities_person_id_fkey') then
    ALTER TABLE ONLY public.native_enrollment_identities ADD CONSTRAINT native_enrollment_identities_person_id_fkey FOREIGN KEY (person_id) REFERENCES public.people(id);
  end if;
end $$;

do $$ begin
  if not exists (select 1 from pg_constraint c join pg_class t on t.oid = c.conrelid where t.relname = 'native_enrollment_identities' and c.conname = 'native_enrollment_identities_series_id_fkey') then
    ALTER TABLE ONLY public.native_enrollment_identities ADD CONSTRAINT native_enrollment_identities_series_id_fkey FOREIGN KEY (series_id) REFERENCES public.operational_calendar_series(id);
  end if;
end $$;

do $$ begin
  if not exists (select 1 from pg_constraint c join pg_class t on t.oid = c.conrelid where t.relname = 'native_enrollment_identities' and c.conname = 'native_enrollment_identities_student_id_fkey') then
    ALTER TABLE ONLY public.native_enrollment_identities ADD CONSTRAINT native_enrollment_identities_student_id_fkey FOREIGN KEY (student_id) REFERENCES public.students(id);
  end if;
end $$;

do $$ begin
  if not exists (select 1 from pg_constraint c join pg_class t on t.oid = c.conrelid where t.relname = 'native_enrollment_identities' and c.conname = 'native_enrollment_identities_teacher_person_id_fkey') then
    ALTER TABLE ONLY public.native_enrollment_identities ADD CONSTRAINT native_enrollment_identities_teacher_person_id_fkey FOREIGN KEY (teacher_person_id) REFERENCES public.people(id);
  end if;
end $$;

do $$ begin
  if not exists (select 1 from pg_constraint c join pg_class t on t.oid = c.conrelid where t.relname = 'native_enrollment_identities' and c.conname = 'native_enrollment_identities_tenant_id_fkey') then
    ALTER TABLE ONLY public.native_enrollment_identities ADD CONSTRAINT native_enrollment_identities_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id);
  end if;
end $$;

do $$ begin
  if not exists (select 1 from pg_constraint c join pg_class t on t.oid = c.conrelid where t.relname = 'native_enrollment_operations' and c.conname = 'native_enrollment_operations_actor_membership_id_fkey') then
    ALTER TABLE ONLY public.native_enrollment_operations ADD CONSTRAINT native_enrollment_operations_actor_membership_id_fkey FOREIGN KEY (actor_membership_id) REFERENCES public.tenant_memberships(id);
  end if;
end $$;

do $$ begin
  if not exists (select 1 from pg_constraint c join pg_class t on t.oid = c.conrelid where t.relname = 'native_enrollment_operations' and c.conname = 'native_enrollment_operations_tenant_id_fkey') then
    ALTER TABLE ONLY public.native_enrollment_operations ADD CONSTRAINT native_enrollment_operations_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id);
  end if;
end $$;

ALTER TABLE public.native_enrollment_drafts ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.native_enrollment_identities ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.native_enrollment_operations ENABLE ROW LEVEL SECURITY;

-- Functions

-- Functions. Each is created only when it is absent: a database that already has it keeps the
-- definition it has, so this file builds a clone and changes nothing in production.

do $guard$
begin
  if not exists (
    select 1
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname = 'create_native_enrollment'
      and oidvectortypes(p.proargtypes) = 'uuid, uuid, text, jsonb'
  ) then
CREATE OR REPLACE FUNCTION public.create_native_enrollment(p_tenant uuid, p_actor uuid, p_auth_source text, p_proposal jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$ BEGIN IF jsonb_typeof(p_proposal->'lessons')='array' AND EXISTS (SELECT 1 FROM jsonb_array_elements(p_proposal->'lessons') l WHERE l->>'format'<>'private') THEN RETURN public.create_native_group_enrollment(p_tenant,p_actor,p_auth_source,p_proposal); END IF; RETURN public.create_native_private_enrollment(p_tenant,p_actor,p_auth_source,p_proposal); END; $function$;
  end if;
end $guard$;

do $guard$
begin
  if not exists (
    select 1
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname = 'create_native_group_enrollment'
      and oidvectortypes(p.proargtypes) = 'uuid, uuid, text, jsonb'
  ) then
CREATE OR REPLACE FUNCTION public.create_native_group_enrollment(p_tenant uuid, p_actor uuid, p_auth_source text, p_proposal jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  school public.academy_workspaces; setup jsonb; zone text; operation uuid;
  contact uuid; account uuid; person uuid; student uuid; ids jsonb := '{}'; student_ids jsonb := '{}';
  value jsonb; lesson jsonb; service jsonb; teacher jsonb; binding public.operational_resource_bindings;
  enrollment uuid; series uuid; starts date; through_date date; answer jsonb; results jsonb := '[]'; name text;
  group_service text; group_teacher uuid; group_location text; group_room text; group_time text;
  group_duration integer; group_starts date; group_through date; group_level text; group_frequency text; group_format text;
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
  IF jsonb_typeof(p_proposal) IS DISTINCT FROM 'object' OR octet_length(p_proposal::text) > 60000 OR (SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(p_proposal) k) IS DISTINCT FROM ARRAY['contact','lessons','operation_id','settings_revision','students']::text[] OR jsonb_typeof(p_proposal->'settings_revision') IS DISTINCT FROM 'number' OR coalesce(p_proposal->>'settings_revision','') !~ '^[0-9]{1,15}$' OR jsonb_typeof(p_proposal->'students') IS DISTINCT FROM 'array' OR jsonb_array_length(p_proposal->'students') NOT BETWEEN 1 AND 30 OR jsonb_typeof(p_proposal->'lessons') IS DISTINCT FROM 'array' OR jsonb_array_length(p_proposal->'lessons') NOT BETWEEN 1 AND 30 OR coalesce(p_proposal->>'operation_id','') !~ '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$' THEN RAISE EXCEPTION 'Invalid native group enrollment proposal'; END IF;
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
  IF p_proposal#>>'{contact,id}' LIKE 'account:%' THEN account := substring(p_proposal#>>'{contact,id}' from 9)::uuid; IF NOT EXISTS (SELECT 1 FROM public.accounts WHERE tenant_id=p_tenant AND id=account) THEN RAISE EXCEPTION 'Account payer requires an existing school account'; END IF; contact := NULL; ELSE contact := public.native_enrollment_person(p_tenant, p_proposal->'contact'); END IF;
  IF (SELECT count(*) FROM public.account_holders h JOIN public.accounts a ON a.id=h.account_id AND a.tenant_id=h.tenant_id WHERE h.tenant_id=p_tenant AND h.person_id=contact) > 1 THEN RAISE EXCEPTION 'Account selection requires review'; END IF;
  IF account IS NULL THEN SELECT h.account_id INTO account FROM public.account_holders h JOIN public.accounts a ON a.id=h.account_id AND a.tenant_id=h.tenant_id WHERE h.tenant_id=p_tenant AND h.person_id=contact; END IF;
  IF account IS NULL THEN INSERT INTO public.accounts(tenant_id,name,email,phone) VALUES(p_tenant,trim(concat_ws(' ',p_proposal#>>'{contact,firstName}',p_proposal#>>'{contact,lastName}')),nullif(p_proposal#>>'{contact,email}',''),nullif(p_proposal#>>'{contact,phone}','')) RETURNING id INTO account; INSERT INTO public.account_holders(tenant_id,account_id,person_id,relationship,is_primary) VALUES(p_tenant,account,contact,'Account holder',true); END IF;
  FOR value IN SELECT * FROM jsonb_array_elements(p_proposal->'students') LOOP
    IF ids ? (value->>'id') THEN RAISE EXCEPTION 'Duplicate student'; END IF;
    IF value->>'id' = p_proposal#>>'{contact,id}' THEN IF value IS DISTINCT FROM p_proposal->'contact' THEN RAISE EXCEPTION 'Contact and student details differ'; END IF; person := contact; ELSE person := public.native_enrollment_person(p_tenant, value); END IF;
    IF EXISTS (SELECT 1 FROM public.instructors WHERE tenant_id=p_tenant AND person_id=person) THEN RAISE EXCEPTION 'Staff learner enrollment requires separate review'; END IF;
    IF (SELECT count(*) FROM public.students WHERE tenant_id=p_tenant AND person_id=person) > 1 THEN RAISE EXCEPTION 'Student identity ambiguous'; END IF;
    SELECT id INTO student FROM public.students WHERE tenant_id=p_tenant AND person_id=person AND account_id=account;
    IF student IS NULL AND EXISTS (SELECT 1 FROM public.students WHERE tenant_id=p_tenant AND person_id=person) THEN RAISE EXCEPTION 'Student account does not match selected holder'; END IF;
    IF student IS NULL THEN INSERT INTO public.students(tenant_id,person_id,account_id,client_status) VALUES(p_tenant,person,account,'active') RETURNING id INTO student; INSERT INTO public.student_accounts(student_id,account_id,relationship,is_primary) VALUES(student,account,CASE WHEN person=contact THEN 'Self' ELSE 'Dependent' END,true); END IF;
    ids := ids || jsonb_build_object(value->>'id',person); student_ids := student_ids || jsonb_build_object(value->>'id',student);
  END LOOP;
  FOR lesson IN SELECT * FROM jsonb_array_elements(p_proposal->'lessons') LOOP
    IF jsonb_typeof(lesson) IS DISTINCT FROM 'object' OR (SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(lesson) k) IS DISTINCT FROM ARRAY['duration_minutes','enrollment_id','format','frequency','lesson_time','level_id','location_id','room_id','series_id','service_id','starts_on','student_key','teacher_person_id','through_date']::text[] OR EXISTS (SELECT 1 FROM jsonb_each(lesson) x WHERE x.key<>'duration_minutes' AND jsonb_typeof(x.value)<>'string') OR jsonb_typeof(lesson->'duration_minutes') IS DISTINCT FROM 'number' OR coalesce(lesson->>'duration_minutes','') !~ '^[0-9]{1,3}$' OR (lesson->>'duration_minutes')::int NOT BETWEEN 5 AND 480 OR lesson->>'format' NOT IN ('group','semi-private') OR nullif(trim(lesson->>'level_id'),'') IS NULL OR lesson->>'frequency' NOT IN ('Monthly subscription','À-la-carte') OR NOT (ids ? (lesson->>'student_key')) OR coalesce(lesson->>'lesson_time','') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]:00$' OR coalesce(lesson->>'starts_on','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' OR coalesce(lesson->>'through_date','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN RAISE EXCEPTION 'Invalid native group lesson proposal'; END IF;
    enrollment := (lesson->>'enrollment_id')::uuid; series := (lesson->>'series_id')::uuid; person := (ids->>(lesson->>'student_key'))::uuid; student := (student_ids->>(lesson->>'student_key'))::uuid; starts := (lesson->>'starts_on')::date; through_date := (lesson->>'through_date')::date;
    IF enrollment IS NULL OR series IS NULL OR starts < (current_timestamp AT TIME ZONE zone)::date OR through_date < starts OR through_date > starts + 366 OR (lesson->>'frequency'='À-la-carte' AND starts<>through_date) THEN RAISE EXCEPTION 'Invalid native group enrollment horizon'; END IF;
    IF (lesson->>'format'='semi-private' AND member_count >= 2) OR (lesson->>'format'<>'semi-private' AND member_count >= 30) THEN RAISE EXCEPTION 'Group class exceeds roster limit'; END IF;
    SELECT x INTO service FROM jsonb_array_elements(setup->'services') x WHERE x->>'id'=lesson->>'service_id';
    IF service IS NULL OR coalesce(service#>>'{values,bookingKind}','lesson')<>'lesson' OR NOT (coalesce(nullif(service#>>'{values,formats}',''),'[]')::jsonb ? (CASE WHEN lesson->>'format'='semi-private' THEN 'semi' ELSE 'group' END)) OR NOT (coalesce(nullif(service#>>'{values,levelIds}',''),'[]')::jsonb ? (lesson->>'level_id')) OR nullif(trim(setup#>>ARRAY['school','0','values',lesson->>'level_id']),'') IS NULL OR NOT EXISTS (SELECT 1 FROM unnest(string_to_array(service#>>'{values,durations}',',')) d WHERE trim(d)=(lesson->>'duration_minutes')) OR nullif(trim(service#>>'{values,name}'),'') IS NULL THEN RAISE EXCEPTION 'Verified group service and duration required'; END IF;
    SELECT x INTO teacher FROM jsonb_array_elements(setup->'teachers') x WHERE x->>'id'=lesson->>'teacher_person_id';
    IF teacher IS NULL OR NOT (coalesce(nullif(teacher#>>'{values,serviceIds}',''),'[]')::jsonb ? (lesson->>'service_id')) OR (SELECT count(*) FROM public.instructors i JOIN public.people p ON p.id=i.person_id AND p.tenant_id=i.tenant_id WHERE i.tenant_id=p_tenant AND p.id=(lesson->>'teacher_person_id')::uuid AND lower(coalesce(p.custom_fields->>'staff_status','active')) NOT IN ('sunset','inactive','ended','archived')) <> 1 THEN RAISE EXCEPTION 'Instructor service qualification requires review'; END IF;
    IF nullif(trim(lesson->>'room_id'),'') IS NULL THEN RAISE EXCEPTION 'Group sessions require a room'; END IF;
    SELECT * INTO binding FROM public.operational_resource_bindings WHERE tenant_id=p_tenant AND location_id=lesson->>'location_id' AND room_id=lesson->>'room_id';
    IF NOT FOUND THEN RAISE EXCEPTION 'Room identity requires owner review'; END IF;
    name := service#>>'{values,name}';
    IF group_service IS NULL THEN group_service := lesson->>'service_id'; group_teacher := (lesson->>'teacher_person_id')::uuid; group_location := lesson->>'location_id'; group_room := lesson->>'room_id'; group_time := lesson->>'lesson_time'; group_duration := (lesson->>'duration_minutes')::int; group_starts := starts; group_through := through_date; group_level := lesson->>'level_id'; group_frequency := lesson->>'frequency'; group_format := lesson->>'format'; series := (lesson->>'series_id')::uuid; calendar_location := binding.calendar_location; calendar_room := binding.calendar_room;
    ELSIF group_service IS DISTINCT FROM lesson->>'service_id' OR group_teacher IS DISTINCT FROM (lesson->>'teacher_person_id')::uuid OR group_location IS DISTINCT FROM lesson->>'location_id' OR group_room IS DISTINCT FROM lesson->>'room_id' OR group_time IS DISTINCT FROM lesson->>'lesson_time' OR group_duration IS DISTINCT FROM (lesson->>'duration_minutes')::int OR group_starts IS DISTINCT FROM starts OR group_through IS DISTINCT FROM through_date OR group_level IS DISTINCT FROM lesson->>'level_id' OR group_frequency IS DISTINCT FROM lesson->>'frequency' OR group_format IS DISTINCT FROM lesson->>'format' OR series IS DISTINCT FROM (lesson->>'series_id')::uuid THEN RAISE EXCEPTION 'Group lessons must share one service, teacher, room, time, level and cadence'; END IF;
    INSERT INTO public.enrollments(id,tenant_id,student_id,status,instrument,service_type,plan_name,instructor_person_id,lesson_day,lesson_time,custom_fields) VALUES(enrollment,p_tenant,student,'active',name,CASE WHEN lesson->>'format'='semi-private' THEN 'semi-private' ELSE 'group' END,CASE WHEN lesson->>'frequency'='À-la-carte' THEN 'Single lesson' ELSE 'Ongoing subscription' END,(lesson->>'teacher_person_id')::uuid,trim(to_char(starts,'Day')),lesson->>'lesson_time',jsonb_build_object('origin','native_enrollment_v1','operation_id',operation,'status','active','duration',(lesson->>'duration_minutes')::int,'service_id',lesson->>'service_id','level_id',lesson->>'level_id','level',setup#>>ARRAY['school','0','values',lesson->>'level_id'],'lesson_format',lesson->>'format','payment_status','not_collected','registration_status','required'));
    member_ids := member_ids || enrollment; member_student_ids := member_student_ids || student; member_count := member_count + 1;
  END LOOP;
  IF member_count = 0 OR group_service IS NULL THEN RAISE EXCEPTION 'Group class requires a roster'; END IF;
  SELECT (r->>'capacity')::int INTO capacity FROM jsonb_array_elements(setup->'locations') l, jsonb_array_elements(l->'rooms') r WHERE l->>'id'=group_location AND r->>'id'=group_room;
  IF capacity IS NULL OR capacity < member_count THEN RAISE EXCEPTION 'Room capacity is too small for this group roster'; END IF;
  INSERT INTO public.operational_calendar_series(id,tenant_id,enrollment_id,student_id,source_subscription_id,source_client_id,source_staff_id,source_evidence,proposal_sha256,timezone,starts_on,through_date,capacity) VALUES(series,p_tenant,member_ids[1],member_student_ids[1],'native:enrollment:'||member_ids[1]::text,'native:person:'||(SELECT st.person_id::text FROM public.students st WHERE st.id=member_student_ids[1] AND st.tenant_id=p_tenant),'native:person:'||group_teacher::text,jsonb_build_object('kind','native_enrollment_v1','operation_id',operation,'actor_membership_id',p_actor,'member_count',member_count),encode(sha256(convert_to(p_proposal::text,'UTF8')),'hex'),zone,group_starts,group_through,capacity);
  INSERT INTO public.operational_calendar_series_students(series_id,tenant_id,enrollment_id,student_id,source_subscription_id,source_client_id) SELECT series,p_tenant,e.id,e.student_id,coalesce(e.custom_fields->>'subscription_id','native:group:'||operation::text||':'||e.id::text),coalesce(e.custom_fields->>'source_client_id','native:group:'||operation::text||':'||e.id::text) FROM public.enrollments e WHERE e.tenant_id=p_tenant AND e.id=ANY(member_ids);
  INSERT INTO public.operational_calendar_segments(series_id,effective_from,weekday,lesson_time,duration_minutes,teacher_person_id,location,room) VALUES(series,group_starts,extract(dow FROM group_starts)::int,group_time::time,group_duration,group_teacher,calendar_location,calendar_room);
  INSERT INTO public.operational_calendar_occurrences(tenant_id,series_id,original_date,wall_start,duration_minutes,teacher_person_id,location,room) SELECT p_tenant,series,d::date,d::date+group_time::time,group_duration,group_teacher,calendar_location,calendar_room FROM generate_series(group_starts::timestamp,group_through::timestamp,interval '1 day') d WHERE extract(dow FROM d)::int=extract(dow FROM group_starts)::int;
  IF NOT EXISTS (SELECT 1 FROM public.operational_calendar_occurrences WHERE series_id=series) THEN RAISE EXCEPTION 'Group session requires at least one occurrence'; END IF;
  IF EXISTS (SELECT 1 FROM public.operational_calendar_occurrences a JOIN public.operational_calendar_occurrences b ON b.id<>a.id AND b.tenant_id=a.tenant_id JOIN public.operational_calendar_series bs ON bs.id=b.series_id WHERE a.series_id=series AND a.status='confirmed' AND b.status='confirmed' AND tsrange(a.wall_start,a.wall_start+a.duration_minutes*interval '1 minute','[)') && tsrange(b.wall_start,b.wall_start+b.duration_minutes*interval '1 minute','[)') AND (a.teacher_person_id=b.teacher_person_id OR (a.room<>'' AND a.location=b.location AND a.room=b.room) OR bs.student_id=ANY(member_student_ids) OR EXISTS (SELECT 1 FROM public.operational_calendar_series_students r2 WHERE r2.series_id=bs.id AND r2.left_on IS NULL AND r2.student_id=ANY(member_student_ids)))) THEN RAISE EXCEPTION 'Calendar resource overlap'; END IF;
  UPDATE public.academy_workspaces SET revision=revision+1,updated_by=p_actor,updated_at=now() WHERE tenant_id=p_tenant;
  FOR lesson IN SELECT * FROM jsonb_array_elements(p_proposal->'lessons') LOOP enrollment := (lesson->>'enrollment_id')::uuid; student := (student_ids->>(lesson->>'student_key'))::uuid; person := (ids->>(lesson->>'student_key'))::uuid; INSERT INTO public.native_enrollment_identities(enrollment_id,tenant_id,operation_id,student_id,person_id,account_id,teacher_person_id,series_id) VALUES(enrollment,p_tenant,operation,student,person,account,group_teacher,series); END LOOP;
  FOR lesson IN SELECT * FROM jsonb_array_elements(p_proposal->'lessons') LOOP person := (ids->>(lesson->>'student_key'))::uuid; student := (student_ids->>(lesson->>'student_key'))::uuid; results := results || jsonb_build_array(jsonb_build_object('enrollment_id',lesson->>'enrollment_id','person_id',person,'student_id',student,'series',public.read_operational_calendar_series(p_tenant,p_actor,p_auth_source,series))); END LOOP;
  answer := jsonb_build_object('operation_id',operation,'account_id',account,'contact_person_id',contact,'settings_revision',school.revision+1,'registration_status','required','payment_status','not_collected','enrollments',results);
  INSERT INTO public.native_enrollment_operations VALUES(p_tenant,operation,p_actor,p_auth_source,p_proposal,answer,now());
  RETURN answer;
END;
$function$;
  end if;
end $guard$;

do $guard$
begin
  if not exists (
    select 1
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname = 'create_native_private_enrollment'
      and oidvectortypes(p.proargtypes) = 'uuid, uuid, text, jsonb'
  ) then
CREATE OR REPLACE FUNCTION public.create_native_private_enrollment(p_tenant uuid, p_actor uuid, p_auth_source text, p_proposal jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE school public.academy_workspaces; setup jsonb; policy jsonb; zone text; operation uuid;
 contact uuid; account uuid; person uuid; student uuid; ids jsonb:='{}'; student_ids jsonb:='{}'; value jsonb; lesson jsonb; service jsonb; teacher jsonb;
 binding public.operational_resource_bindings; enrollment uuid; series uuid; starts date; through_date date; answer jsonb; results jsonb:='[]'; name text;
BEGIN
 IF current_setting('transaction_isolation')<>'read committed' THEN RAISE EXCEPTION 'Enrollment requires read committed isolation'; END IF;
 LOCK TABLE public.operational_calendar_series,public.operational_calendar_segments,public.operational_calendar_occurrences,public.operational_calendar_changes IN SHARE ROW EXCLUSIVE MODE;
 LOCK TABLE public.tenant_memberships,public.roles,public.enrollments,public.students,public.people,public.instructors IN SHARE ROW EXCLUSIVE MODE;
 PERFORM public.operational_onboarding_owner(p_tenant,p_actor,p_auth_source);
 LOCK TABLE public.academy_workspaces IN SHARE ROW EXCLUSIVE MODE;
 LOCK TABLE public.operational_resource_bindings IN SHARE MODE;
 LOCK TABLE public.accounts,public.account_holders,public.student_accounts,public.native_enrollment_operations,public.native_enrollment_identities IN SHARE ROW EXCLUSIVE MODE;
 IF jsonb_typeof(p_proposal) IS DISTINCT FROM 'object' OR octet_length(p_proposal::text)>60000 OR
 (SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(p_proposal) k) IS DISTINCT FROM ARRAY['contact','lessons','operation_id','settings_revision','students']::text[] OR
 jsonb_typeof(p_proposal->'settings_revision') IS DISTINCT FROM 'number' OR coalesce(p_proposal->>'settings_revision','') !~ '^[0-9]{1,15}$' OR
 jsonb_typeof(p_proposal->'students') IS DISTINCT FROM 'array' OR jsonb_array_length(p_proposal->'students') NOT BETWEEN 1 AND 10 OR
 jsonb_typeof(p_proposal->'lessons') IS DISTINCT FROM 'array' OR jsonb_array_length(p_proposal->'lessons') NOT BETWEEN 1 AND 20 OR
 coalesce(p_proposal->>'operation_id','') !~ '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$'
 THEN RAISE EXCEPTION 'Invalid native enrollment proposal'; END IF;
 operation:=(p_proposal->>'operation_id')::uuid;
 IF EXISTS(SELECT 1 FROM public.native_enrollment_operations WHERE tenant_id=p_tenant AND operation_id=operation) THEN RAISE EXCEPTION 'Enrollment operation already saved; reconcile result'; END IF;
 SELECT * INTO school FROM public.academy_workspaces WHERE tenant_id=p_tenant;
 IF NOT FOUND OR school.state#>'{snapshot,data,demoSchool}' IS DISTINCT FROM 'false'::jsonb THEN RAISE EXCEPTION 'Saved live school settings required'; END IF;
 IF school.revision<>(p_proposal->>'settings_revision')::bigint THEN RAISE EXCEPTION 'Stale school settings revision'; END IF;
 setup:=school.state->'setup'; PERFORM public.validate_operational_setup(p_tenant,setup);
 zone:=setup#>>'{school,0,values,timezone}'; policy:=(setup#>>'{calendarPolicy,0,values,policy}')::jsonb;
 IF (SELECT count(*) FROM public.operational_calendar_series WHERE tenant_id=p_tenant)+jsonb_array_length(p_proposal->'lessons')>500 THEN RAISE EXCEPTION 'Calendar scope exceeds review limit'; END IF;
 IF EXISTS(SELECT 1 FROM public.operational_calendar_series WHERE tenant_id=p_tenant AND timezone<>zone) THEN RAISE EXCEPTION 'Mixed school timezones require review'; END IF;
 IF coalesce(trim(p_proposal#>>'{contact,email}'),'')='' AND coalesce(trim(p_proposal#>>'{contact,phone}'),'')='' THEN RAISE EXCEPTION 'Account holder contact details required'; END IF;
 IF p_proposal#>>'{contact,id}' LIKE 'account:%' THEN account:=substring(p_proposal#>>'{contact,id}' from 9)::uuid; IF NOT EXISTS(SELECT 1 FROM public.accounts WHERE tenant_id=p_tenant AND id=account) THEN RAISE EXCEPTION 'Account payer requires an existing school account'; END IF; contact:=NULL; ELSE contact:=public.native_enrollment_person(p_tenant,p_proposal->'contact'); END IF;
 -- More than one holder account needs explicit future account selection; never guess.
 IF (SELECT count(*) FROM public.account_holders h JOIN public.accounts a ON a.id=h.account_id AND a.tenant_id=h.tenant_id WHERE h.tenant_id=p_tenant AND h.person_id=contact)>1 THEN RAISE EXCEPTION 'Account selection requires review'; END IF;
 IF account IS NULL THEN SELECT h.account_id INTO account FROM public.account_holders h JOIN public.accounts a ON a.id=h.account_id AND a.tenant_id=h.tenant_id WHERE h.tenant_id=p_tenant AND h.person_id=contact; END IF;
 IF account IS NULL THEN
 INSERT INTO public.accounts(tenant_id,name,email,phone) VALUES(p_tenant,trim(concat_ws(' ',p_proposal#>>'{contact,firstName}',p_proposal#>>'{contact,lastName}')),nullif(p_proposal#>>'{contact,email}',''),nullif(p_proposal#>>'{contact,phone}','')) RETURNING id INTO account;
 INSERT INTO public.account_holders(tenant_id,account_id,person_id,relationship,is_primary) VALUES(p_tenant,account,contact,'Account holder',true);
 END IF;
 FOR value IN SELECT * FROM jsonb_array_elements(p_proposal->'students') LOOP
 IF ids ? (value->>'id') THEN RAISE EXCEPTION 'Duplicate student'; END IF;
 IF value->>'id'=p_proposal#>>'{contact,id}' THEN
 IF value IS DISTINCT FROM p_proposal->'contact' THEN RAISE EXCEPTION 'Contact and student details differ'; END IF;
 person:=contact;
 ELSE person:=public.native_enrollment_person(p_tenant,value); END IF;
 IF EXISTS(SELECT 1 FROM public.instructors WHERE tenant_id=p_tenant AND person_id=person) THEN RAISE EXCEPTION 'Staff learner enrollment requires separate review'; END IF;
 IF (SELECT count(*) FROM public.students WHERE tenant_id=p_tenant AND person_id=person)>1 THEN RAISE EXCEPTION 'Student identity ambiguous'; END IF;
 SELECT id INTO student FROM public.students WHERE tenant_id=p_tenant AND person_id=person AND account_id=account;
 IF student IS NULL AND EXISTS(SELECT 1 FROM public.students WHERE tenant_id=p_tenant AND person_id=person) THEN RAISE EXCEPTION 'Student account does not match selected holder'; END IF;
 IF student IS NULL THEN
 INSERT INTO public.students(tenant_id,person_id,account_id,client_status) VALUES(p_tenant,person,account,'active') RETURNING id INTO student;
 INSERT INTO public.student_accounts(student_id,account_id,relationship,is_primary) VALUES(student,account,CASE WHEN person=contact THEN 'Self' ELSE 'Dependent' END,true);
 END IF;
 ids:=ids || jsonb_build_object(value->>'id',person);student_ids:=student_ids || jsonb_build_object(value->>'id',student);
 END LOOP;
 FOR lesson IN SELECT * FROM jsonb_array_elements(p_proposal->'lessons') LOOP
 IF jsonb_typeof(lesson) IS DISTINCT FROM 'object' OR
 (SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(lesson) k) IS DISTINCT FROM ARRAY['duration_minutes','enrollment_id','format','frequency','lesson_time','level_id','location_id','room_id','series_id','service_id','starts_on','student_key','teacher_person_id','through_date']::text[] OR
 EXISTS(SELECT 1 FROM jsonb_each(lesson) x WHERE x.key<>'duration_minutes' AND jsonb_typeof(x.value)<>'string') OR
 jsonb_typeof(lesson->'duration_minutes') IS DISTINCT FROM 'number' OR coalesce(lesson->>'duration_minutes','') !~ '^[0-9]{1,3}$' OR
 (lesson->>'duration_minutes')::int NOT BETWEEN 5 AND 480 OR
 lesson->>'format' IS DISTINCT FROM 'private' OR nullif(trim(lesson->>'level_id'),'') IS NULL OR
 lesson->>'frequency' NOT IN ('Monthly subscription','À-la-carte') OR NOT(ids ? (lesson->>'student_key')) OR
 coalesce(lesson->>'lesson_time','') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]:00$' OR
 coalesce(lesson->>'starts_on','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' OR coalesce(lesson->>'through_date','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
 THEN RAISE EXCEPTION 'Invalid native lesson proposal'; END IF;
 enrollment:=(lesson->>'enrollment_id')::uuid;series:=(lesson->>'series_id')::uuid;person:=(ids->>(lesson->>'student_key'))::uuid;student:=(student_ids->>(lesson->>'student_key'))::uuid;
 starts:=(lesson->>'starts_on')::date;through_date:=(lesson->>'through_date')::date;
 IF enrollment IS NULL OR series IS NULL OR starts<(current_timestamp AT TIME ZONE zone)::date OR through_date<starts OR through_date>starts+366 OR
 (lesson->>'frequency'='À-la-carte' AND starts<>through_date) THEN RAISE EXCEPTION 'Invalid enrollment horizon'; END IF;
 SELECT x INTO service FROM jsonb_array_elements(setup->'services') x WHERE x->>'id'=lesson->>'service_id';
 IF service IS NULL OR coalesce(service#>>'{values,bookingKind}','lesson')<>'lesson' OR
 NOT ((service#>>'{values,formats}')::jsonb ? 'private') OR NOT (coalesce(nullif(service#>>'{values,levelIds}',''),'[]')::jsonb ? (lesson->>'level_id')) OR nullif(trim(setup#>>ARRAY['school','0','values',lesson->>'level_id']),'') IS NULL OR
 NOT EXISTS(SELECT 1 FROM unnest(string_to_array(service#>>'{values,durations}',',')) d WHERE trim(d)=(lesson->>'duration_minutes')) OR
 nullif(trim(service#>>'{values,name}'),'') IS NULL THEN RAISE EXCEPTION 'Verified private service and duration required'; END IF;
 SELECT x INTO teacher FROM jsonb_array_elements(setup->'teachers') x WHERE x->>'id'=lesson->>'teacher_person_id';
 -- Current qualification is a native instructor record plus explicit saved service assignment, not a matching name.
 IF teacher IS NULL OR NOT (coalesce(nullif(teacher#>>'{values,serviceIds}',''),'[]')::jsonb ? (lesson->>'service_id')) OR
 (SELECT count(*) FROM public.instructors i JOIN public.people p ON p.id=i.person_id AND p.tenant_id=i.tenant_id WHERE i.tenant_id=p_tenant AND p.id=(lesson->>'teacher_person_id')::uuid AND lower(coalesce(p.custom_fields->>'staff_status','active')) NOT IN ('sunset','inactive','ended','archived'))<>1 THEN RAISE EXCEPTION 'Instructor service qualification requires review'; END IF;
 SELECT * INTO binding FROM public.operational_resource_bindings WHERE tenant_id=p_tenant AND location_id=lesson->>'location_id' AND room_id=lesson->>'room_id';
 IF NOT FOUND THEN RAISE EXCEPTION 'Room identity requires owner review'; END IF;
 name:=service#>>'{values,name}';
 INSERT INTO public.enrollments(id,tenant_id,student_id,status,instrument,service_type,plan_name,instructor_person_id,lesson_day,lesson_time,custom_fields)
 VALUES(enrollment,p_tenant,student,'active',name,'private',CASE WHEN lesson->>'frequency'='À-la-carte' THEN 'Single lesson' ELSE 'Ongoing subscription' END,(lesson->>'teacher_person_id')::uuid,trim(to_char(starts,'Day')),lesson->>'lesson_time',
 jsonb_build_object('origin','native_enrollment_v1','operation_id',operation,'status','active','duration',(lesson->>'duration_minutes')::int,'service_id',lesson->>'service_id','level_id',lesson->>'level_id','level',setup#>>ARRAY['school','0','values',lesson->>'level_id'],'lesson_format','private','payment_status','not_collected','registration_status','required'));
 INSERT INTO public.operational_calendar_series(id,tenant_id,enrollment_id,student_id,source_subscription_id,source_client_id,source_staff_id,source_evidence,proposal_sha256,timezone,starts_on,through_date)
 VALUES(series,p_tenant,enrollment,student,'native:enrollment:'||enrollment::text,'native:person:'||person::text,'native:person:'||(lesson->>'teacher_person_id'),jsonb_build_object('kind','native_enrollment_v1','operation_id',operation,'actor_membership_id',p_actor),encode(sha256(convert_to(p_proposal::text,'UTF8')),'hex'),zone,starts,through_date);
 INSERT INTO public.native_enrollment_identities(enrollment_id,tenant_id,operation_id,student_id,person_id,account_id,teacher_person_id,series_id)
 VALUES(enrollment,p_tenant,operation,student,person,account,(lesson->>'teacher_person_id')::uuid,series);
 INSERT INTO public.operational_calendar_segments VALUES(series,starts,extract(dow FROM starts)::int,(lesson->>'lesson_time')::time,(lesson->>'duration_minutes')::int,(lesson->>'teacher_person_id')::uuid,binding.calendar_location,binding.calendar_room);
 INSERT INTO public.operational_calendar_occurrences(tenant_id,series_id,original_date,wall_start,duration_minutes,teacher_person_id,location,room)
 SELECT p_tenant,series,d::date,d::date+(lesson->>'lesson_time')::time,(lesson->>'duration_minutes')::int,(lesson->>'teacher_person_id')::uuid,binding.calendar_location,binding.calendar_room FROM generate_series(starts::timestamp,through_date::timestamp,interval '1 day') d WHERE extract(dow FROM d)=extract(dow FROM starts);
 IF policy IS NOT NULL THEN policy:=jsonb_set(policy,'{series}',(policy->'series')||jsonb_build_array(jsonb_build_object('series_id',series,'service_id',lesson->>'service_id','required_people',2))); END IF;
 END LOOP;
 IF EXISTS(SELECT 1 FROM jsonb_object_keys(ids) k WHERE NOT EXISTS(SELECT 1 FROM jsonb_array_elements(p_proposal->'lessons') l WHERE l->>'student_key'=k)) THEN RAISE EXCEPTION 'Every student needs a lesson'; END IF;
 IF policy IS NOT NULL THEN setup:=jsonb_set(setup,'{calendarPolicy,0,values,policy}',to_jsonb(policy::text)); END IF;
 UPDATE public.academy_workspaces SET state=jsonb_set(state,'{setup}',setup),revision=revision+1,updated_by=p_actor,updated_at=now() WHERE tenant_id=p_tenant;
 FOR lesson IN SELECT * FROM jsonb_array_elements(p_proposal->'lessons') LOOP
 series:=(lesson->>'series_id')::uuid;student:=(student_ids->>(lesson->>'student_key'))::uuid;person:=(ids->>(lesson->>'student_key'))::uuid;
 PERFORM public.validate_operational_reservations(p_tenant,series);
 IF EXISTS(SELECT 1 FROM public.operational_calendar_occurrences a JOIN public.operational_calendar_occurrences b ON a.id<>b.id AND a.tenant_id=b.tenant_id JOIN public.operational_calendar_series bs ON bs.id=b.series_id WHERE a.series_id=series AND a.status='confirmed' AND b.status='confirmed' AND (a.teacher_person_id=b.teacher_person_id OR (a.location=b.location AND a.room=b.room) OR student=bs.student_id) AND tsrange(a.wall_start,a.wall_start+a.duration_minutes*interval '1 minute','[)') && tsrange(b.wall_start,b.wall_start+b.duration_minutes*interval '1 minute','[)')) THEN RAISE EXCEPTION 'Calendar resource overlap'; END IF;
 results:=results||jsonb_build_array(jsonb_build_object('enrollment_id',lesson->>'enrollment_id','person_id',person,'student_id',student,'series',public.read_operational_calendar_series(p_tenant,p_actor,p_auth_source,series)));
 END LOOP;
 answer:=jsonb_build_object('operation_id',operation,'account_id',account,'contact_person_id',contact,'settings_revision',school.revision+1,'registration_status','required','payment_status','not_collected','enrollments',results);
 INSERT INTO public.native_enrollment_operations VALUES(p_tenant,operation,p_actor,p_auth_source,p_proposal,answer,now());
 RETURN answer;
END;
$function$;
  end if;
end $guard$;

do $guard$
begin
  if not exists (
    select 1
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname = 'native_enrollment_gateway'
      and oidvectortypes(p.proargtypes) = 'uuid, uuid, text, text, jsonb, text, uuid'
  ) then
CREATE OR REPLACE FUNCTION public.native_enrollment_gateway(p_tenant uuid, p_actor uuid, p_auth_source text, p_action text, p_proposal jsonb DEFAULT NULL::jsonb, p_fingerprint text DEFAULT NULL::text, p_operation uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE review jsonb;previous public.native_enrollment_operations;draft public.native_enrollment_drafts;
BEGIN
 IF current_setting('transaction_isolation')<>'read committed' THEN RAISE EXCEPTION 'Enrollment requires read committed isolation'; END IF;
 PERFORM public.operational_onboarding_owner(p_tenant,p_actor,p_auth_source);
 IF p_action='inputs' THEN RETURN public.native_enrollment_inputs(p_tenant,p_actor,p_auth_source);
 ELSIF p_action='preview' THEN RETURN public.preview_native_enrollment(p_tenant,p_actor,p_auth_source,p_proposal);
 ELSIF p_action='apply' THEN
 LOCK TABLE public.operational_calendar_series,public.operational_calendar_segments,public.operational_calendar_occurrences,public.operational_calendar_changes IN SHARE ROW EXCLUSIVE MODE;
 LOCK TABLE public.tenant_memberships,public.roles,public.enrollments,public.students,public.people,public.instructors IN SHARE ROW EXCLUSIVE MODE;
 PERFORM public.operational_onboarding_owner(p_tenant,p_actor,p_auth_source);
 LOCK TABLE public.academy_workspaces IN SHARE ROW EXCLUSIVE MODE;
 LOCK TABLE public.operational_resource_bindings IN SHARE MODE;
 LOCK TABLE public.accounts,public.account_holders,public.student_accounts,public.native_enrollment_operations,public.native_enrollment_identities IN SHARE ROW EXCLUSIVE MODE;
 SELECT * INTO previous FROM public.native_enrollment_operations WHERE tenant_id=p_tenant AND operation_id=(p_proposal->>'operation_id')::uuid;
 IF FOUND THEN
 IF previous.actor_membership_id<>p_actor OR previous.auth_source<>p_auth_source OR previous.proposal IS DISTINCT FROM p_proposal THEN RAISE EXCEPTION 'Enrollment operation changed'; END IF;
 RETURN previous.result;END IF;
 review:=public.preview_native_enrollment(p_tenant,p_actor,p_auth_source,p_proposal);
 IF p_fingerprint IS NULL OR p_fingerprint IS DISTINCT FROM review->>'fingerprint' THEN RAISE EXCEPTION 'Enrollment preview changed; review again'; END IF;
 RETURN public.create_native_enrollment(p_tenant,p_actor,p_auth_source,p_proposal);
 ELSIF p_action='result' THEN
 SELECT * INTO previous FROM public.native_enrollment_operations WHERE tenant_id=p_tenant AND operation_id=p_operation AND actor_membership_id=p_actor AND auth_source=p_auth_source;
 IF NOT FOUND THEN RETURN jsonb_build_object('saved',false); END IF;
 RETURN jsonb_build_object('saved',true,'proposal',previous.proposal,'result',previous.result);
 ELSIF p_action='draft_read' THEN
 SELECT * INTO draft FROM public.native_enrollment_drafts WHERE tenant_id=p_tenant AND id=p_operation AND actor_membership_id=p_actor;
 IF NOT FOUND THEN RETURN jsonb_build_object('revision',0,'record',NULL); END IF;
 RETURN jsonb_build_object('revision',draft.revision,'record',draft.record);
 ELSIF p_action='draft_save' THEN
 LOCK TABLE public.native_enrollment_drafts IN SHARE ROW EXCLUSIVE MODE;
 IF p_operation IS NULL OR jsonb_typeof(p_proposal) IS DISTINCT FROM 'object' OR octet_length(p_proposal::text)>60000 OR jsonb_typeof(p_proposal->'record') IS DISTINCT FROM 'object' OR coalesce(p_proposal->>'revision','') !~ '^[0-9]{1,15}$' THEN RAISE EXCEPTION 'Invalid enrollment draft'; END IF;
 SELECT * INTO draft FROM public.native_enrollment_drafts WHERE tenant_id=p_tenant AND id=p_operation;
 IF FOUND AND (draft.actor_membership_id<>p_actor OR draft.revision<>(p_proposal->>'revision')::bigint) THEN RAISE EXCEPTION 'Stale enrollment draft'; END IF;
 IF NOT FOUND AND (p_proposal->>'revision')::bigint<>0 THEN RAISE EXCEPTION 'Stale enrollment draft'; END IF;
 INSERT INTO public.native_enrollment_drafts VALUES(p_tenant,p_operation,p_actor,(p_proposal->>'revision')::bigint+1,p_proposal->'record',now()) ON CONFLICT(tenant_id,id) DO UPDATE SET revision=excluded.revision,record=excluded.record,updated_at=excluded.updated_at;
 RETURN jsonb_build_object('revision',(p_proposal->>'revision')::bigint+1);
 END IF;
 RAISE EXCEPTION 'Explicit enrollment action required';
END;
$function$;
  end if;
end $guard$;

do $guard$
begin
  if not exists (
    select 1
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname = 'native_enrollment_inputs'
      and oidvectortypes(p.proargtypes) = 'uuid, uuid, text'
  ) then
CREATE OR REPLACE FUNCTION public.native_enrollment_inputs(p_tenant uuid, p_actor uuid, p_auth_source text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE school jsonb;
BEGIN
 LOCK TABLE public.operational_calendar_series,public.operational_calendar_segments,public.operational_calendar_occurrences,public.operational_calendar_changes IN SHARE ROW EXCLUSIVE MODE;
 LOCK TABLE public.tenant_memberships,public.roles,public.enrollments,public.students,public.people,public.instructors IN SHARE MODE;
 PERFORM public.operational_onboarding_owner(p_tenant,p_actor,p_auth_source);
 school:=public.operational_onboarding_gateway(p_tenant,p_actor,p_auth_source,'read');
 LOCK TABLE public.accounts,public.account_holders,public.student_accounts IN SHARE MODE;
 IF (SELECT count(*) FROM public.people WHERE tenant_id=p_tenant)>10000 OR (SELECT count(*) FROM public.operational_calendar_occurrences WHERE tenant_id=p_tenant)>50000 OR (SELECT count(*) FROM public.operational_calendar_series WHERE tenant_id=p_tenant)>500 THEN RAISE EXCEPTION 'Enrollment input scope exceeds review limit'; END IF;
 RETURN jsonb_build_object('school',school,'people',coalesce((SELECT jsonb_agg(jsonb_build_object('id',p.id,'first_name',p.first_name,'last_name',p.last_name,'email',p.email,'phone',p.phone,'date_of_birth',p.date_of_birth,'custom_fields',jsonb_build_object('staff_status',p.custom_fields->>'staff_status')) ORDER BY p.id) FROM public.people p WHERE tenant_id=p_tenant),'[]'::jsonb),'students',coalesce((SELECT jsonb_agg(jsonb_build_object('id',p.id,'person_id',p.person_id,'account_id',p.account_id) ORDER BY p.id) FROM public.students p WHERE tenant_id=p_tenant),'[]'::jsonb),'holders',coalesce((SELECT jsonb_agg(jsonb_build_object('person_id',p.person_id,'account_id',p.account_id) ORDER BY p.person_id,p.account_id) FROM public.account_holders p WHERE tenant_id=p_tenant),'[]'::jsonb),'instructors',coalesce((SELECT jsonb_agg(jsonb_build_object('person_id',p.person_id) ORDER BY p.id) FROM public.instructors p WHERE tenant_id=p_tenant),'[]'::jsonb),'series',coalesce((SELECT jsonb_agg(jsonb_build_object('id',p.id,'student_id',p.student_id) ORDER BY p.id) FROM public.operational_calendar_series p WHERE tenant_id=p_tenant),'[]'::jsonb),'occurrences',coalesce((SELECT jsonb_agg(jsonb_build_object('series_id',p.series_id,'teacher_person_id',p.teacher_person_id,'wall_start',p.wall_start,'duration_minutes',p.duration_minutes,'location',p.location,'room',p.room,'status',p.status) ORDER BY p.id) FROM public.operational_calendar_occurrences p WHERE tenant_id=p_tenant AND status='confirmed'),'[]'::jsonb));
END;
$function$;
  end if;
end $guard$;

do $guard$
begin
  if not exists (
    select 1
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname = 'native_enrollment_person'
      and oidvectortypes(p.proargtypes) = 'uuid, jsonb'
  ) then
CREATE OR REPLACE FUNCTION public.native_enrollment_person(p_tenant uuid, p_value jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE found_person public.people;result uuid;
BEGIN
 IF jsonb_typeof(p_value) IS DISTINCT FROM 'object' OR (SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(p_value) k) IS DISTINCT FROM ARRAY['activeTeacher','birthday','email','firstName','id','lastName','phone']::text[] OR EXISTS(SELECT 1 FROM jsonb_each(p_value) WHERE key<>'activeTeacher' AND jsonb_typeof(value)<>'string') OR p_value->'activeTeacher' IS DISTINCT FROM 'false'::jsonb OR length(trim(p_value->>'firstName')) NOT BETWEEN 1 AND 100 OR length(trim(p_value->>'lastName')) NOT BETWEEN 1 AND 100 OR length(p_value->>'email')>254 OR length(p_value->>'phone')>254 OR (p_value->>'email'<>'' AND p_value->>'email' !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$') OR (p_value->>'birthday'<>'' AND ((p_value->>'birthday')::date>current_date OR (p_value->>'birthday')::date<'1900-01-01')) THEN RAISE EXCEPTION 'Invalid enrollment person'; END IF;
 IF p_value->>'id' ~ '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$' THEN
 SELECT * INTO found_person FROM public.people WHERE tenant_id=p_tenant AND id=(p_value->>'id')::uuid;
 IF NOT FOUND OR found_person.first_name IS DISTINCT FROM p_value->>'firstName' OR found_person.last_name IS DISTINCT FROM p_value->>'lastName' OR coalesce(found_person.email,'') IS DISTINCT FROM p_value->>'email' OR coalesce(found_person.phone,'') IS DISTINCT FROM p_value->>'phone' OR coalesce(found_person.date_of_birth::text,'') IS DISTINCT FROM p_value->>'birthday' THEN RAISE EXCEPTION 'Selected person changed; reload enrollment'; END IF;
 RETURN found_person.id;
 ELSIF p_value->>'id' ~ '^local-[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$' THEN
 INSERT INTO public.people(tenant_id,first_name,last_name,email,phone,date_of_birth,custom_fields) VALUES(p_tenant,trim(p_value->>'firstName'),trim(p_value->>'lastName'),nullif(p_value->>'email',''),nullif(p_value->>'phone',''),nullif(p_value->>'birthday','')::date,'{}') RETURNING id INTO result;
 RETURN result;
 END IF;
 RAISE EXCEPTION 'Invalid enrollment identity';
END;
$function$;
  end if;
end $guard$;

do $guard$
begin
  if not exists (
    select 1
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname = 'operational_onboarding_owner'
      and oidvectortypes(p.proargtypes) = 'uuid, uuid, text'
  ) then
CREATE OR REPLACE FUNCTION public.operational_onboarding_owner(p_tenant uuid, p_actor uuid, p_auth_source text)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
 IF p_auth_source IS NULL OR p_auth_source NOT IN ('supabase','legacy') OR NOT EXISTS(SELECT 1 FROM public.tenant_memberships m JOIN public.roles r ON r.id=m.role_id AND r.tenant_id=m.tenant_id WHERE m.id=p_actor AND m.tenant_id=p_tenant AND r.key='owner' AND ((p_auth_source='supabase' AND m.status='active') OR (p_auth_source='legacy' AND m.legacy_access_enabled IS TRUE AND m.status IN ('unclaimed','invited','active')))) THEN RAISE EXCEPTION 'School owner authorization required'; END IF;
END;
$function$;
  end if;
end $guard$;

do $guard$
begin
  if not exists (
    select 1
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname = 'preview_native_enrollment'
      and oidvectortypes(p.proargtypes) = 'uuid, uuid, text, jsonb'
  ) then
CREATE OR REPLACE FUNCTION public.preview_native_enrollment(p_tenant uuid, p_actor uuid, p_auth_source text, p_proposal jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE result jsonb;basis jsonb;
BEGIN
 LOCK TABLE public.operational_calendar_series,public.operational_calendar_segments,public.operational_calendar_occurrences,public.operational_calendar_changes IN SHARE ROW EXCLUSIVE MODE;
 LOCK TABLE public.tenant_memberships,public.roles,public.enrollments,public.students,public.people,public.instructors IN SHARE ROW EXCLUSIVE MODE;
 PERFORM public.operational_onboarding_owner(p_tenant,p_actor,p_auth_source);
 LOCK TABLE public.academy_workspaces IN SHARE ROW EXCLUSIVE MODE;
 LOCK TABLE public.operational_resource_bindings IN SHARE MODE;
 LOCK TABLE public.accounts,public.account_holders,public.student_accounts,public.native_enrollment_operations,public.native_enrollment_identities IN SHARE ROW EXCLUSIVE MODE;
 SELECT jsonb_build_object('proposal',p_proposal,'school',(SELECT to_jsonb(w) FROM public.academy_workspaces w WHERE tenant_id=p_tenant),'people',(SELECT jsonb_agg(to_jsonb(p) ORDER BY id) FROM public.people p WHERE tenant_id=p_tenant),'students',(SELECT jsonb_agg(to_jsonb(p) ORDER BY id) FROM public.students p WHERE tenant_id=p_tenant),'accounts',(SELECT jsonb_agg(to_jsonb(p) ORDER BY id) FROM public.accounts p WHERE tenant_id=p_tenant),'holders',(SELECT jsonb_agg(to_jsonb(p) ORDER BY account_id,person_id) FROM public.account_holders p WHERE tenant_id=p_tenant),'instructors',(SELECT jsonb_agg(to_jsonb(p) ORDER BY id) FROM public.instructors p WHERE tenant_id=p_tenant),'bindings',(SELECT jsonb_agg(to_jsonb(p) ORDER BY location_id,room_id) FROM public.operational_resource_bindings p WHERE tenant_id=p_tenant),'series',(SELECT jsonb_agg(to_jsonb(p) ORDER BY id) FROM public.operational_calendar_series p WHERE tenant_id=p_tenant),'occurrences',(SELECT jsonb_agg(to_jsonb(p) ORDER BY id) FROM public.operational_calendar_occurrences p WHERE tenant_id=p_tenant)) INTO basis;
 BEGIN
 result:=public.create_native_enrollment(p_tenant,p_actor,p_auth_source,p_proposal);
 result:=result||jsonb_build_object('version',1,'fingerprint',encode(sha256(convert_to(basis::text,'UTF8')),'hex'));
 RAISE EXCEPTION USING ERRCODE='P0E01',MESSAGE='Rollback enrollment preview';
 EXCEPTION WHEN SQLSTATE 'P0E01' THEN NULL;END;
 RETURN result;
END;
$function$;
  end if;
end $guard$;

do $guard$
begin
  if not exists (
    select 1
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname = 'operational_onboarding_gateway'
      and oidvectortypes(p.proargtypes) = 'uuid, uuid, text, text, bigint, jsonb'
  ) then
CREATE OR REPLACE FUNCTION public.operational_onboarding_gateway(p_tenant uuid, p_actor uuid, p_auth_source text, p_action text, p_revision bigint DEFAULT NULL::bigint, p_setup jsonb DEFAULT NULL::jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
DECLARE school public.academy_workspaces; loc jsonb; room jsonb;
BEGIN
 IF current_setting('transaction_isolation')<>'read committed' THEN RAISE EXCEPTION 'School settings require read committed isolation'; END IF;
 PERFORM public.operational_onboarding_owner(p_tenant,p_actor,p_auth_source);
 LOCK TABLE public.operational_calendar_series,public.operational_calendar_segments,public.operational_calendar_occurrences,public.operational_calendar_changes IN SHARE ROW EXCLUSIVE MODE;
 LOCK TABLE public.tenant_memberships,public.roles,public.enrollments,public.students,public.people,public.instructors IN SHARE MODE;
 PERFORM public.operational_onboarding_owner(p_tenant,p_actor,p_auth_source);
 IF p_action NOT IN ('read','save') OR p_action IS NULL THEN RAISE EXCEPTION 'Invalid onboarding action'; END IF;
 LOCK TABLE public.academy_workspaces IN SHARE ROW EXCLUSIVE MODE;
 SELECT * INTO school FROM public.academy_workspaces WHERE tenant_id=p_tenant FOR UPDATE;
 IF school.state IS NOT NULL AND (school.state#>'{snapshot,data,demoSchool}' IS DISTINCT FROM 'false'::jsonb AND school.state#>'{snapshot,data,demoSchool}' IS NOT NULL) THEN RAISE EXCEPTION 'Sample records cannot become a live school'; END IF;
 IF p_action='read' THEN
 RETURN jsonb_build_object('revision',coalesce(school.revision,0),'setup',school.state->'setup','instructors',coalesce((SELECT jsonb_agg(jsonb_build_object('id',p.id,'name',coalesce(nullif(trim(concat_ws(' ',to_jsonb(p)->>'first_name',to_jsonb(p)->>'last_name')),''),p.id::text))) FROM public.instructors i JOIN public.people p ON p.id=i.person_id AND p.tenant_id=i.tenant_id WHERE i.tenant_id=p_tenant AND lower(coalesce(p.custom_fields->>'staff_status','active')) NOT IN ('sunset','inactive','ended','archived')),'[]'::jsonb),'series',coalesce((SELECT jsonb_agg(jsonb_build_object('id',id,'source_subscription_id',source_subscription_id,'starts_on',starts_on,'through_date',through_date)) FROM public.operational_calendar_series WHERE tenant_id=p_tenant),'[]'::jsonb),'bindings',coalesce((SELECT jsonb_agg(to_jsonb(b)-ARRAY['tenant_id','reviewed_by','reviewed_at']) FROM public.operational_resource_bindings b WHERE b.tenant_id=p_tenant),'[]'::jsonb));
 END IF;
 IF p_revision IS NULL OR p_revision<0 THEN RAISE EXCEPTION 'Revision required'; END IF;
 IF coalesce(school.revision,0)<>p_revision THEN RETURN jsonb_build_object('conflict',true,'revision',school.revision); END IF;
 PERFORM public.validate_operational_setup(p_tenant,p_setup);
 FOR loc IN SELECT * FROM jsonb_array_elements(p_setup->'locations') LOOP
 FOR room IN SELECT * FROM jsonb_array_elements(loc->'rooms') LOOP
 IF nullif(trim(room->>'calendarLocation'),'') IS NOT NULL AND nullif(trim(room->>'calendarRoom'),'') IS NOT NULL THEN
 IF EXISTS(SELECT 1 FROM public.operational_resource_bindings WHERE tenant_id=p_tenant AND location_id=loc->>'id' AND room_id=room->>'id' AND (calendar_location<>room->>'calendarLocation' OR calendar_room<>room->>'calendarRoom')) THEN RAISE EXCEPTION 'Existing resource binding requires separate identity migration'; END IF;
 INSERT INTO public.operational_resource_bindings(tenant_id,location_id,room_id,calendar_location,calendar_room,reviewed_by) VALUES(p_tenant,loc->>'id',room->>'id',room->>'calendarLocation',room->>'calendarRoom',p_actor) ON CONFLICT(tenant_id,location_id,room_id) DO NOTHING;
 END IF;END LOOP;END LOOP;
 INSERT INTO public.academy_workspaces(tenant_id,revision,state,updated_by) VALUES(p_tenant,1,jsonb_build_object('version',1,'snapshot',jsonb_build_object('data',jsonb_build_object('demoSchool',false,'students','[]'::jsonb,'accounts','[]'::jsonb,'lessons','[]'::jsonb),'makeups','{}'::jsonb),'setup',p_setup),p_actor) ON CONFLICT(tenant_id) DO UPDATE SET state=jsonb_set(coalesce(academy_workspaces.state,'{"version":1,"snapshot":{"data":{"demoSchool":false,"students":[],"accounts":[],"lessons":[]},"makeups":{}}}'::jsonb),'{setup}',p_setup),revision=academy_workspaces.revision+1,updated_at=now(),updated_by=p_actor;
 RETURN jsonb_build_object('revision',p_revision+1);
END;
$$;
  end if;
end $guard$;

do $guard$
begin
  if not exists (
    select 1
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname = 'validate_operational_reservations'
      and oidvectortypes(p.proargtypes) = 'uuid, uuid'
  ) then
CREATE OR REPLACE FUNCTION public.validate_operational_reservations(p_tenant uuid, p_series uuid) RETURNS void
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'public'
    AS $$
BEGIN
  PERFORM public.validate_operational_reservations_before_admin(p_tenant,p_series);
  PERFORM public.validate_operational_admin(p_tenant);
END;
$$;
  end if;
end $guard$;

do $guard$
begin
  if not exists (
    select 1
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname = 'validate_operational_setup'
      and oidvectortypes(p.proargtypes) = 'uuid, jsonb'
  ) then
CREATE OR REPLACE FUNCTION public.validate_operational_setup(p_tenant uuid, p_setup jsonb) RETURNS void
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'public'
    AS $_$
DECLARE loc jsonb; room jsonb; teacher jsonb; block jsonb; item jsonb; policy jsonb; zone text; ids text[]:=ARRAY[]::text[];location_ids text[]:=ARRAY[]::text[];teacher_ids text[]:=ARRAY[]::text[];service_ids text[];
BEGIN
 IF jsonb_typeof(p_setup) IS DISTINCT FROM 'object' OR octet_length(p_setup::text)>2000000 THEN RAISE EXCEPTION 'Invalid school setup'; END IF;
 FOREACH zone IN ARRAY ARRAY['school','locations','teachers','services','policies'] LOOP
 IF jsonb_typeof(p_setup->zone) IS DISTINCT FROM 'array' OR jsonb_array_length(p_setup->zone)>1000 THEN RAISE EXCEPTION 'Invalid setup section'; END IF;
 END LOOP;
 IF jsonb_array_length(p_setup->'school')<>1 THEN RAISE EXCEPTION 'One school timezone required'; END IF;
 zone:=p_setup#>>'{school,0,values,timezone}';
 IF zone IS NULL OR position('/' IN zone)=0 OR NOT EXISTS(SELECT 1 FROM pg_timezone_names WHERE name=zone) THEN RAISE EXCEPTION 'Verified school timezone required'; END IF;
 SELECT coalesce(array_agg(x->>'id'),ARRAY[]::text[]) INTO service_ids FROM jsonb_array_elements(p_setup->'services') x;
 IF cardinality(service_ids)<>(SELECT count(DISTINCT x) FROM unnest(service_ids) x) OR EXISTS(SELECT 1 FROM unnest(service_ids) x WHERE x IS NULL OR length(trim(x))=0) THEN RAISE EXCEPTION 'Service identities must be unique'; END IF;
 FOR loc IN SELECT * FROM jsonb_array_elements(p_setup->'locations') LOOP
 IF nullif(trim(loc->>'id'),'') IS NULL OR loc->>'id'=ANY(location_ids) OR nullif(trim(loc#>>'{values,name}'),'') IS NULL OR jsonb_typeof(loc->'rooms') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Invalid location identity'; END IF;
 location_ids:=array_append(location_ids,loc->>'id');
 FOR room IN SELECT * FROM jsonb_array_elements(loc->'rooms') LOOP
 IF nullif(trim(room->>'id'),'') IS NULL OR room->>'id'=ANY(ids) OR nullif(trim(room->>'name'),'') IS NULL OR length(room->>'name')>200 THEN RAISE EXCEPTION 'Invalid or duplicate room identity'; END IF;
 ids:=array_append(ids,room->>'id');
 IF coalesce(room->>'capacity','')<>'' AND (room->>'capacity' !~ '^[1-9][0-9]{0,5}$' OR jsonb_typeof(room->'capacity')<>'string') THEN RAISE EXCEPTION 'Invalid room capacity'; END IF;
 IF jsonb_typeof(room->'serviceIds') IS DISTINCT FROM 'array' OR EXISTS(SELECT 1 FROM jsonb_array_elements_text(room->'serviceIds') x WHERE NOT x=ANY(service_ids)) OR (room ? 'allServices' AND jsonb_typeof(room->'allServices')<>'boolean') THEN RAISE EXCEPTION 'Invalid room services'; END IF;
 END LOOP;END LOOP;
 FOR teacher IN SELECT * FROM jsonb_array_elements(p_setup->'teachers') LOOP
 IF nullif(teacher->>'id','') IS NULL OR teacher->>'id'=ANY(teacher_ids) OR (SELECT count(*) FROM public.instructors i JOIN public.people p ON p.id=i.person_id AND p.tenant_id=i.tenant_id WHERE i.tenant_id=p_tenant AND p.id::text=teacher->>'id' AND lower(coalesce(p.custom_fields->>'staff_status','active')) NOT IN ('sunset','inactive','ended','archived'))<>1 THEN RAISE EXCEPTION 'Choose an active native instructor identity'; END IF;
 teacher_ids:=array_append(teacher_ids,teacher->>'id');
 FOR zone IN SELECT unnest(ARRAY['availability','availabilityWeeks','availabilityOverrides','timeOff']) LOOP
 IF coalesce(teacher#>>ARRAY['values',zone],'')<>'' THEN item:=(teacher#>>ARRAY['values',zone])::jsonb;
 IF jsonb_typeof(item)<>'array' OR jsonb_array_length(item)>1000 THEN RAISE EXCEPTION 'Invalid teacher availability'; END IF;
 END IF;END LOOP;
 FOR block IN SELECT * FROM jsonb_array_elements(coalesce(nullif(teacher#>>'{values,availability}',''),'[]')::jsonb) LOOP
 IF coalesce(block->>'day','') !~ '^[0-6]$' OR coalesce(block->>'from','') !~ '^[0-9]{1,4}$' OR coalesce(block->>'to','') !~ '^[0-9]{1,4}$' OR (block->>'from')::int<0 OR (block->>'to')::int>1440 OR (block->>'from')::int>=(block->>'to')::int THEN RAISE EXCEPTION 'Invalid weekly hours'; END IF;END LOOP;
 FOR item IN SELECT * FROM jsonb_array_elements(coalesce(nullif(teacher#>>'{values,availabilityWeeks}',''),'[]')::jsonb) LOOP
 IF coalesce(item->>'week','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' OR extract(isodow FROM (item->>'week')::date)<>1 OR jsonb_typeof(item->'blocks') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Invalid effective week'; END IF;
 FOR block IN SELECT * FROM jsonb_array_elements(item->'blocks') LOOP
 IF coalesce(block->>'day','') !~ '^[0-6]$' OR coalesce(block->>'from','') !~ '^[0-9]{1,4}$' OR coalesce(block->>'to','') !~ '^[0-9]{1,4}$' OR (block->>'from')::int<0 OR (block->>'to')::int>1440 OR (block->>'from')::int>=(block->>'to')::int THEN RAISE EXCEPTION 'Invalid effective hours'; END IF;END LOOP;END LOOP;
 FOR item IN SELECT * FROM jsonb_array_elements(coalesce(nullif(teacher#>>'{values,availabilityOverrides}',''),'[]')::jsonb) LOOP
 IF coalesce(item->>'date','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' OR (item->>'date')::date IS NULL OR jsonb_typeof(item->'blocks') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Invalid date override'; END IF;
 FOR block IN SELECT * FROM jsonb_array_elements(item->'blocks') LOOP
 IF coalesce(block->>'from','') !~ '^[0-9]{1,4}$' OR coalesce(block->>'to','') !~ '^[0-9]{1,4}$' OR (block->>'from')::int<0 OR (block->>'to')::int>1440 OR (block->>'from')::int>=(block->>'to')::int THEN RAISE EXCEPTION 'Invalid date hours'; END IF;END LOOP;END LOOP;
 FOR item IN SELECT * FROM jsonb_array_elements(coalesce(nullif(teacher#>>'{values,timeOff}',''),'[]')::jsonb) LOOP
 IF coalesce(item->>'start','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' OR coalesce(item->>'end','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' OR (item->>'end')::date<(item->>'start')::date OR jsonb_typeof(item->'allDay') IS DISTINCT FROM 'boolean' THEN RAISE EXCEPTION 'Invalid time off'; END IF;
 IF item->'allDay'='false'::jsonb AND (coalesce(item->>'from','') !~ '^[0-9]{1,4}$' OR coalesce(item->>'to','') !~ '^[0-9]{1,4}$' OR (item->>'from')::int<0 OR (item->>'to')::int>1440 OR (item->>'from')::int>=(item->>'to')::int) THEN RAISE EXCEPTION 'Invalid partial time off'; END IF;END LOOP;END LOOP;
 IF jsonb_typeof(p_setup->'calendarPolicy')='array' AND jsonb_array_length(p_setup->'calendarPolicy')=1 THEN
 policy:=(p_setup#>>'{calendarPolicy,0,values,policy}')::jsonb;
 IF policy->>'version' IS DISTINCT FROM '1' OR policy->>'capacity_unit' IS DISTINCT FROM 'everyone' OR jsonb_typeof(policy->'series') IS DISTINCT FROM 'array' OR jsonb_typeof(policy->'blocks') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Confirm all occupants count toward room capacity'; END IF;
 IF coalesce(policy->>'commitments_reviewed_from','')<>'' OR coalesce(policy->>'commitments_reviewed_through','')<>'' THEN
 IF (policy->>'commitments_reviewed_from')::date IS NULL OR (policy->>'commitments_reviewed_through')::date IS NULL OR (policy->>'commitments_reviewed_from')::date>(policy->>'commitments_reviewed_through')::date THEN RAISE EXCEPTION 'Invalid commitment review horizon'; END IF;END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(policy->'series') x GROUP BY x->>'series_id' HAVING count(*)>1) THEN RAISE EXCEPTION 'Duplicate session review'; END IF;
 FOR item IN SELECT * FROM jsonb_array_elements(policy->'series') LOOP
 IF NOT EXISTS(SELECT 1 FROM public.operational_calendar_series WHERE tenant_id=p_tenant AND id::text=item->>'series_id') OR NOT coalesce(item->>'service_id','')=ANY(service_ids) OR coalesce(item->>'required_people','') !~ '^[1-9][0-9]{0,5}$' THEN RAISE EXCEPTION 'Review native session, service and total occupants'; END IF;
 IF (item->>'required_people')::int<2 THEN RAISE EXCEPTION 'Student and instructor both occupy the room'; END IF;END LOOP;
 FOR block IN SELECT * FROM jsonb_array_elements(policy->'blocks') LOOP
 IF nullif(block->>'id','') IS NULL OR (block->>'start')::timestamp IS NULL OR (block->>'end')::timestamp IS NULL OR (block->>'start')::timestamp>=(block->>'end')::timestamp OR (coalesce(block->>'teacher_person_id','')='' AND coalesce(block->>'room_id','')='') THEN RAISE EXCEPTION 'Invalid external commitment'; END IF;
 IF coalesce(block->>'teacher_person_id','')<>'' AND NOT (block->>'teacher_person_id')=ANY(teacher_ids) THEN RAISE EXCEPTION 'Unknown commitment teacher'; END IF;
 IF coalesce(block->>'room_id','')<>'' AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(p_setup->'locations') l CROSS JOIN LATERAL jsonb_array_elements(l->'rooms') r WHERE l->>'id'=block->>'location_id' AND r->>'id'=block->>'room_id') THEN RAISE EXCEPTION 'Unknown commitment room'; END IF;END LOOP;
END IF;
END;
$_$;
  end if;
end $guard$;

-- The tables answer to the gateway alone.

revoke all on table public.native_enrollment_drafts from public, anon, authenticated, service_role;
revoke all on table public.native_enrollment_identities from public, anon, authenticated, service_role;
revoke all on table public.native_enrollment_operations from public, anon, authenticated, service_role;

-- The application reaches the enrolment functions through the API and nothing else.

revoke all on function public.create_native_enrollment(uuid, uuid, text, jsonb) from public, anon, authenticated;
revoke all on function public.create_native_group_enrollment(uuid, uuid, text, jsonb) from public, anon, authenticated;
revoke all on function public.create_native_private_enrollment(uuid, uuid, text, jsonb) from public, anon, authenticated;
revoke all on function public.native_enrollment_gateway(uuid, uuid, text, text, jsonb, text, uuid) from public, anon, authenticated;
revoke all on function public.native_enrollment_inputs(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.native_enrollment_person(uuid, jsonb) from public, anon, authenticated;
-- These helpers belong to onboarding and the calendar too, so the grants already made to signed-in
-- users stay as they are; a fresh database gets the closed default.

revoke all on function public.operational_onboarding_gateway(uuid, uuid, text, text, bigint, jsonb) from public;
revoke all on function public.operational_onboarding_owner(uuid, uuid, text) from public;
revoke all on function public.preview_native_enrollment(uuid, uuid, text, jsonb) from public, anon, authenticated;
revoke all on function public.validate_operational_reservations(uuid, uuid) from public;
revoke all on function public.validate_operational_setup(uuid, jsonb) from public;

grant execute on function public.create_native_enrollment(uuid, uuid, text, jsonb) to service_role;
grant execute on function public.create_native_group_enrollment(uuid, uuid, text, jsonb) to service_role;
grant execute on function public.create_native_private_enrollment(uuid, uuid, text, jsonb) to service_role;
grant execute on function public.native_enrollment_gateway(uuid, uuid, text, text, jsonb, text, uuid) to service_role;
grant execute on function public.native_enrollment_inputs(uuid, uuid, text) to service_role;
grant execute on function public.native_enrollment_person(uuid, jsonb) to service_role;
grant execute on function public.operational_onboarding_gateway(uuid, uuid, text, text, bigint, jsonb) to service_role;
grant execute on function public.operational_onboarding_owner(uuid, uuid, text) to service_role;
grant execute on function public.preview_native_enrollment(uuid, uuid, text, jsonb) to service_role;
grant execute on function public.validate_operational_reservations(uuid, uuid) to service_role;
grant execute on function public.validate_operational_setup(uuid, jsonb) to service_role;
