BEGIN;

-- Development foundation only. No population, API grants, or feature enablement.
-- A separately reviewed writer must supply authenticated membership/source context.
CREATE TABLE public.operational_calendar_series (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES public.tenants(id),
  enrollment_id uuid NOT NULL REFERENCES public.enrollments(id),
  student_id uuid NOT NULL REFERENCES public.students(id),
  source_subscription_id text NOT NULL,
  source_client_id text NOT NULL,
  source_staff_id text NOT NULL,
  source_evidence jsonb NOT NULL CHECK (jsonb_typeof(source_evidence) = 'object'),
  proposal_sha256 text NOT NULL CHECK (proposal_sha256 ~ '^[a-f0-9]{64}$'),
  timezone text NOT NULL,
  starts_on date NOT NULL,
  through_date date NOT NULL,
  revision bigint NOT NULL DEFAULT 0 CHECK (revision >= 0),
  UNIQUE (tenant_id, source_subscription_id),
  UNIQUE (tenant_id, id),
  CHECK (through_date >= starts_on AND through_date <= starts_on + 366)
);

CREATE TABLE public.operational_calendar_segments (
  series_id uuid NOT NULL REFERENCES public.operational_calendar_series(id),
  effective_from date NOT NULL,
  weekday integer NOT NULL CHECK (weekday BETWEEN 0 AND 6),
  lesson_time time NOT NULL CHECK (extract(second FROM lesson_time) = 0),
  duration_minutes integer NOT NULL CHECK (duration_minutes BETWEEN 1 AND 720),
  teacher_person_id uuid NOT NULL REFERENCES public.people(id),
  location text NOT NULL CHECK (length(trim(location)) BETWEEN 1 AND 200),
  room text NOT NULL CHECK (length(trim(room)) BETWEEN 1 AND 200),
  PRIMARY KEY (series_id, effective_from),
  CHECK (extract(epoch FROM lesson_time) + duration_minutes * 60 < 86400)
);

CREATE TABLE public.operational_calendar_occurrences (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  series_id uuid NOT NULL,
  original_date date NOT NULL,
  wall_start timestamp NOT NULL,
  duration_minutes integer NOT NULL CHECK (duration_minutes BETWEEN 1 AND 720),
  teacher_person_id uuid NOT NULL REFERENCES public.people(id),
  location text NOT NULL CHECK (length(trim(location)) BETWEEN 1 AND 200),
  room text NOT NULL CHECK (length(trim(room)) BETWEEN 1 AND 200),
  status text NOT NULL DEFAULT 'confirmed' CHECK (status IN ('confirmed', 'cancelled')),
  is_exception boolean NOT NULL DEFAULT false,
  source_evidence jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(source_evidence) = 'object'),
  UNIQUE (series_id, original_date),
  FOREIGN KEY (tenant_id, series_id) REFERENCES public.operational_calendar_series(tenant_id, id),
  CHECK (date_trunc('minute', wall_start) = wall_start),
  CHECK ((wall_start + duration_minutes * interval '1 minute')::date = wall_start::date),
  CHECK (source_evidence = '{}'::jsonb OR is_exception)
);

CREATE TABLE public.operational_calendar_changes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  series_id uuid NOT NULL,
  actor_membership_id uuid NOT NULL REFERENCES public.tenant_memberships(id),
  auth_source text NOT NULL CHECK (auth_source IN ('supabase', 'legacy')),
  changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  reason text NOT NULL CHECK (length(trim(reason)) BETWEEN 1 AND 2000),
  scope text NOT NULL CHECK (scope IN ('series_from_date', 'occurrence', 'reversal', 'end_schedule')),
  effective_from date,
  occurrence_id uuid,
  reverses_change_id uuid REFERENCES public.operational_calendar_changes(id),
  before_revision bigint NOT NULL,
  after_revision bigint NOT NULL,
  before_image jsonb NOT NULL,
  after_image jsonb NOT NULL,
  FOREIGN KEY (tenant_id, series_id) REFERENCES public.operational_calendar_series(tenant_id, id),
  UNIQUE (series_id, after_revision),
  CHECK (after_revision = before_revision + 1)
);

ALTER TABLE public.operational_calendar_series ADD COLUMN cancel_from timestamp;

CREATE FUNCTION public.operational_calendar_image(p_series uuid) RETURNS jsonb
LANGUAGE sql STABLE SET search_path = pg_catalog, public AS $$
  SELECT jsonb_build_object(
    'cancel_from', (SELECT cancel_from FROM public.operational_calendar_series WHERE id = p_series),
    'segments', coalesce((SELECT jsonb_agg(to_jsonb(s) ORDER BY effective_from)
      FROM public.operational_calendar_segments s WHERE series_id = p_series), '[]'::jsonb),
    'occurrences', coalesce((SELECT jsonb_agg(to_jsonb(o) ORDER BY original_date)
      FROM public.operational_calendar_occurrences o WHERE series_id = p_series), '[]'::jsonb))
$$;

CREATE FUNCTION public.correct_operational_calendar(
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
  IF NOT EXISTS (
    SELECT 1 FROM public.enrollments e JOIN public.students st ON st.id = e.student_id AND st.tenant_id = e.tenant_id
    JOIN public.people p ON p.id = st.person_id AND p.tenant_id = st.tenant_id
    WHERE e.id = s.enrollment_id AND e.tenant_id = p_tenant AND st.id = s.student_id
      AND ((e.status = 'active' AND e.custom_fields->>'status' = 'active') OR
        (p_scope = 'end_schedule' AND e.status = 'ended' AND e.custom_fields->>'status' = 'ended'))
      AND e.custom_fields->>'subscription_id' = s.source_subscription_id
      AND e.custom_fields->>'source_client_id' = s.source_client_id
      AND e.custom_fields->>'source_staff_id' = s.source_staff_id
      AND p.custom_fields->>'external_id' = s.source_client_id
  ) OR (SELECT count(*) FROM public.enrollments e WHERE e.tenant_id = p_tenant AND
    e.custom_fields->>'subscription_id' = s.source_subscription_id) <> 1
    OR (SELECT count(*) FROM public.people p WHERE p.tenant_id = p_tenant AND
      p.custom_fields->>'external_id' = s.source_client_id) <> 1
  THEN RAISE EXCEPTION 'Source ownership or active lifecycle requires review'; END IF;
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

ALTER TABLE public.operational_calendar_series ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.operational_calendar_segments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.operational_calendar_occurrences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.operational_calendar_changes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.operational_calendar_series, public.operational_calendar_segments,
  public.operational_calendar_occurrences, public.operational_calendar_changes FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.operational_calendar_image(uuid),
  public.correct_operational_calendar(uuid, uuid, text, uuid, bigint, text, text, jsonb)
  FROM PUBLIC, anon, authenticated, service_role;
COMMIT;