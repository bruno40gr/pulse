BEGIN;

-- Apply a reviewed correction to one lesson occurrence. The calendar tables are
-- created outside this migration chain, so fail loudly instead of half-working.
DO $preflight$
BEGIN
  IF to_regclass('public.operational_calendar_series') IS NULL
     OR to_regclass('public.operational_calendar_occurrences') IS NULL
     OR to_regclass('public.operational_calendar_changes') IS NULL
     OR to_regclass('public.academy_workspaces') IS NULL THEN
    RAISE EXCEPTION 'Operational calendar tables are required before corrections' USING ERRCODE = '55000';
  END IF;
  IF to_regprocedure('public.operational_onboarding_owner(uuid,uuid,text)') IS NULL
     OR to_regprocedure('public.operational_calendar_image(uuid)') IS NULL
     OR to_regprocedure('public.read_operational_calendar_series(uuid,uuid,text,uuid)') IS NULL THEN
    RAISE EXCEPTION 'Operational calendar helpers are required before corrections' USING ERRCODE = '55000';
  END IF;
END $preflight$;

CREATE OR REPLACE FUNCTION public.apply_operational_calendar_correction(
  p_tenant uuid, p_actor uuid, p_auth_source text, p_series uuid,
  p_revision bigint, p_reason text, p_scope text, p_patch jsonb
) RETURNS jsonb LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
DECLARE
  school public.academy_workspaces;
  series public.operational_calendar_series;
  occurrence public.operational_calendar_occurrences;
  moved_student uuid;
  before_image jsonb;
  after_image jsonb;
  next_wall timestamp;
  next_duration integer;
  next_teacher uuid;
  next_location text;
  next_room text;
  next_status text;
BEGIN
  IF current_setting('transaction_isolation') <> 'read committed' THEN
    RAISE EXCEPTION 'Calendar corrections require read committed isolation';
  END IF;
  LOCK TABLE public.operational_calendar_series, public.operational_calendar_segments,
    public.operational_calendar_occurrences, public.operational_calendar_changes
    IN SHARE ROW EXCLUSIVE MODE;
  LOCK TABLE public.tenant_memberships, public.roles, public.enrollments, public.students, public.people
    IN SHARE MODE;
  PERFORM public.operational_onboarding_owner(p_tenant, p_actor, p_auth_source);

  -- Series, end-of-schedule and reversal corrections are not implemented. Refuse
  -- rather than half-apply a schedule change the caller believes happened.
  IF p_scope IS DISTINCT FROM 'occurrence' THEN
    RAISE EXCEPTION 'Correction scope is not supported yet';
  END IF;
  IF jsonb_typeof(p_patch) IS DISTINCT FROM 'object'
     OR length(btrim(coalesce(p_reason, ''))) NOT BETWEEN 1 AND 2000 THEN
    RAISE EXCEPTION 'Invalid correction';
  END IF;
  IF (SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(p_patch) k) IS DISTINCT FROM
      ARRAY['duration_minutes', 'location', 'occurrence_id', 'room', 'status', 'teacher_person_id', 'wall_start']::text[] THEN
    RAISE EXCEPTION 'Invalid correction patch';
  END IF;
  IF coalesce(p_patch->>'wall_start', '') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T([01][0-9]|2[0-3]):[0-5][0-9]:00$'
     OR coalesce(p_patch->>'duration_minutes', '') !~ '^[0-9]{1,3}$'
     OR (p_patch->>'duration_minutes')::int NOT BETWEEN 1 AND 720
     OR coalesce(p_patch->>'status', '') NOT IN ('confirmed', 'cancelled')
     OR coalesce(p_patch->>'occurrence_id', '') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     OR coalesce(p_patch->>'teacher_person_id', '') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     OR length(btrim(coalesce(p_patch->>'location', ''))) NOT BETWEEN 1 AND 200
     OR length(btrim(coalesce(p_patch->>'room', ''))) NOT BETWEEN 1 AND 200 THEN
    RAISE EXCEPTION 'Invalid correction patch';
  END IF;

  SELECT * INTO school FROM public.academy_workspaces WHERE tenant_id = p_tenant;
  IF NOT FOUND OR school.state #> '{snapshot,data,demoSchool}' IS DISTINCT FROM 'false'::jsonb THEN
    RAISE EXCEPTION 'Saved live school settings required';
  END IF;

  -- The series carries its own revision; a correction made against a stale read
  -- must not overwrite a schedule someone else has since changed.
  SELECT * INTO series FROM public.operational_calendar_series
    WHERE id = p_series AND tenant_id = p_tenant;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Calendar series not found in this account';
  END IF;
  IF series.revision <> p_revision THEN
    RAISE EXCEPTION 'Stale calendar revision';
  END IF;
  before_image := public.operational_calendar_image(p_series);

  SELECT * INTO occurrence FROM public.operational_calendar_occurrences
    WHERE id = (p_patch->>'occurrence_id')::uuid AND tenant_id = p_tenant AND series_id = p_series;
  IF NOT FOUND OR occurrence.status IS DISTINCT FROM 'confirmed' THEN
    RAISE EXCEPTION 'Lesson not found or no longer movable';
  END IF;

  next_wall := (p_patch->>'wall_start')::timestamp;
  next_duration := (p_patch->>'duration_minutes')::int;
  next_teacher := (p_patch->>'teacher_person_id')::uuid;
  next_location := btrim(p_patch->>'location');
  next_room := btrim(p_patch->>'room');
  next_status := p_patch->>'status';

  IF NOT EXISTS(SELECT 1 FROM public.people WHERE id = next_teacher AND tenant_id = p_tenant) THEN
    RAISE EXCEPTION 'Teacher not found in this account';
  END IF;
  SELECT student_id INTO moved_student FROM public.operational_calendar_series
    WHERE id = p_series AND tenant_id = p_tenant;

  -- Same exclusive resource semantics as provisioning: a confirmed lesson cannot
  -- share a teacher, a room, or a student with another confirmed lesson in time.
  -- Shared groups are never inferred.
  IF next_status = 'confirmed' AND EXISTS(
    SELECT 1 FROM public.operational_calendar_occurrences o
    JOIN public.operational_calendar_series s ON s.id = o.series_id AND s.tenant_id = o.tenant_id
    WHERE o.tenant_id = p_tenant AND o.id <> occurrence.id AND o.status = 'confirmed'
      AND (o.teacher_person_id = next_teacher
        OR (o.location = next_location AND o.room = next_room)
        OR (moved_student IS NOT NULL AND s.student_id = moved_student))
      AND tsrange(o.wall_start, o.wall_start + o.duration_minutes * interval '1 minute', '[)')
          && tsrange(next_wall, next_wall + next_duration * interval '1 minute', '[)')
  ) THEN
    RAISE EXCEPTION 'Calendar resource overlap';
  END IF;

  UPDATE public.operational_calendar_occurrences
    SET wall_start = next_wall, duration_minutes = next_duration, teacher_person_id = next_teacher,
        location = next_location, room = next_room, status = next_status,
        -- A corrected occurrence no longer follows its series pattern.
        is_exception = true
    WHERE id = occurrence.id AND tenant_id = p_tenant;

  UPDATE public.operational_calendar_series
    SET revision = revision + 1
    WHERE id = p_series AND tenant_id = p_tenant;

  after_image := public.operational_calendar_image(p_series);

  INSERT INTO public.operational_calendar_changes(
    tenant_id, series_id, actor_membership_id, auth_source, changed_at, reason, scope,
    effective_from, occurrence_id, reverses_change_id, before_revision, after_revision, before_image, after_image)
    VALUES(p_tenant, p_series, p_actor, p_auth_source, now(), btrim(p_reason), p_scope,
      NULL, occurrence.id, NULL, p_revision, p_revision + 1, before_image, after_image);

  RETURN jsonb_build_object(
    'scope', p_scope,
    'revision', p_revision + 1,
    'series', public.read_operational_calendar_series(p_tenant, p_actor, p_auth_source, p_series)
  );
END;
$$;

DO $grants$
BEGIN
  EXECUTE 'REVOKE ALL ON FUNCTION public.apply_operational_calendar_correction(uuid,uuid,text,uuid,bigint,text,text,jsonb) FROM PUBLIC';
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON FUNCTION public.apply_operational_calendar_correction(uuid,uuid,text,uuid,bigint,text,text,jsonb) FROM anon';
  END IF;
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON FUNCTION public.apply_operational_calendar_correction(uuid,uuid,text,uuid,bigint,text,text,jsonb) FROM authenticated';
  END IF;
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.apply_operational_calendar_correction(uuid,uuid,text,uuid,bigint,text,text,jsonb) TO service_role';
  END IF;
END $grants$;

COMMENT ON FUNCTION public.apply_operational_calendar_correction(uuid,uuid,text,uuid,bigint,text,text,jsonb)
  IS 'Applies one reviewed occurrence correction. Same exclusive resource rule as provisioning, audited in operational_calendar_changes with before and after images.';

COMMIT;
