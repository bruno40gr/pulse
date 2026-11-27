BEGIN;

-- Deliberate fail-closed checkpoint, not completed capacity/availability policy.
-- Onboarding teachers/rooms have no reviewed native identity mapping yet. No
-- combination of editable onboarding flags may certify a confirmed booking.
ALTER FUNCTION public.correct_operational_calendar(uuid,uuid,text,uuid,bigint,text,text,jsonb)
  RENAME TO correct_operational_calendar_before_settings_gate;

CREATE FUNCTION public.correct_operational_calendar(
  p_tenant uuid, p_actor uuid, p_auth_source text, p_series uuid,
  p_revision bigint, p_reason text, p_scope text, p_patch jsonb
) RETURNS jsonb LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
DECLARE school public.academy_workspaces; zone text;
BEGIN
  IF current_setting('transaction_isolation') <> 'read committed' THEN
    RAISE EXCEPTION 'Calendar corrections require read committed isolation'; END IF;
  LOCK TABLE public.operational_calendar_series, public.operational_calendar_segments,
    public.operational_calendar_occurrences, public.operational_calendar_changes IN SHARE ROW EXCLUSIVE MODE;
  LOCK TABLE public.tenant_memberships, public.roles, public.enrollments,
    public.students, public.people, public.instructors IN SHARE MODE;
  -- Authenticate/source-check before inspecting private school configuration.
  PERFORM public.read_operational_calendar_series(p_tenant,p_actor,p_auth_source,p_series,p_scope='end_schedule');
  LOCK TABLE public.academy_workspaces IN SHARE MODE;
  -- These two narrowly parsed scopes only release reservations. The underlying
  -- writer still validates every field, revision, reason, source and audit image.
  IF p_scope='end_schedule' OR (p_scope='occurrence' AND p_patch->>'status'='cancelled') THEN
    RETURN public.correct_operational_calendar_before_settings_gate(
      p_tenant,p_actor,p_auth_source,p_series,p_revision,p_reason,p_scope,p_patch);
  END IF;
  SELECT * INTO school FROM public.academy_workspaces WHERE tenant_id=p_tenant;
  IF NOT FOUND OR school.revision<0 OR school.state IS NULL OR
    jsonb_typeof(school.state->'setup') IS DISTINCT FROM 'object' OR
    jsonb_typeof(school.state#>'{snapshot,data}') IS DISTINCT FROM 'object' OR
    (school.state#>'{snapshot,data,demoSchool}' IS NOT NULL AND
      school.state#>'{snapshot,data,demoSchool}' IS DISTINCT FROM 'false'::jsonb)
  THEN RAISE EXCEPTION 'Saved school settings required before scheduling'; END IF;
  IF jsonb_typeof(school.state#>'{setup,school}') IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Saved school timezone requires verification'; END IF;
  IF jsonb_array_length(school.state#>'{setup,school}')<>1 THEN
    RAISE EXCEPTION 'Saved school timezone requires verification'; END IF;
  zone := school.state#>>'{setup,school,0,values,timezone}';
  IF zone IS NULL OR position('/' IN zone)=0 OR NOT EXISTS (SELECT 1 FROM pg_timezone_names WHERE name=zone)
    OR zone IS DISTINCT FROM (SELECT timezone FROM public.operational_calendar_series WHERE id=p_series AND tenant_id=p_tenant)
  THEN RAISE EXCEPTION 'Saved school timezone requires verification'; END IF;
  -- No readiness flag, native-looking UUID or matching display name in mutable
  -- setup JSON can bypass this gate. A later reviewed implementation must check
  -- identity evidence, capacity semantics, service, availability and occupancy.
  RAISE EXCEPTION 'School resource verification required before scheduling';
END;
$$;
REVOKE ALL ON FUNCTION public.correct_operational_calendar_before_settings_gate(uuid,uuid,text,uuid,bigint,text,text,jsonb),
  public.correct_operational_calendar(uuid,uuid,text,uuid,bigint,text,text,jsonb)
  FROM PUBLIC,anon,authenticated,service_role;
COMMIT;