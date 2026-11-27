BEGIN;
-- Local/unapplied. Native identities are explicit; no imported external IDs are fabricated.
CREATE TABLE public.native_enrollment_operations (
 tenant_id uuid NOT NULL REFERENCES public.tenants(id), operation_id uuid NOT NULL,
 actor_membership_id uuid NOT NULL REFERENCES public.tenant_memberships(id), auth_source text NOT NULL,
 proposal jsonb NOT NULL, result jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(tenant_id,operation_id)
);
CREATE TABLE public.native_enrollment_identities (
 enrollment_id uuid PRIMARY KEY REFERENCES public.enrollments(id), tenant_id uuid NOT NULL REFERENCES public.tenants(id),
 operation_id uuid NOT NULL, student_id uuid NOT NULL REFERENCES public.students(id), person_id uuid NOT NULL REFERENCES public.people(id),
 account_id uuid NOT NULL REFERENCES public.accounts(id), teacher_person_id uuid NOT NULL REFERENCES public.people(id),
 series_id uuid UNIQUE NOT NULL REFERENCES public.operational_calendar_series(id),
 registration_status text NOT NULL DEFAULT 'required' CHECK(registration_status='required'),
 payment_status text NOT NULL DEFAULT 'not_collected' CHECK(payment_status='not_collected')
);
ALTER TABLE public.native_enrollment_operations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.native_enrollment_identities ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.native_enrollment_operations,public.native_enrollment_identities FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.operational_calendar_source_valid(p_tenant uuid,p_series uuid,p_ended boolean DEFAULT false)
RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog,public AS $$
 SELECT EXISTS(
 SELECT 1 FROM public.operational_calendar_series s
 JOIN public.enrollments e ON e.id=s.enrollment_id AND e.tenant_id=s.tenant_id
 JOIN public.students st ON st.id=e.student_id AND st.tenant_id=e.tenant_id
 JOIN public.people p ON p.id=st.person_id AND p.tenant_id=st.tenant_id
 WHERE s.id=p_series AND s.tenant_id=p_tenant AND st.id=s.student_id
 AND ((e.status='active' AND e.custom_fields->>'status'='active') OR
 (p_ended IS TRUE AND e.status='ended' AND e.custom_fields->>'status'='ended')) AND (
 (s.source_evidence->>'kind'='native_enrollment_v1' AND EXISTS(
 SELECT 1 FROM public.native_enrollment_identities n JOIN public.accounts a ON a.id=n.account_id AND a.tenant_id=n.tenant_id
 WHERE n.series_id=s.id AND n.tenant_id=s.tenant_id AND n.enrollment_id=e.id AND n.student_id=st.id AND n.person_id=p.id
 AND st.account_id=n.account_id AND e.custom_fields->>'origin'='native_enrollment_v1'
 AND e.custom_fields->>'operation_id'=n.operation_id::text
 AND e.instructor_person_id=n.teacher_person_id
 AND s.source_subscription_id='native:enrollment:'||e.id::text
 AND s.source_client_id='native:person:'||p.id::text
 AND s.source_staff_id='native:person:'||n.teacher_person_id::text
 AND NOT(e.custom_fields ?| ARRAY['subscription_id','source_client_id','source_staff_id'])))
 OR
 (coalesce(s.source_evidence->>'kind','')<>'native_enrollment_v1'
 AND e.custom_fields->>'subscription_id'=s.source_subscription_id
 AND e.custom_fields->>'source_client_id'=s.source_client_id
 AND e.custom_fields->>'source_staff_id'=s.source_staff_id
 AND p.custom_fields->>'external_id'=s.source_client_id
 AND (SELECT count(*) FROM public.enrollments x WHERE x.tenant_id=s.tenant_id AND x.custom_fields->>'subscription_id'=s.source_subscription_id)=1
 AND (SELECT count(*) FROM public.people x WHERE x.tenant_id=s.tenant_id AND x.custom_fields->>'external_id'=s.source_client_id)=1)
 ));
$$;

CREATE OR REPLACE FUNCTION public.correct_operational_calendar_before_settings_gate(
  p_tenant uuid, p_actor uuid, p_auth_source text, p_series uuid,
  p_revision bigint, p_reason text, p_scope text, p_patch jsonb
) RETURNS jsonb LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
DECLARE
  s public.operational_calendar_series;
  o public.operational_calendar_occurrences;
  prior public.operational_calendar_changes;
  before_state jsonb;
  after_state jsonb;
  effective date;
  change_id uuid;
  teacher uuid;
  boundary timestamp;
BEGIN
  -- Lock before any reads. This deliberately conservative development slice
  -- serializes occupancy checks and protects identity/role checks from TOCTOU.
  IF current_setting('transaction_isolation') <> 'read committed' THEN
    RAISE EXCEPTION 'Calendar corrections require read committed isolation';
  END IF;
  LOCK TABLE public.operational_calendar_series, public.operational_calendar_segments,
    public.operational_calendar_occurrences, public.operational_calendar_changes IN SHARE ROW EXCLUSIVE MODE;
  LOCK TABLE public.tenant_memberships, public.roles, public.enrollments,
    public.students, public.people, public.instructors IN SHARE MODE;
  IF p_auth_source IS NULL OR p_auth_source NOT IN ('supabase', 'legacy') OR NOT EXISTS (
    SELECT 1 FROM public.tenant_memberships m JOIN public.roles r ON r.id = m.role_id AND r.tenant_id = m.tenant_id
    WHERE m.id = p_actor AND m.tenant_id = p_tenant AND r.key = 'owner'
      AND ((p_auth_source = 'supabase' AND m.status = 'active') OR
        (p_auth_source = 'legacy' AND m.legacy_access_enabled IS TRUE AND m.status IN ('unclaimed', 'invited', 'active')))
  ) THEN RAISE EXCEPTION 'Calendar owner authorization required'; END IF;
  SELECT * INTO s FROM public.operational_calendar_series WHERE id = p_series AND tenant_id = p_tenant;
  IF NOT FOUND THEN RAISE EXCEPTION 'Calendar series unavailable'; END IF;
  IF p_revision IS NULL OR p_revision <> s.revision THEN RAISE EXCEPTION 'Stale calendar revision'; END IF;
  IF p_reason IS NULL OR length(trim(p_reason)) NOT BETWEEN 1 AND 2000 OR
    p_patch IS NULL OR jsonb_typeof(p_patch) <> 'object' THEN RAISE EXCEPTION 'Invalid correction'; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_timezone_names WHERE name = s.timezone) THEN RAISE EXCEPTION 'Unverified timezone'; END IF;
  IF NOT public.operational_calendar_source_valid(p_tenant,p_series,p_scope='end_schedule') THEN RAISE EXCEPTION 'Source ownership or active lifecycle requires review'; END IF;
  before_state := public.operational_calendar_image(p_series);

  IF p_scope = 'end_schedule' THEN
    IF (SELECT array_agg(k) FROM jsonb_object_keys(p_patch) k) IS DISTINCT FROM ARRAY['cancel_from']::text[]
      OR jsonb_typeof(p_patch->'cancel_from') IS DISTINCT FROM 'string'
      OR p_patch->>'cancel_from' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T([01][0-9]|2[0-3]):[0-5][0-9]:00$'
    THEN RAISE EXCEPTION 'Invalid cancellation boundary'; END IF;
    boundary := (p_patch->>'cancel_from')::timestamp;
    IF boundary::date NOT BETWEEN s.starts_on AND s.through_date OR s.cancel_from IS NOT NULL THEN
      RAISE EXCEPTION 'Cancellation boundary requires review'; END IF;
    -- Resolve in the verified series zone; reject DST gaps and folds.
    PERFORM public.operational_calendar_unique_instant(boundary, s.timezone);
    UPDATE public.operational_calendar_series SET cancel_from = boundary WHERE id = p_series;
    UPDATE public.operational_calendar_occurrences SET status = 'cancelled'
      WHERE series_id = p_series AND wall_start >= boundary AND status = 'confirmed';
    effective := boundary::date;
  ELSIF p_scope = 'series_from_date' THEN
    IF s.cancel_from IS NOT NULL THEN RAISE EXCEPTION 'Ended schedule requires reviewed reversal'; END IF;
    IF (SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(p_patch) k) IS DISTINCT FROM
      ARRAY['duration_minutes','effective_from','lesson_time','location','room','teacher_person_id','weekday']::text[]
      OR EXISTS (SELECT 1 FROM jsonb_each(p_patch) WHERE value = 'null'::jsonb)
    THEN RAISE EXCEPTION 'Invalid series correction fields'; END IF;
    IF p_patch->>'effective_from' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
      OR p_patch->>'lesson_time' !~ '^([01][0-9]|2[0-3]):[0-5][0-9]:00$'
      OR p_patch->>'weekday' !~ '^[0-6]$' OR p_patch->>'duration_minutes' !~ '^[1-9][0-9]{0,2}$'
    THEN RAISE EXCEPTION 'Invalid wall schedule'; END IF;
    effective := (p_patch->>'effective_from')::date;
    IF effective < s.starts_on OR effective > s.through_date OR EXISTS (
      SELECT 1 FROM public.operational_calendar_segments WHERE series_id = p_series AND effective_from > effective
    ) THEN RAISE EXCEPTION 'Effective date outside scope or later scheduled change exists'; END IF;
    INSERT INTO public.operational_calendar_segments VALUES (p_series, effective,
      (p_patch->>'weekday')::integer, (p_patch->>'lesson_time')::time,
      (p_patch->>'duration_minutes')::integer, (p_patch->>'teacher_person_id')::uuid,
      p_patch->>'location', p_patch->>'room')
    ON CONFLICT (series_id, effective_from) DO UPDATE SET weekday = excluded.weekday,
      lesson_time = excluded.lesson_time, duration_minutes = excluded.duration_minutes,
      teacher_person_id = excluded.teacher_person_id, location = excluded.location, room = excluded.room;
    DELETE FROM public.operational_calendar_occurrences oc WHERE oc.series_id = p_series
      AND oc.original_date >= effective AND NOT oc.is_exception AND NOT EXISTS (
        SELECT 1 FROM public.operational_calendar_segments seg WHERE seg.series_id = p_series
          AND seg.effective_from = effective AND extract(dow FROM oc.original_date) = seg.weekday);
    INSERT INTO public.operational_calendar_occurrences
      (tenant_id, series_id, original_date, wall_start, duration_minutes, teacher_person_id, location, room)
    SELECT p_tenant, p_series, d::date, d::date + seg.lesson_time, seg.duration_minutes,
      seg.teacher_person_id, seg.location, seg.room
    FROM generate_series(effective::timestamp, s.through_date::timestamp, interval '1 day') d
    JOIN public.operational_calendar_segments seg ON seg.series_id = p_series AND seg.effective_from = effective
    WHERE extract(dow FROM d) = seg.weekday
      -- One weekly commitment: preserved exceptions and ordinary occurrences
      -- before the effective date consume their original Sunday-based week.
      -- Do not add a second lesson after a retained midweek commitment. A
      -- same-date ordinary row remains eligible for the upsert below.
      AND NOT EXISTS (SELECT 1 FROM public.operational_calendar_occurrences ex
        WHERE ex.series_id = p_series AND (ex.is_exception OR ex.original_date < effective)
          AND ex.original_date - extract(dow FROM ex.original_date)::integer =
            d::date - extract(dow FROM d)::integer)
    ON CONFLICT (series_id, original_date) DO UPDATE SET wall_start = excluded.wall_start,
      duration_minutes = excluded.duration_minutes, teacher_person_id = excluded.teacher_person_id,
      location = excluded.location, room = excluded.room
    WHERE NOT operational_calendar_occurrences.is_exception;
  ELSIF p_scope = 'occurrence' THEN
    IF s.cancel_from IS NOT NULL THEN RAISE EXCEPTION 'Ended schedule requires reviewed reversal'; END IF;
    IF (SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(p_patch) k) IS DISTINCT FROM
      ARRAY['duration_minutes','location','occurrence_id','room','status','teacher_person_id','wall_start']::text[]
      OR EXISTS (SELECT 1 FROM jsonb_each(p_patch) WHERE value = 'null'::jsonb)
    THEN RAISE EXCEPTION 'Invalid occurrence correction fields'; END IF;
    IF p_patch->>'wall_start' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T([01][0-9]|2[0-3]):[0-5][0-9]:00$'
      OR p_patch->>'duration_minutes' !~ '^[1-9][0-9]{0,2}$'
    THEN RAISE EXCEPTION 'Invalid wall occurrence'; END IF;
    SELECT * INTO o FROM public.operational_calendar_occurrences
      WHERE id = (p_patch->>'occurrence_id')::uuid AND series_id = p_series AND tenant_id = p_tenant;
    IF NOT FOUND THEN RAISE EXCEPTION 'Occurrence unavailable'; END IF;
    UPDATE public.operational_calendar_occurrences SET wall_start = (p_patch->>'wall_start')::timestamp,
      duration_minutes = (p_patch->>'duration_minutes')::integer, teacher_person_id = (p_patch->>'teacher_person_id')::uuid,
      location = p_patch->>'location', room = p_patch->>'room', status = p_patch->>'status', is_exception = true
      WHERE id = o.id;
  ELSIF p_scope = 'reversal' THEN
    IF (SELECT array_agg(k) FROM jsonb_object_keys(p_patch) k) IS DISTINCT FROM ARRAY['change_id']::text[] THEN
      RAISE EXCEPTION 'Invalid reversal fields'; END IF;
    SELECT * INTO prior FROM public.operational_calendar_changes WHERE id = (p_patch->>'change_id')::uuid
      AND tenant_id = p_tenant AND series_id = p_series;
    IF NOT FOUND OR prior.after_revision <> s.revision OR prior.after_image IS DISTINCT FROM before_state THEN
      RAISE EXCEPTION 'Reversal would overwrite later edits'; END IF;
    UPDATE public.operational_calendar_series SET cancel_from = (prior.before_image->>'cancel_from')::timestamp WHERE id = p_series;
    DELETE FROM public.operational_calendar_segments WHERE series_id = p_series;
    INSERT INTO public.operational_calendar_segments SELECT * FROM
      jsonb_populate_recordset(null::public.operational_calendar_segments, prior.before_image->'segments');
    DELETE FROM public.operational_calendar_occurrences WHERE series_id = p_series;
    INSERT INTO public.operational_calendar_occurrences SELECT * FROM
      jsonb_populate_recordset(null::public.operational_calendar_occurrences, prior.before_image->'occurrences');
  ELSE RAISE EXCEPTION 'Explicit correction scope required'; END IF;

  -- Includes preserved exceptions, not just the proposed baseline.
  FOR teacher IN SELECT teacher_person_id FROM public.operational_calendar_segments WHERE series_id = p_series
    UNION SELECT teacher_person_id FROM public.operational_calendar_occurrences WHERE series_id = p_series
  LOOP
    IF (SELECT count(*) FROM public.instructors i JOIN public.people p ON p.id = i.person_id AND p.tenant_id = i.tenant_id
      WHERE i.tenant_id = p_tenant AND p.id = teacher AND
        lower(coalesce(p.custom_fields->>'staff_status', 'active')) NOT IN ('sunset','inactive','ended','archived')) <> 1
    THEN RAISE EXCEPTION 'Teacher ownership or lifecycle requires review'; END IF;
  END LOOP;
  IF EXISTS (SELECT 1 FROM public.operational_calendar_occurrences WHERE series_id = p_series
    AND (original_date NOT BETWEEN s.starts_on AND s.through_date OR wall_start::date NOT BETWEEN s.starts_on AND s.through_date))
  THEN RAISE EXCEPTION 'Occurrence outside bounded horizon'; END IF;
  -- No implicit shared-session exemption. Shared rosters need a separate model.
  IF EXISTS (
    SELECT 1 FROM public.operational_calendar_occurrences a
    JOIN public.operational_calendar_occurrences b ON a.id <> b.id AND a.tenant_id = b.tenant_id
    JOIN public.operational_calendar_series bs ON bs.id = b.series_id
    WHERE a.series_id = p_series AND a.status = 'confirmed' AND b.status = 'confirmed'
      AND (a.teacher_person_id = b.teacher_person_id OR (a.location = b.location AND a.room = b.room) OR s.student_id = bs.student_id)
      AND tsrange(a.wall_start, a.wall_start + a.duration_minutes * interval '1 minute', '[)') &&
        tsrange(b.wall_start, b.wall_start + b.duration_minutes * interval '1 minute', '[)')
  ) THEN RAISE EXCEPTION 'Calendar resource overlap'; END IF;
  -- Until cross-zone resource conversion is introduced, reject mixed-zone schools.
  IF EXISTS (SELECT 1 FROM public.operational_calendar_series WHERE tenant_id = p_tenant AND timezone <> s.timezone)
  THEN RAISE EXCEPTION 'Mixed school timezones require review'; END IF;
  after_state := public.operational_calendar_image(p_series);
  IF after_state = before_state THEN RAISE EXCEPTION 'Correction has no effect'; END IF;
  UPDATE public.operational_calendar_series SET revision = revision + 1 WHERE id = p_series;
  INSERT INTO public.operational_calendar_changes
    (tenant_id, series_id, actor_membership_id, auth_source, reason, scope, effective_from,
      occurrence_id, reverses_change_id, before_revision, after_revision, before_image, after_image)
  VALUES (p_tenant, p_series, p_actor, p_auth_source, trim(p_reason), p_scope, effective,
    o.id, prior.id, s.revision, s.revision + 1, before_state, after_state) RETURNING id INTO change_id;
  RETURN jsonb_build_object('revision', s.revision + 1, 'change_id', change_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.read_operational_calendar_series(
  p_tenant uuid, p_actor uuid, p_auth_source text, p_series uuid, p_lifecycle_review boolean DEFAULT false
) RETURNS jsonb LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
DECLARE result jsonb;
BEGIN
  IF p_auth_source IS NULL OR p_auth_source NOT IN ('supabase', 'legacy') OR NOT EXISTS (
    SELECT 1 FROM public.tenant_memberships m JOIN public.roles r ON r.id = m.role_id AND r.tenant_id = m.tenant_id
    WHERE m.id = p_actor AND m.tenant_id = p_tenant AND r.key = 'owner'
      AND ((p_auth_source = 'supabase' AND m.status = 'active') OR
        (p_auth_source = 'legacy' AND m.legacy_access_enabled IS TRUE AND m.status IN ('unclaimed','invited','active')))
  ) THEN RAISE EXCEPTION 'Calendar owner authorization required'; END IF;
  -- Reads must not advertise stored lessons after BandOS ends their source.
  -- Use the same lock order as correction preview/apply and hold source rows
  -- stable until this transaction completes. This is not a cancellation writer.
  LOCK TABLE public.operational_calendar_series, public.operational_calendar_segments,
    public.operational_calendar_occurrences, public.operational_calendar_changes IN SHARE ROW EXCLUSIVE MODE;
  LOCK TABLE public.tenant_memberships, public.roles, public.enrollments,
    public.students, public.people, public.instructors IN SHARE MODE;
  IF NOT EXISTS (SELECT 1 FROM public.operational_calendar_series WHERE id = p_series AND tenant_id = p_tenant)
    THEN RAISE EXCEPTION 'Calendar series unavailable'; END IF;
  IF NOT public.operational_calendar_source_valid(p_tenant,p_series,p_lifecycle_review) THEN RAISE EXCEPTION 'Source ownership or active lifecycle requires review'; END IF;
  SELECT jsonb_build_object('id', s.id, 'revision', s.revision, 'timezone', s.timezone,
    'starts_on', s.starts_on, 'through_date', s.through_date, 'cancel_from', s.cancel_from,
    'lifecycle_review', p_lifecycle_review,
    'source_subscription_id', s.source_subscription_id, 'source_client_id', s.source_client_id,
    'source_staff_id', s.source_staff_id, 'proposal_sha256', s.proposal_sha256,
    'segments', coalesce((SELECT jsonb_agg(to_jsonb(seg) - 'series_id' ORDER BY effective_from)
      FROM public.operational_calendar_segments seg WHERE series_id = s.id), '[]'::jsonb),
    'occurrences', coalesce((SELECT jsonb_agg(to_jsonb(o) - ARRAY['tenant_id','series_id','source_evidence'] ORDER BY original_date)
      FROM public.operational_calendar_occurrences o WHERE series_id = s.id), '[]'::jsonb),
    'latest_change', (SELECT jsonb_build_object('id', c.id, 'scope', c.scope,
      'actor_membership_id', c.actor_membership_id, 'changed_at', c.changed_at, 'reason', c.reason,
      'after_revision', c.after_revision, 'reverses_change_id', c.reverses_change_id)
      FROM public.operational_calendar_changes c WHERE c.series_id = s.id ORDER BY after_revision DESC LIMIT 1))
    INTO result FROM public.operational_calendar_series s WHERE s.id = p_series AND s.tenant_id = p_tenant;
  IF NOT FOUND THEN RAISE EXCEPTION 'Calendar series unavailable'; END IF;
  IF jsonb_array_length(result->'occurrences') > 1000 OR jsonb_array_length(result->'segments') > 400 THEN
    RAISE EXCEPTION 'Calendar scope exceeds review limit'; END IF;
  RETURN result;
END;
$$;

CREATE FUNCTION public.native_enrollment_person(p_tenant uuid,p_value jsonb)
RETURNS uuid LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
DECLARE found_person public.people; result uuid;
BEGIN
 IF jsonb_typeof(p_value) IS DISTINCT FROM 'object' OR
 (SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(p_value) k) IS DISTINCT FROM ARRAY['activeTeacher','birthday','email','firstName','id','lastName','phone']::text[] OR
 EXISTS(SELECT 1 FROM jsonb_each(p_value) WHERE key<>'activeTeacher' AND jsonb_typeof(value)<>'string') OR
 p_value->'activeTeacher' IS DISTINCT FROM 'false'::jsonb OR length(trim(p_value->>'firstName')) NOT BETWEEN 1 AND 100 OR length(trim(p_value->>'lastName')) NOT BETWEEN 1 AND 100 OR
 length(p_value->>'email')>254 OR length(p_value->>'phone')>254 OR
 (p_value->>'email'<>'' AND p_value->>'email' !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$') OR
 (p_value->>'birthday'<>'' AND ((p_value->>'birthday')::date>current_date OR (p_value->>'birthday')::date<'1900-01-01')) THEN RAISE EXCEPTION 'Invalid enrollment person'; END IF;
 IF p_value->>'id' ~ '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$' THEN
 SELECT * INTO found_person FROM public.people WHERE tenant_id=p_tenant AND id=(p_value->>'id')::uuid;
 IF NOT FOUND OR found_person.first_name IS DISTINCT FROM p_value->>'firstName' OR found_person.last_name IS DISTINCT FROM p_value->>'lastName' OR
 coalesce(found_person.email,'') IS DISTINCT FROM p_value->>'email' OR coalesce(found_person.phone,'') IS DISTINCT FROM p_value->>'phone' OR
 coalesce(found_person.date_of_birth::text,'') IS DISTINCT FROM p_value->>'birthday' THEN RAISE EXCEPTION 'Selected person changed; reload enrollment'; END IF;
 RETURN found_person.id;
 ELSIF p_value->>'id' ~ '^local-[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$' THEN
 -- Never merge people by name, phone or shared email.
 INSERT INTO public.people(tenant_id,first_name,last_name,email,phone,date_of_birth,custom_fields)
 VALUES(p_tenant,trim(p_value->>'firstName'),trim(p_value->>'lastName'),nullif(p_value->>'email',''),nullif(p_value->>'phone',''),nullif(p_value->>'birthday','')::date,'{}') RETURNING id INTO result;
 RETURN result;
 END IF;
 RAISE EXCEPTION 'Invalid enrollment identity';
END;
$$;

CREATE FUNCTION public.create_native_enrollment(p_tenant uuid,p_actor uuid,p_auth_source text,p_proposal jsonb)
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
 (SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(lesson) k) IS DISTINCT FROM ARRAY['duration_minutes','enrollment_id','frequency','lesson_time','location_id','room_id','series_id','service_id','starts_on','student_key','teacher_person_id','through_date']::text[] OR
 EXISTS(SELECT 1 FROM jsonb_each(lesson) x WHERE x.key<>'duration_minutes' AND jsonb_typeof(x.value)<>'string') OR
 jsonb_typeof(lesson->'duration_minutes') IS DISTINCT FROM 'number' OR coalesce(lesson->>'duration_minutes','') !~ '^[0-9]{1,3}$' OR
 (lesson->>'duration_minutes')::int NOT BETWEEN 5 AND 480 OR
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
 (service#>>'{values,formats}')::jsonb IS DISTINCT FROM '["private"]'::jsonb OR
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
 jsonb_build_object('origin','native_enrollment_v1','operation_id',operation,'status','active','duration',(lesson->>'duration_minutes')::int,'service_id',lesson->>'service_id','payment_status','not_collected','registration_status','required'));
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
CREATE FUNCTION public.preview_native_enrollment(p_tenant uuid,p_actor uuid,p_auth_source text,p_proposal jsonb)
RETURNS jsonb LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
DECLARE result jsonb; basis jsonb;
BEGIN
 LOCK TABLE public.operational_calendar_series,public.operational_calendar_segments,public.operational_calendar_occurrences,public.operational_calendar_changes IN SHARE ROW EXCLUSIVE MODE;
 LOCK TABLE public.tenant_memberships,public.roles,public.enrollments,public.students,public.people,public.instructors IN SHARE ROW EXCLUSIVE MODE;
 PERFORM public.operational_onboarding_owner(p_tenant,p_actor,p_auth_source);
 LOCK TABLE public.academy_workspaces IN SHARE ROW EXCLUSIVE MODE;
 LOCK TABLE public.operational_resource_bindings IN SHARE MODE;
 LOCK TABLE public.accounts,public.account_holders,public.student_accounts,public.native_enrollment_operations,public.native_enrollment_identities IN SHARE ROW EXCLUSIVE MODE;
 -- Bind the entire locked tenant input state. UUIDs allocated in rollback previews
 -- are not authority; stable proposal enrollment/series IDs are compared separately.
 SELECT jsonb_build_object('proposal',p_proposal,'school',(SELECT to_jsonb(w) FROM public.academy_workspaces w WHERE tenant_id=p_tenant),
 'people',(SELECT jsonb_agg(to_jsonb(p) ORDER BY id) FROM public.people p WHERE tenant_id=p_tenant),
 'students',(SELECT jsonb_agg(to_jsonb(p) ORDER BY id) FROM public.students p WHERE tenant_id=p_tenant),
 'accounts',(SELECT jsonb_agg(to_jsonb(p) ORDER BY id) FROM public.accounts p WHERE tenant_id=p_tenant),
 'holders',(SELECT jsonb_agg(to_jsonb(p) ORDER BY account_id,person_id) FROM public.account_holders p WHERE tenant_id=p_tenant),
 'instructors',(SELECT jsonb_agg(to_jsonb(p) ORDER BY id) FROM public.instructors p WHERE tenant_id=p_tenant),
 'bindings',(SELECT jsonb_agg(to_jsonb(p) ORDER BY location_id,room_id) FROM public.operational_resource_bindings p WHERE tenant_id=p_tenant),
 'series',(SELECT jsonb_agg(to_jsonb(p) ORDER BY id) FROM public.operational_calendar_series p WHERE tenant_id=p_tenant),
 'occurrences',(SELECT jsonb_agg(to_jsonb(p) ORDER BY id) FROM public.operational_calendar_occurrences p WHERE tenant_id=p_tenant)) INTO basis;
 BEGIN
 result:=public.create_native_enrollment(p_tenant,p_actor,p_auth_source,p_proposal);
 result:=result||jsonb_build_object('version',1,'fingerprint',encode(sha256(convert_to(basis::text,'UTF8')),'hex'));
 RAISE EXCEPTION USING ERRCODE='P0E01',MESSAGE='Rollback enrollment preview';
 EXCEPTION WHEN SQLSTATE 'P0E01' THEN NULL;
 END;
 RETURN result;
END;
$$;

CREATE TABLE public.native_enrollment_drafts (
 tenant_id uuid NOT NULL REFERENCES public.tenants(id), id uuid NOT NULL,
 actor_membership_id uuid NOT NULL REFERENCES public.tenant_memberships(id), revision bigint NOT NULL DEFAULT 0,
 record jsonb NOT NULL, updated_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(tenant_id,id)
);
ALTER TABLE public.native_enrollment_drafts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.native_enrollment_drafts FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.native_enrollment_inputs(p_tenant uuid,p_actor uuid,p_auth_source text)
RETURNS jsonb LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
DECLARE school jsonb;
BEGIN
 LOCK TABLE public.operational_calendar_series,public.operational_calendar_segments,public.operational_calendar_occurrences,public.operational_calendar_changes IN SHARE ROW EXCLUSIVE MODE;
 LOCK TABLE public.tenant_memberships,public.roles,public.enrollments,public.students,public.people,public.instructors IN SHARE MODE;
 PERFORM public.operational_onboarding_owner(p_tenant,p_actor,p_auth_source);
 school:=public.operational_onboarding_gateway(p_tenant,p_actor,p_auth_source,'read');
 LOCK TABLE public.accounts,public.account_holders,public.student_accounts IN SHARE MODE;
 IF (SELECT count(*) FROM public.people WHERE tenant_id=p_tenant)>10000 OR (SELECT count(*) FROM public.operational_calendar_occurrences WHERE tenant_id=p_tenant)>50000 OR (SELECT count(*) FROM public.operational_calendar_series WHERE tenant_id=p_tenant)>500 THEN RAISE EXCEPTION 'Enrollment input scope exceeds review limit'; END IF;
 RETURN jsonb_build_object('school',school,
 'people',coalesce((SELECT jsonb_agg(jsonb_build_object('id',p.id,'first_name',p.first_name,'last_name',p.last_name,'email',p.email,'phone',p.phone,'date_of_birth',p.date_of_birth,'custom_fields',jsonb_build_object('staff_status',p.custom_fields->>'staff_status')) ORDER BY p.id) FROM public.people p WHERE tenant_id=p_tenant),'[]'::jsonb),
 'students',coalesce((SELECT jsonb_agg(jsonb_build_object('id',p.id,'person_id',p.person_id,'account_id',p.account_id) ORDER BY p.id) FROM public.students p WHERE tenant_id=p_tenant),'[]'::jsonb),
 'holders',coalesce((SELECT jsonb_agg(jsonb_build_object('person_id',p.person_id,'account_id',p.account_id) ORDER BY p.person_id,p.account_id) FROM public.account_holders p WHERE tenant_id=p_tenant),'[]'::jsonb),
 'instructors',coalesce((SELECT jsonb_agg(jsonb_build_object('person_id',p.person_id) ORDER BY p.id) FROM public.instructors p WHERE tenant_id=p_tenant),'[]'::jsonb),
 'series',coalesce((SELECT jsonb_agg(jsonb_build_object('id',p.id,'student_id',p.student_id) ORDER BY p.id) FROM public.operational_calendar_series p WHERE tenant_id=p_tenant),'[]'::jsonb),
 'occurrences',coalesce((SELECT jsonb_agg(jsonb_build_object('series_id',p.series_id,'teacher_person_id',p.teacher_person_id,'wall_start',p.wall_start,'duration_minutes',p.duration_minutes,'location',p.location,'room',p.room,'status',p.status) ORDER BY p.id) FROM public.operational_calendar_occurrences p WHERE tenant_id=p_tenant AND status='confirmed'),'[]'::jsonb));
END;
$$;
REVOKE ALL ON FUNCTION public.native_enrollment_inputs(uuid,uuid,text) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.native_enrollment_gateway(p_tenant uuid,p_actor uuid,p_auth_source text,p_action text,p_proposal jsonb DEFAULT NULL,p_fingerprint text DEFAULT NULL,p_operation uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE review jsonb; previous public.native_enrollment_operations; draft public.native_enrollment_drafts;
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
 RETURN previous.result;
 END IF;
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
 INSERT INTO public.native_enrollment_drafts VALUES(p_tenant,p_operation,p_actor,(p_proposal->>'revision')::bigint+1,p_proposal->'record',now())
 ON CONFLICT(tenant_id,id) DO UPDATE SET revision=excluded.revision,record=excluded.record,updated_at=excluded.updated_at;
 RETURN jsonb_build_object('revision',(p_proposal->>'revision')::bigint+1);
 END IF;
 RAISE EXCEPTION 'Explicit enrollment action required';
END;
$$;
REVOKE ALL ON FUNCTION public.operational_calendar_source_valid(uuid,uuid,boolean),public.native_enrollment_person(uuid,jsonb),public.create_native_enrollment(uuid,uuid,text,jsonb),public.preview_native_enrollment(uuid,uuid,text,jsonb),public.native_enrollment_gateway(uuid,uuid,text,text,jsonb,text,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.native_enrollment_gateway(uuid,uuid,text,text,jsonb,text,uuid) TO service_role;
COMMIT;
