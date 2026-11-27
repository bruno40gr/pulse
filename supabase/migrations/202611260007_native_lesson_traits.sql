BEGIN;
-- Additive function upgrade; no catalogue seed or booking creation.
CREATE OR REPLACE FUNCTION public.create_native_enrollment(p_tenant uuid,p_actor uuid,p_auth_source text,p_proposal jsonb)
RETURNS jsonb LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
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
 contact:=public.native_enrollment_person(p_tenant,p_proposal->'contact');
 -- More than one holder account needs explicit future account selection; never guess.
 IF (SELECT count(*) FROM public.account_holders h JOIN public.accounts a ON a.id=h.account_id AND a.tenant_id=h.tenant_id WHERE h.tenant_id=p_tenant AND h.person_id=contact)>1 THEN RAISE EXCEPTION 'Account selection requires review'; END IF;
 SELECT h.account_id INTO account FROM public.account_holders h JOIN public.accounts a ON a.id=h.account_id AND a.tenant_id=h.tenant_id WHERE h.tenant_id=p_tenant AND h.person_id=contact;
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
 policy:=jsonb_set(policy,'{series}',(policy->'series')||jsonb_build_array(jsonb_build_object('series_id',series,'service_id',lesson->>'service_id','required_people',2)));
 END LOOP;
 IF EXISTS(SELECT 1 FROM jsonb_object_keys(ids) k WHERE NOT EXISTS(SELECT 1 FROM jsonb_array_elements(p_proposal->'lessons') l WHERE l->>'student_key'=k)) THEN RAISE EXCEPTION 'Every student needs a lesson'; END IF;
 setup:=jsonb_set(setup,'{calendarPolicy,0,values,policy}',to_jsonb(policy::text));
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
$$;
COMMIT;
