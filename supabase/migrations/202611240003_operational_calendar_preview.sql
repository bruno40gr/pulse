BEGIN;

-- Still unavailable to runtime roles. No SECURITY DEFINER or grants.
CREATE FUNCTION public.read_operational_calendar_series(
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
  IF NOT EXISTS (
    SELECT 1 FROM public.operational_calendar_series s
    JOIN public.enrollments e ON e.id = s.enrollment_id AND e.tenant_id = s.tenant_id
    JOIN public.students st ON st.id = e.student_id AND st.tenant_id = e.tenant_id
    JOIN public.people p ON p.id = st.person_id AND p.tenant_id = st.tenant_id
    WHERE s.id = p_series AND s.tenant_id = p_tenant AND st.id = s.student_id
      AND ((e.status = 'active' AND e.custom_fields->>'status' = 'active') OR
        (p_lifecycle_review IS TRUE AND e.status = 'ended' AND e.custom_fields->>'status' = 'ended'))
      AND e.custom_fields->>'subscription_id' = s.source_subscription_id
      AND e.custom_fields->>'source_client_id' = s.source_client_id
      AND e.custom_fields->>'source_staff_id' = s.source_staff_id
      AND p.custom_fields->>'external_id' = s.source_client_id
      AND (SELECT count(*) FROM public.enrollments other WHERE other.tenant_id = s.tenant_id
        AND other.custom_fields->>'subscription_id' = s.source_subscription_id) = 1
      AND (SELECT count(*) FROM public.people other WHERE other.tenant_id = s.tenant_id
        AND other.custom_fields->>'external_id' = s.source_client_id) = 1
  ) THEN RAISE EXCEPTION 'Source ownership or active lifecycle requires review'; END IF;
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

CREATE FUNCTION public.preview_operational_calendar_correction(
  p_tenant uuid, p_actor uuid, p_auth_source text, p_series uuid,
  p_revision bigint, p_reason text, p_scope text, p_patch jsonb
) RETURNS jsonb LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
DECLARE
  before_state jsonb;
  after_state jsonb;
  preview jsonb;
  settings_identity jsonb;
BEGIN
  -- Acquire outside the rollback block so locks also protect an enclosing apply.
  LOCK TABLE public.operational_calendar_series, public.operational_calendar_segments,
    public.operational_calendar_occurrences, public.operational_calendar_changes IN SHARE ROW EXCLUSIVE MODE;
  LOCK TABLE public.tenant_memberships, public.roles, public.enrollments,
    public.students, public.people, public.instructors IN SHARE MODE;
  -- Saved onboarding participates in the same approval snapshot. Lock the table
  -- rather than only an existing row: provisioning an absent workspace must also
  -- invalidate an approval. Save does not acquire calendar locks in reverse order.
  LOCK TABLE public.academy_workspaces IN SHARE MODE;
  SELECT jsonb_build_object('revision', w.revision, 'settings_sha256',
    encode(sha256(convert_to(coalesce(w.state->'setup','null'::jsonb)::text,'UTF8')),'hex'))
    INTO settings_identity FROM public.academy_workspaces w WHERE w.tenant_id=p_tenant;
  settings_identity := coalesce(settings_identity, jsonb_build_object('revision',NULL,'settings_sha256',NULL));
  BEGIN
    before_state := public.read_operational_calendar_series(p_tenant, p_actor, p_auth_source, p_series, p_scope = 'end_schedule');
    -- Keep private source evidence out of the HTTP response, but bind its exact
    -- contents to approval so privileged maintenance cannot silently stale it.
    SELECT before_state || jsonb_build_object('evidence_fingerprint', encode(sha256(convert_to(
      jsonb_build_object('series', to_jsonb(s) - 'revision', 'enrollment',
        (SELECT to_jsonb(e) FROM public.enrollments e WHERE e.id = s.enrollment_id), 'occurrences',
        (SELECT jsonb_agg(jsonb_build_object('id', o.id, 'source_evidence', o.source_evidence) ORDER BY o.original_date)
          FROM public.operational_calendar_occurrences o WHERE o.series_id = p_series))::text, 'UTF8')), 'hex'))
      INTO before_state FROM public.operational_calendar_series s WHERE s.id = p_series;
    PERFORM public.correct_operational_calendar(p_tenant, p_actor, p_auth_source, p_series,
      p_revision, p_reason, p_scope, p_patch);
    after_state := public.read_operational_calendar_series(p_tenant, p_actor, p_auth_source, p_series, p_scope = 'end_schedule');
    -- Newly generated UUIDs/audit timestamps are intentionally not preview identity.
    -- All scheduling fields and original-date keys remain part of the comparison.
    SELECT coalesce(jsonb_agg(value - 'id' ORDER BY value->>'original_date'), '[]'::jsonb)
      INTO preview FROM jsonb_array_elements(before_state->'occurrences');
    before_state := jsonb_set(before_state - 'latest_change', '{occurrences}', preview);
    SELECT coalesce(jsonb_agg(value - 'id' ORDER BY value->>'original_date'), '[]'::jsonb)
      INTO preview FROM jsonb_array_elements(after_state->'occurrences');
    after_state := jsonb_set(after_state - 'latest_change', '{occurrences}', preview);
    preview := jsonb_build_object('version', 1, 'scope', p_scope, 'before', before_state, 'after', after_state,
      'school_settings', settings_identity);
    preview := preview || jsonb_build_object('fingerprint', encode(sha256(convert_to(preview::text, 'UTF8')), 'hex'));
    RAISE EXCEPTION USING ERRCODE = 'P0C01', MESSAGE = 'Rollback calendar preview';
  EXCEPTION WHEN SQLSTATE 'P0C01' THEN
    -- PL/pgSQL variables survive; every schedule/revision/audit write is undone.
    NULL;
  END;
  RETURN preview;
END;
$$;

CREATE FUNCTION public.apply_operational_calendar_correction(
  p_tenant uuid, p_actor uuid, p_auth_source text, p_series uuid,
  p_revision bigint, p_reason text, p_scope text, p_patch jsonb, p_preview_fingerprint text
) RETURNS jsonb LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
DECLARE preview jsonb;
BEGIN
  preview := public.preview_operational_calendar_correction(p_tenant, p_actor, p_auth_source,
    p_series, p_revision, p_reason, p_scope, p_patch);
  IF p_preview_fingerprint IS NULL OR p_preview_fingerprint IS DISTINCT FROM preview->>'fingerprint' THEN
    RAISE EXCEPTION 'Calendar preview changed; review again';
  END IF;
  RETURN public.correct_operational_calendar(p_tenant, p_actor, p_auth_source, p_series,
    p_revision, p_reason, p_scope, p_patch);
END;
$$;

REVOKE ALL ON FUNCTION public.read_operational_calendar_series(uuid, uuid, text, uuid, boolean),
  public.preview_operational_calendar_correction(uuid, uuid, text, uuid, bigint, text, text, jsonb),
  public.apply_operational_calendar_correction(uuid, uuid, text, uuid, bigint, text, text, jsonb, text)
  FROM PUBLIC, anon, authenticated, service_role;
COMMIT;