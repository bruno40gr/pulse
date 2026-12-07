BEGIN;

-- Local/unreleased foundation. Admin is scheduled work, never an enrollment,
-- absence, attendance record or permission grant. No seeds or feature enablement.
CREATE TABLE IF NOT EXISTS public.operational_admin_assignments (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES public.tenants(id),
  revision bigint NOT NULL DEFAULT 0 CHECK (revision>=0),
  timezone text NOT NULL,
  person_id uuid NOT NULL REFERENCES public.people(id),
  responsibility_id text NOT NULL,
  responsibility_name text NOT NULL,
  location_id text NOT NULL,
  room_id text NOT NULL,
  starts_on date NOT NULL,
  through_date date NOT NULL,
  starts_at time NOT NULL,
  duration_minutes int NOT NULL CHECK (duration_minutes BETWEEN 30 AND 960 AND duration_minutes%30=0),
  repeat text NOT NULL CHECK (repeat IN ('once','weekly')),
  include_ten_minute_break boolean NOT NULL,
  notes text NOT NULL CHECK (length(notes)<=2000),
  UNIQUE (tenant_id,id),
  CHECK (through_date BETWEEN starts_on AND starts_on+364),
  CHECK (repeat='weekly' OR through_date=starts_on),
  CHECK (extract(second FROM starts_at)=0 AND extract(minute FROM starts_at)::int%30=0),
  CHECK (starts_at>='06:00'::time AND extract(epoch FROM starts_at)/60+duration_minutes<=1320)
);
CREATE TABLE IF NOT EXISTS public.operational_admin_occurrences (
  tenant_id uuid NOT NULL,
  assignment_id uuid NOT NULL,
  date date NOT NULL,
  status text NOT NULL DEFAULT 'confirmed' CHECK (status IN ('confirmed','cancelled')),
  PRIMARY KEY (assignment_id,date),
  FOREIGN KEY (tenant_id,assignment_id) REFERENCES public.operational_admin_assignments(tenant_id,id)
);
CREATE TABLE IF NOT EXISTS public.operational_admin_changes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  assignment_id uuid NOT NULL,
  actor_membership_id uuid NOT NULL REFERENCES public.tenant_memberships(id),
  auth_source text NOT NULL CHECK (auth_source IN ('supabase','legacy')),
  changed_at timestamptz NOT NULL DEFAULT now(),
  reason text NOT NULL CHECK (length(trim(reason)) BETWEEN 1 AND 2000),
  before_image jsonb,
  after_image jsonb NOT NULL,
  FOREIGN KEY (tenant_id,assignment_id) REFERENCES public.operational_admin_assignments(tenant_id,id)
);
ALTER TABLE public.operational_admin_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.operational_admin_occurrences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.operational_admin_changes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.operational_admin_assignments,public.operational_admin_occurrences,public.operational_admin_changes FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.operational_admin_image(p_tenant uuid,p_assignment uuid)
RETURNS jsonb LANGUAGE sql STABLE SET search_path=pg_catalog,public AS $$
  SELECT to_jsonb(a)||jsonb_build_object('occurrences',coalesce((SELECT jsonb_agg(to_jsonb(o)-ARRAY['tenant_id','assignment_id'] ORDER BY date)
    FROM public.operational_admin_occurrences o WHERE o.tenant_id=a.tenant_id AND o.assignment_id=a.id),'[]'::jsonb))
  FROM public.operational_admin_assignments a WHERE a.tenant_id=p_tenant AND a.id=p_assignment;
$$;

-- One validation path for Admin writes, school/Staff settings changes and lesson
-- writers. Their existing calendar locks serialize all three before this runs.
CREATE OR REPLACE FUNCTION public.validate_operational_admin(p_tenant uuid)
RETURNS void LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
DECLARE setup jsonb; policy jsonb; zone text; a record; teacher jsonb; blocks jsonb;
  loc jsonb; room jsonb; item jsonb; d date; wall timestamp; ending timestamp;
  first_min int; last_min int; weekday int; count_rows int; session record; work record;
  previous_end timestamp; gap_start timestamp; free_from timestamp; rested boolean; run_minutes int;
  max_gap int;
BEGIN
  IF NOT EXISTS(SELECT 1 FROM public.operational_admin_assignments WHERE tenant_id=p_tenant) THEN RETURN; END IF;
  SELECT state->'setup' INTO setup FROM public.academy_workspaces WHERE tenant_id=p_tenant AND state#>'{snapshot,data,demoSchool}'='false'::jsonb;
  IF setup IS NULL THEN RAISE EXCEPTION 'Saved live school settings required'; END IF;
  PERFORM public.validate_operational_setup(p_tenant,setup);
  IF jsonb_typeof(setup->'adminResponsibilities') IS DISTINCT FROM 'array' OR jsonb_array_length(setup->'adminResponsibilities')>1000
    OR EXISTS(SELECT 1 FROM jsonb_array_elements(setup->'adminResponsibilities') r WHERE jsonb_typeof(r->'id') IS DISTINCT FROM 'string' OR nullif(trim(r->>'id'),'') IS NULL
      OR jsonb_typeof(r#>'{values,name}') IS DISTINCT FROM 'string' OR nullif(trim(r#>>'{values,name}'),'') IS NULL
      OR (r->'values' ? 'enabled' AND coalesce(r#>>'{values,enabled}','') NOT IN ('Yes','No')))
    OR EXISTS(SELECT 1 FROM jsonb_array_elements(setup->'adminResponsibilities') r GROUP BY r->>'id' HAVING count(*)>1)
  THEN RAISE EXCEPTION 'Valid unique Admin duties required'; END IF;
  IF EXISTS(SELECT 1 FROM public.operational_admin_assignments historical WHERE historical.tenant_id=p_tenant
    AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(setup->'adminResponsibilities') r WHERE r->>'id'=historical.responsibility_id)) THEN RAISE EXCEPTION 'Preserve historical Admin duty identity'; END IF;
  zone:=setup#>>'{school,0,values,timezone}'; policy:=(setup#>>'{calendarPolicy,0,values,policy}')::jsonb;
  IF (SELECT count(*) FROM public.operational_admin_occurrences WHERE tenant_id=p_tenant AND status='confirmed')>5000 THEN RAISE EXCEPTION 'Admin calendar exceeds review limit'; END IF;
  FOR a IN SELECT s.*,o.date FROM public.operational_admin_assignments s JOIN public.operational_admin_occurrences o ON o.assignment_id=s.id AND o.tenant_id=s.tenant_id
    WHERE s.tenant_id=p_tenant AND o.status='confirmed' ORDER BY o.date,s.id LOOP
    d:=a.date; wall:=d+a.starts_at; ending:=wall+a.duration_minutes*interval '1 minute';
    IF a.timezone IS DISTINCT FROM zone THEN RAISE EXCEPTION 'Admin timezone requires review'; END IF;
    IF d NOT BETWEEN a.starts_on AND a.through_date OR (a.repeat='weekly' AND extract(isodow FROM d)<>extract(isodow FROM a.starts_on)) THEN RAISE EXCEPTION 'Invalid Admin occurrence'; END IF;
    IF public.operational_calendar_unique_instant(ending,zone)-public.operational_calendar_unique_instant(wall,zone)<>a.duration_minutes*interval '1 minute' THEN RAISE EXCEPTION 'Admin crosses timezone transition'; END IF;
    IF nullif(policy->>'commitments_reviewed_from','') IS NULL OR nullif(policy->>'commitments_reviewed_through','') IS NULL OR d NOT BETWEEN (policy->>'commitments_reviewed_from')::date AND (policy->>'commitments_reviewed_through')::date THEN RAISE EXCEPTION 'Existing commitments must be reviewed through the Admin horizon'; END IF;
    SELECT t INTO teacher FROM jsonb_array_elements(setup->'teachers') t WHERE t->>'id'=a.person_id::text;
    IF teacher IS NULL OR teacher#>>'{values,canPerformAdmin}' IS DISTINCT FROM 'yes' THEN RAISE EXCEPTION 'Staff member is not eligible for administrative time'; END IF;
    IF NOT (coalesce(nullif(teacher#>>'{values,locationIds}',''),'[]')::jsonb ? a.location_id OR coalesce(teacher#>>'{values,location}','')=a.location_id) THEN RAISE EXCEPTION 'Staff member is not assigned to this location'; END IF;
    SELECT l INTO loc FROM jsonb_array_elements(setup->'locations') l WHERE l->>'id'=a.location_id;
    IF loc IS NULL THEN RAISE EXCEPTION 'Admin location unavailable'; END IF;
    IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(setup->'adminResponsibilities','[]')) r WHERE r->>'id'=a.responsibility_id) THEN RAISE EXCEPTION 'Preserve historical Admin duty identity'; END IF;
    -- Active labels are checked at creation. Archive/rename preserves booked work.
    IF EXISTS(SELECT 1 FROM public.enrollments e WHERE e.tenant_id=p_tenant AND e.instructor_person_id=a.person_id
      AND lower(coalesce(e.status,'active')) NOT IN ('cancelled','canceled','inactive','ended','archived')
      AND NOT EXISTS(SELECT 1 FROM public.operational_calendar_series s WHERE s.tenant_id=p_tenant AND s.enrollment_id=e.id)) THEN RAISE EXCEPTION 'Existing teaching commitments require reconciliation before Admin scheduling'; END IF;
    blocks:=coalesce(nullif(teacher#>>'{values,availability}',''),'[]')::jsonb;
    SELECT count(*) INTO count_rows FROM jsonb_array_elements(coalesce(nullif(teacher#>>'{values,availabilityWeeks}',''),'[]')::jsonb) x
      WHERE (x->>'week')::date=(SELECT max((w->>'week')::date) FROM jsonb_array_elements(coalesce(nullif(teacher#>>'{values,availabilityWeeks}',''),'[]')::jsonb) w WHERE (w->>'week')::date<=d);
    IF count_rows>1 THEN RAISE EXCEPTION 'Ambiguous effective availability'; END IF;
    IF count_rows=1 THEN SELECT x->'blocks' INTO blocks FROM jsonb_array_elements((teacher#>>'{values,availabilityWeeks}')::jsonb) x WHERE (x->>'week')::date<=d ORDER BY (x->>'week')::date DESC LIMIT 1; END IF;
    SELECT count(*) INTO count_rows FROM jsonb_array_elements(coalesce(nullif(teacher#>>'{values,availabilityOverrides}',''),'[]')::jsonb) x WHERE x->>'date'=d::text;
    IF count_rows>1 THEN RAISE EXCEPTION 'Ambiguous date availability'; END IF;
    IF count_rows=1 THEN SELECT x->'blocks' INTO blocks FROM jsonb_array_elements((teacher#>>'{values,availabilityOverrides}')::jsonb) x WHERE x->>'date'=d::text; END IF;
    first_min:=extract(epoch FROM a.starts_at)::int/60; last_min:=first_min+a.duration_minutes; weekday:=extract(isodow FROM d)::int-1;
    IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(blocks) b WHERE coalesce((b->>'day')::int,weekday)=weekday AND (b->>'from')::int<=first_min AND (b->>'to')::int>=last_min) THEN RAISE EXCEPTION 'Outside staff availability'; END IF;
    IF EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(nullif(teacher#>>'{values,timeOff}',''),'[]')::jsonb) x WHERE d BETWEEN (x->>'start')::date AND (x->>'end')::date
      AND (x->'allDay'='true'::jsonb OR int4range(first_min,last_min,'[)') && int4range((x->>'from')::int,(x->>'to')::int,'[)'))) THEN RAISE EXCEPTION 'Staff time off'; END IF;
    FOR item IN SELECT p->'values' FROM jsonb_array_elements(setup->'policies') p LOOP
      IF (nullif(item->>'start','') IS NOT NULL AND nullif(item->>'end','') IS NOT NULL AND d BETWEEN (item->>'start')::date AND (item->>'end')::date)
        OR EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(nullif(item->>'closures',''),'[]')::jsonb) c WHERE d BETWEEN (c->>'start')::date AND (c->>'end')::date AND c->>'location' IN ('all',a.location_id)) THEN RAISE EXCEPTION 'School or location is closed'; END IF;
    END LOOP;
    IF a.room_id<>'' THEN
      SELECT r INTO room FROM jsonb_array_elements(loc->'rooms') r WHERE r->>'id'=a.room_id;
      IF room IS NULL OR coalesce(room->>'capacity','')='' OR (room->>'capacity')::int<1 OR NOT EXISTS(SELECT 1 FROM public.operational_resource_bindings b WHERE b.tenant_id=p_tenant AND b.location_id=a.location_id AND b.room_id=a.room_id) THEN RAISE EXCEPTION 'Reviewed Admin room and capacity required'; END IF;
    END IF;
    IF EXISTS(SELECT 1 FROM public.operational_calendar_occurrences o JOIN public.operational_calendar_series s ON s.tenant_id=o.tenant_id AND s.id=o.series_id
      LEFT JOIN public.operational_resource_bindings b ON b.tenant_id=o.tenant_id AND b.calendar_location=o.location AND b.calendar_room=o.room
      WHERE o.tenant_id=p_tenant AND o.status='confirmed' AND (o.teacher_person_id=a.person_id OR (a.room_id<>'' AND b.location_id=a.location_id AND b.room_id=a.room_id))
      AND (s.timezone<>zone OR tsrange(o.wall_start,o.wall_start+o.duration_minutes*interval '1 minute','[)') && tsrange(wall,ending,'[)'))) THEN RAISE EXCEPTION 'Admin conflicts with a lesson or mixed timezone'; END IF;
    IF EXISTS(SELECT 1 FROM public.operational_admin_assignments other JOIN public.operational_admin_occurrences o ON o.tenant_id=other.tenant_id AND o.assignment_id=other.id
      WHERE other.tenant_id=p_tenant AND o.status='confirmed' AND other.id<>a.id AND (other.person_id=a.person_id OR (a.room_id<>'' AND other.room_id=a.room_id AND other.location_id=a.location_id))
      AND tsrange(o.date+other.starts_at,o.date+other.starts_at+other.duration_minutes*interval '1 minute','[)') && tsrange(wall,ending,'[)')) THEN RAISE EXCEPTION 'Admin assignment overlap'; END IF;
    IF EXISTS(SELECT 1 FROM jsonb_array_elements(policy->'blocks') x WHERE (x->>'teacher_person_id'=a.person_id::text OR (a.room_id<>'' AND x->>'location_id'=a.location_id AND x->>'room_id'=a.room_id))
      AND tsrange((x->>'start')::timestamp,(x->>'end')::timestamp,'[)') && tsrange(wall,ending,'[)')) THEN RAISE EXCEPTION 'Admin conflicts with an external commitment'; END IF;
  END LOOP;

  -- Match the recovered policy: four hours of teaching, half-hour free rest by
  -- default, or an explicitly protected ten-minute Admin prefix. Work is not rest.
  FOR a IN SELECT DISTINCT s.person_id,o.date FROM public.operational_admin_assignments s JOIN public.operational_admin_occurrences o ON o.tenant_id=s.tenant_id AND o.assignment_id=s.id WHERE s.tenant_id=p_tenant LOOP
    SELECT t INTO teacher FROM jsonb_array_elements(setup->'teachers') t WHERE t->>'id'=a.person_id::text;
    max_gap:=coalesce(nullif(teacher#>>'{values,maxTeachingGap}',''),nullif(setup#>>'{policies,0,values,maxTeachingGap}',''),'120')::int;
    IF max_gap NOT BETWEEN 30 AND 240 OR max_gap%30<>0 THEN RAISE EXCEPTION 'Invalid maximum teaching gap'; END IF;
    previous_end:=NULL; run_minutes:=0;
    FOR session IN SELECT DISTINCT o.wall_start,o.duration_minutes FROM public.operational_calendar_occurrences o
      WHERE o.tenant_id=p_tenant AND o.teacher_person_id=a.person_id AND o.status='confirmed' AND o.wall_start::date=a.date ORDER BY o.wall_start LOOP
      IF previous_end IS NOT NULL THEN
        IF session.wall_start-previous_end>max_gap*interval '1 minute' THEN RAISE EXCEPTION 'Teaching gap exceeds school policy'; END IF;
        gap_start:=date_trunc('hour',previous_end)+ceil(extract(minute FROM previous_end)/30)*interval '30 minutes'; free_from:=gap_start; rested:=false;
        FOR work IN
          SELECT o.date+s.starts_at+CASE WHEN s.include_ten_minute_break THEN interval '10 minutes' ELSE interval '0' END AS from_time,o.date+s.starts_at+s.duration_minutes*interval '1 minute' AS to_time
          FROM public.operational_admin_assignments s JOIN public.operational_admin_occurrences o ON o.tenant_id=s.tenant_id AND o.assignment_id=s.id
          WHERE s.tenant_id=p_tenant AND s.person_id=a.person_id AND o.status='confirmed' AND o.date=a.date
          UNION ALL SELECT (b->>'start')::timestamp,(b->>'end')::timestamp FROM jsonb_array_elements(policy->'blocks') b WHERE b->>'teacher_person_id'=a.person_id::text
          ORDER BY from_time LOOP
          IF work.from_time<session.wall_start AND work.to_time>gap_start THEN
            IF work.from_time-free_from>=interval '30 minutes' THEN rested:=true; END IF;
            free_from:=greatest(free_from,work.to_time);
          END IF;
        END LOOP;
        IF session.wall_start-free_from>=interval '30 minutes' THEN rested:=true; END IF;
        IF EXISTS(SELECT 1 FROM public.operational_admin_assignments s JOIN public.operational_admin_occurrences o ON o.tenant_id=s.tenant_id AND o.assignment_id=s.id
          WHERE s.tenant_id=p_tenant AND s.person_id=a.person_id AND o.status='confirmed' AND o.date=a.date AND s.include_ten_minute_break
          AND o.date+s.starts_at>=previous_end AND o.date+s.starts_at+interval '10 minutes'<=session.wall_start) THEN rested:=true; END IF;
        IF rested THEN run_minutes:=0; END IF;
      END IF;
      run_minutes:=run_minutes+session.duration_minutes;
      IF run_minutes>240 THEN RAISE EXCEPTION 'Protected rest required after four hours of teaching; Admin work is not rest'; END IF;
      previous_end:=session.wall_start+session.duration_minutes*interval '1 minute';
    END LOOP;
  END LOOP;
END;
$$;

-- Settings writes must preserve confirmed Admin work too. Exceptions roll back
-- both the workspace revision and its caller's transaction.
CREATE OR REPLACE FUNCTION public.validate_operational_admin_settings()
RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN PERFORM public.validate_operational_admin(NEW.tenant_id); RETURN NEW; END;
$$;
CREATE OR REPLACE TRIGGER operational_admin_settings AFTER UPDATE ON public.academy_workspaces FOR EACH ROW EXECUTE FUNCTION public.validate_operational_admin_settings();
DO $rename$ BEGIN IF to_regprocedure('public.validate_operational_reservations(uuid,uuid)') IS NOT NULL AND to_regprocedure('public.validate_operational_reservations_before_admin(uuid,uuid)') IS NULL THEN ALTER FUNCTION public.validate_operational_reservations(uuid,uuid) RENAME TO validate_operational_reservations_before_admin; END IF; END $rename$;
CREATE OR REPLACE FUNCTION public.validate_operational_reservations(p_tenant uuid,p_series uuid)
RETURNS void LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN
  PERFORM public.validate_operational_reservations_before_admin(p_tenant,p_series);
  PERFORM public.validate_operational_admin(p_tenant);
END;
$$;

CREATE OR REPLACE FUNCTION public.write_operational_admin(p_tenant uuid,p_actor uuid,p_auth_source text,p_proposal jsonb)
RETURNS jsonb LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
DECLARE saved jsonb; setup jsonb; duty jsonb; assignment uuid; before_image jsonb; after_image jsonb; action text; start_date date; end_date date; wall_time time; zone text; replacement_result jsonb;
BEGIN
  saved:=public.operational_onboarding_gateway(p_tenant,p_actor,p_auth_source,'read');
  LOCK TABLE public.operational_admin_assignments,public.operational_admin_occurrences,public.operational_admin_changes IN SHARE ROW EXCLUSIVE MODE;
  IF (SELECT count(*) FROM public.operational_admin_assignments WHERE tenant_id=p_tenant)>1000 THEN RAISE EXCEPTION 'Admin calendar exceeds review limit'; END IF;
  LOCK TABLE public.operational_resource_bindings IN SHARE MODE;
  IF jsonb_typeof(p_proposal) IS DISTINCT FROM 'object' OR octet_length(p_proposal::text)>16000 THEN RAISE EXCEPTION 'Invalid Admin proposal'; END IF;
  action:=p_proposal->>'action';
  IF jsonb_typeof(p_proposal->'settings_revision') IS DISTINCT FROM 'number' OR coalesce(p_proposal->>'settings_revision','') !~ '^[0-9]{1,15}$' OR (p_proposal->>'settings_revision')::bigint<>(saved->>'revision')::bigint THEN RAISE EXCEPTION 'Stale school settings revision'; END IF;
  IF jsonb_typeof(p_proposal->'reason') IS DISTINCT FROM 'string' OR length(trim(p_proposal->>'reason')) NOT BETWEEN 1 AND 2000 THEN RAISE EXCEPTION 'Admin change reason required'; END IF;
  IF coalesce(p_proposal->>'id','') !~ '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$' THEN RAISE EXCEPTION 'Admin assignment identity required'; END IF;
  assignment:=(p_proposal->>'id')::uuid; setup:=saved->'setup'; zone:=setup#>>'{school,0,values,timezone}';
  PERFORM public.validate_operational_setup(p_tenant,setup);
  before_image:=public.operational_admin_image(p_tenant,assignment);
  IF action='replace' THEN
    IF (SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(p_proposal) k) IS DISTINCT FROM ARRAY['action','date','id','reason','replacement','revision','scope','settings_revision']::text[]
      OR jsonb_typeof(p_proposal->'replacement') IS DISTINCT FROM 'object'
      OR p_proposal#>>'{replacement,action}' IS DISTINCT FROM 'create'
      OR p_proposal#>>'{replacement,id}' IS NOT DISTINCT FROM assignment::text
      OR coalesce(p_proposal#>>'{replacement,settings_revision}','') !~ '^[0-9]{1,15}$'
      OR (p_proposal#>>'{replacement,settings_revision}')::bigint<>(p_proposal->>'settings_revision')::bigint+1
      OR coalesce(p_proposal#>>'{replacement,starts_on}','')<coalesce(p_proposal->>'date','')
      OR (p_proposal->>'scope'='occurrence' AND (p_proposal#>>'{replacement,repeat}' IS DISTINCT FROM 'once' OR p_proposal#>>'{replacement,starts_on}' IS DISTINCT FROM p_proposal->>'date'))
    THEN RAISE EXCEPTION 'Invalid Admin replacement'; END IF;
    -- Both calls run inside this transaction/subtransaction. A failed new
    -- assignment rolls back cancellation, revisions and both audit images.
    PERFORM public.write_operational_admin(p_tenant,p_actor,p_auth_source,(p_proposal-'replacement')||jsonb_build_object('action','cancel'));
    replacement_result:=public.write_operational_admin(p_tenant,p_actor,p_auth_source,p_proposal->'replacement');
    RETURN replacement_result||jsonb_build_object('replaced_assignment',public.operational_admin_image(p_tenant,assignment));
  END IF;
  IF action='create' THEN
    IF (SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(p_proposal) k) IS DISTINCT FROM ARRAY['action','duration_minutes','id','include_ten_minute_break','location_id','notes','person_id','reason','repeat','responsibility_id','room_id','settings_revision','starts_at','starts_on','through_date']::text[] THEN RAISE EXCEPTION 'Invalid Admin create fields'; END IF;
    IF before_image IS NOT NULL THEN RAISE EXCEPTION 'Admin assignment already exists; reload'; END IF;
    IF EXISTS(SELECT 1 FROM jsonb_each(p_proposal) e WHERE e.key NOT IN ('settings_revision','duration_minutes','include_ten_minute_break') AND jsonb_typeof(e.value) IS DISTINCT FROM 'string')
      OR jsonb_typeof(p_proposal->'include_ten_minute_break') IS DISTINCT FROM 'boolean' OR jsonb_typeof(p_proposal->'duration_minutes') IS DISTINCT FROM 'number'
      OR coalesce(p_proposal->>'duration_minutes','') !~ '^[0-9]{1,3}$' OR coalesce(p_proposal->>'starts_at','') !~ '^([01][0-9]|2[0-3]):(00|30):00$'
      OR coalesce(p_proposal->>'starts_on','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' OR coalesce(p_proposal->>'through_date','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN RAISE EXCEPTION 'Invalid Admin schedule fields'; END IF;
    start_date:=(p_proposal->>'starts_on')::date; end_date:=(p_proposal->>'through_date')::date; wall_time:=(p_proposal->>'starts_at')::time;
    IF start_date<(now() AT TIME ZONE zone)::date THEN RAISE EXCEPTION 'Historical Admin assignments require reviewed import'; END IF;
    SELECT r INTO duty FROM jsonb_array_elements(coalesce(setup->'adminResponsibilities','[]')) r WHERE r->>'id'=p_proposal->>'responsibility_id' AND r#>>'{values,enabled}' IS DISTINCT FROM 'No';
    IF duty IS NULL OR nullif(trim(duty#>>'{values,name}'),'') IS NULL THEN RAISE EXCEPTION 'Choose an active configured Admin duty'; END IF;
    INSERT INTO public.operational_admin_assignments VALUES(assignment,p_tenant,0,zone,(p_proposal->>'person_id')::uuid,p_proposal->>'responsibility_id',duty#>>'{values,name}',p_proposal->>'location_id',p_proposal->>'room_id',start_date,end_date,wall_time,(p_proposal->>'duration_minutes')::int,p_proposal->>'repeat',(p_proposal->>'include_ten_minute_break')::boolean,p_proposal->>'notes');
    INSERT INTO public.operational_admin_occurrences(tenant_id,assignment_id,date)
      SELECT p_tenant,assignment,d::date FROM generate_series(start_date::timestamp,end_date::timestamp,CASE WHEN p_proposal->>'repeat'='weekly' THEN interval '7 days' ELSE interval '1 day' END) d;
  ELSIF action='cancel' THEN
    IF (SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(p_proposal) k) IS DISTINCT FROM ARRAY['action','date','id','reason','revision','scope','settings_revision']::text[] OR before_image IS NULL
      OR jsonb_typeof(p_proposal->'revision') IS DISTINCT FROM 'number' OR coalesce(p_proposal->>'revision','') !~ '^[0-9]{1,15}$' OR (p_proposal->>'revision')::bigint<>(before_image->>'revision')::bigint
      OR jsonb_typeof(p_proposal->'date') IS DISTINCT FROM 'string' OR coalesce(p_proposal->>'date','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' OR coalesce(p_proposal->>'scope','') NOT IN ('occurrence','future') THEN RAISE EXCEPTION 'Invalid or stale Admin cancellation'; END IF;
    start_date:=(p_proposal->>'date')::date;
    IF start_date<(now() AT TIME ZONE zone)::date OR NOT EXISTS(SELECT 1 FROM public.operational_admin_occurrences WHERE tenant_id=p_tenant AND assignment_id=assignment AND date=start_date AND status='confirmed') THEN RAISE EXCEPTION 'Choose a confirmed future Admin occurrence'; END IF;
    UPDATE public.operational_admin_occurrences SET status='cancelled' WHERE tenant_id=p_tenant AND assignment_id=assignment AND status='confirmed' AND (date=start_date OR (p_proposal->>'scope'='future' AND date>start_date));
    UPDATE public.operational_admin_assignments SET revision=revision+1 WHERE tenant_id=p_tenant AND id=assignment;
  ELSE RAISE EXCEPTION 'Explicit Admin create or cancellation required'; END IF;
  PERFORM public.validate_operational_admin(p_tenant);
  after_image:=public.operational_admin_image(p_tenant,assignment);
  INSERT INTO public.operational_admin_changes(tenant_id,assignment_id,actor_membership_id,auth_source,reason,before_image,after_image) VALUES(p_tenant,assignment,p_actor,p_auth_source,trim(p_proposal->>'reason'),before_image,after_image);
  UPDATE public.academy_workspaces SET revision=revision+1,updated_at=now(),updated_by=p_actor WHERE tenant_id=p_tenant;
  RETURN jsonb_build_object('assignment',after_image,'settings_revision',(saved->>'revision')::bigint+1);
END;
$$;

CREATE OR REPLACE FUNCTION public.operational_admin_gateway(p_tenant uuid,p_actor uuid,p_auth_source text,p_action text,p_proposal jsonb DEFAULT NULL,p_fingerprint text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE saved jsonb; result jsonb; fingerprint text;
BEGIN
  saved:=public.operational_onboarding_gateway(p_tenant,p_actor,p_auth_source,'read');
  LOCK TABLE public.operational_admin_assignments,public.operational_admin_occurrences,public.operational_admin_changes IN SHARE ROW EXCLUSIVE MODE;
  IF p_action='read' THEN
    RETURN jsonb_build_object('revision',saved->'revision','setup',saved->'setup','assignments',coalesce((SELECT jsonb_agg(public.operational_admin_image(p_tenant,id) ORDER BY starts_on,id) FROM public.operational_admin_assignments WHERE tenant_id=p_tenant),'[]'::jsonb));
  END IF;
  IF p_action IS NULL OR p_action NOT IN ('preview','apply') THEN RAISE EXCEPTION 'Explicit Admin action required'; END IF;
  BEGIN
    result:=public.write_operational_admin(p_tenant,p_actor,p_auth_source,p_proposal);
    fingerprint:=encode(sha256(convert_to(jsonb_build_object('result',result,'proposal',p_proposal,'setup',saved->'setup')::text,'UTF8')),'hex');
    RAISE EXCEPTION USING ERRCODE='P0A01',MESSAGE='Rollback Admin preview';
  EXCEPTION WHEN SQLSTATE 'P0A01' THEN NULL;
  END;
  IF p_action='preview' THEN RETURN result||jsonb_build_object('fingerprint',fingerprint); END IF;
  IF p_fingerprint IS NULL OR p_fingerprint IS DISTINCT FROM fingerprint THEN RAISE EXCEPTION 'Admin preview changed; review again'; END IF;
  RETURN public.write_operational_admin(p_tenant,p_actor,p_auth_source,p_proposal);
END;
$$;
REVOKE ALL ON FUNCTION public.operational_admin_image(uuid,uuid),public.validate_operational_admin(uuid),public.validate_operational_admin_settings(),public.validate_operational_reservations_before_admin(uuid,uuid),public.validate_operational_reservations(uuid,uuid),public.write_operational_admin(uuid,uuid,text,jsonb),public.operational_admin_gateway(uuid,uuid,text,text,jsonb,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.operational_admin_gateway(uuid,uuid,text,text,jsonb,text) TO service_role;
COMMIT;