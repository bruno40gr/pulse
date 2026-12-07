-- Explicit recurring resource commitments, not private enrollment series.
-- Ongoing intent is projected only inside the owner's reviewed booking horizon.
BEGIN;
DO $rename$ BEGIN IF to_regprocedure('public.validate_operational_setup(uuid,jsonb)') IS NOT NULL AND to_regprocedure('public.validate_operational_setup_before_weekly(uuid,jsonb)') IS NULL THEN ALTER FUNCTION public.validate_operational_setup(uuid,jsonb) RENAME TO validate_operational_setup_before_weekly; END IF; END $rename$;
CREATE OR REPLACE FUNCTION public.validate_operational_setup(p_tenant uuid,p_setup jsonb)
RETURNS void LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
DECLARE policy jsonb; rule jsonb; expected jsonb := '[]'; actual jsonb; generated jsonb;
  d date; first_day date; last_day date; wall timestamp; ending timestamp; zone text;
BEGIN
  PERFORM public.validate_operational_setup_before_weekly(p_tenant,p_setup);
  policy := (p_setup#>>'{calendarPolicy,0,values,policy}')::jsonb;
  IF policy ? 'weekly_commitments' AND jsonb_typeof(policy->'weekly_commitments') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Invalid weekly commitments'; END IF;
  IF jsonb_array_length(coalesce(policy->'weekly_commitments','[]'))>100 THEN RAISE EXCEPTION 'Weekly commitment limit'; END IF;
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(policy->'weekly_commitments','[]')) r GROUP BY r->>'id' HAVING count(*)>1) THEN RAISE EXCEPTION 'Duplicate weekly identity'; END IF;
  IF jsonb_array_length(coalesce(policy->'weekly_commitments','[]'))>0 THEN
    IF nullif(policy->>'commitments_reviewed_from','') IS NULL OR nullif(policy->>'commitments_reviewed_through','') IS NULL
      OR (policy->>'commitments_reviewed_through')::date-(policy->>'commitments_reviewed_from')::date>366 THEN RAISE EXCEPTION 'Review at most one year'; END IF;
  END IF;
  zone := p_setup#>>'{school,0,values,timezone}';
  FOR rule IN SELECT * FROM jsonb_array_elements(coalesce(policy->'weekly_commitments','[]')) LOOP
    IF coalesce(rule->>'id','') !~ '^[a-zA-Z0-9_-]{1,100}$' OR nullif(trim(rule->>'ensemble'),'') IS NULL OR length(rule->>'ensemble')>200
      OR coalesce(rule->>'starts_on','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' OR NOT rule ? 'ends_on'
      OR (rule->>'ends_on' IS NOT NULL AND (rule->>'ends_on' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' OR (rule->>'ends_on')::date<(rule->>'starts_on')::date))
      OR coalesce(rule->>'weekday','') !~ '^[0-6]$' OR coalesce(rule->>'lesson_time','') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]:00$'
      OR coalesce(rule->>'duration_minutes','') !~ '^[1-9][0-9]{0,2}$' OR (rule->>'duration_minutes')::int>720
      OR coalesce(rule->>'teacher_person_id','')='' OR coalesce(rule->>'location_id','')='' OR coalesce(rule->>'room_id','')=''
      THEN RAISE EXCEPTION 'Invalid weekly class assignment'; END IF;
    IF extract(epoch FROM (rule->>'lesson_time')::time)/60+(rule->>'duration_minutes')::int>=1440 THEN RAISE EXCEPTION 'Weekly class crosses midnight'; END IF;
    IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(p_setup->'teachers') t WHERE t->>'id'=rule->>'teacher_person_id')
      OR NOT EXISTS(SELECT 1 FROM public.operational_resource_bindings b WHERE b.tenant_id=p_tenant AND b.location_id=rule->>'location_id' AND b.room_id=rule->>'room_id')
      THEN RAISE EXCEPTION 'Weekly class requires native teacher and saved binding'; END IF;
    first_day := greatest((rule->>'starts_on')::date,(policy->>'commitments_reviewed_from')::date);
    last_day := least(coalesce((rule->>'ends_on')::date,(policy->>'commitments_reviewed_through')::date),(policy->>'commitments_reviewed_through')::date);
    FOR d IN SELECT x::date FROM generate_series(first_day::timestamp,last_day::timestamp,interval '1 day') x LOOP
      IF extract(dow FROM d)::int<>(rule->>'weekday')::int OR coalesce(rule->'cancelled_dates','[]') ? d::text THEN CONTINUE; END IF;
      wall := d+(rule->>'lesson_time')::time; ending := wall+(rule->>'duration_minutes')::int*interval '1 minute';
      IF ending::date<>d OR public.operational_calendar_unique_instant(ending,zone)-public.operational_calendar_unique_instant(wall,zone)<>(rule->>'duration_minutes')::int*interval '1 minute'
        THEN RAISE EXCEPTION 'Weekly class crosses midnight or timezone transition'; END IF;
      generated := jsonb_build_object('id','weekly:'||(rule->>'id')||':'||d::text,'start',to_char(wall,'YYYY-MM-DD"T"HH24:MI:SS'),'end',to_char(ending,'YYYY-MM-DD"T"HH24:MI:SS'),
        'teacher_person_id',rule->>'teacher_person_id','location_id',rule->>'location_id','room_id',rule->>'room_id');
      expected := expected||jsonb_build_array(generated);
    END LOOP;
  END LOOP;
  SELECT coalesce(jsonb_agg(b ORDER BY b->>'id'),'[]') INTO actual FROM jsonb_array_elements(policy->'blocks') b WHERE left(b->>'id',7)='weekly:';
  SELECT coalesce(jsonb_agg(b ORDER BY b->>'id'),'[]') INTO expected FROM jsonb_array_elements(expected) b;
  IF actual IS DISTINCT FROM expected THEN RAISE EXCEPTION 'Weekly commitment coverage changed; regenerate the reviewed horizon'; END IF;
  IF jsonb_array_length(policy->'blocks')>10000 OR EXISTS(SELECT 1 FROM jsonb_array_elements(policy->'blocks') b GROUP BY b->>'id' HAVING count(*)>1) THEN RAISE EXCEPTION 'Duplicate or excessive commitments'; END IF;
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(policy->'blocks') WITH ORDINALITY a(b,n)
    JOIN jsonb_array_elements(policy->'blocks') WITH ORDINALITY c(b,n) ON a.n<c.n
    WHERE (left(a.b->>'id',7)='weekly:' OR left(c.b->>'id',7)='weekly:')
      AND ((a.b->>'teacher_person_id'<>'' AND a.b->>'teacher_person_id'=c.b->>'teacher_person_id')
        OR (a.b->>'room_id'<>'' AND a.b->>'location_id'=c.b->>'location_id' AND a.b->>'room_id'=c.b->>'room_id'))
      AND tsrange((a.b->>'start')::timestamp,(a.b->>'end')::timestamp,'[)') && tsrange((c.b->>'start')::timestamp,(c.b->>'end')::timestamp,'[)'))
    THEN RAISE EXCEPTION 'Weekly class conflicts with another resource commitment'; END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.validate_operational_setup_before_weekly(uuid,jsonb),public.validate_operational_setup(uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;
COMMIT;