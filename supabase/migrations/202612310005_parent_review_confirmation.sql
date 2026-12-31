-- Scheduling › ODE-121. Upgrade already-installed gateways independently of staff billing.
BEGIN;

CREATE OR REPLACE FUNCTION public.parent_lesson_change_gateway(
  p_tenant uuid,
  p_login uuid,
  p_action text,
  p_payload jsonb DEFAULT '{}'::jsonb
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_holder uuid;
  v_account uuid;
  v_lesson uuid;
  v_scope text;
  v_change_type text;
  v_proposed timestamp without time zone;
  v_proposed_text text;
  v_version text;
  v_note text;
  v_client_request_id uuid;
  v_request_id uuid;
  v_opts jsonb;
  v_occ public.operational_calendar_occurrences;
  v_series public.operational_calendar_series;
  v_existing public.parent_lesson_change_requests;
  v_mode text;
  v_notice int;
  v_timely boolean;
  v_credit boolean;
  v_policy_summary text;
  v_credit_effect text;
  v_uncertainty text;
  v_outcome text;
  v_ref text;
  v_new_id uuid;
  v_finish timestamp without time zone;
  v_immediate_result jsonb;
  v_review text;
BEGIN
  IF p_action IS NULL OR p_action NOT IN ('list', 'preview', 'submit', 'withdraw') THEN
    RAISE invalid_parameter_value;
  END IF;

  PERFORM public.parent_login_schedule(p_tenant, p_login);

  SELECT g.person_id, g.account_id
  INTO STRICT v_holder, v_account
  FROM public.parent_portal_grants g
  JOIN public.account_holders h
    ON (h.tenant_id, h.account_id, h.person_id) = (g.tenant_id, g.account_id, g.person_id)
  JOIN public.people p
    ON p.tenant_id = g.tenant_id AND p.id = g.person_id
  WHERE g.tenant_id = p_tenant
    AND g.login_id = p_login
    AND g.revoked_at IS NULL
  FOR SHARE OF g, h, p;

  -- Action 1: list this family's lesson change requests only
  IF p_action = 'list' THEN
    RETURN jsonb_build_object(
      'requests',
      coalesce((
        SELECT jsonb_agg(public.serialize_parent_lesson_change_request(p_tenant, r.id) ORDER BY r.created_at DESC, r.id)
        FROM public.parent_lesson_change_requests r
        WHERE r.tenant_id = p_tenant AND r.account_id = v_account
      ), '[]'::jsonb)
    );
  END IF;

  -- Action 2: withdraw a pending request owned by this family
  IF p_action = 'withdraw' THEN
    v_request_id := (p_payload->>'requestId')::uuid;
    IF v_request_id IS NULL THEN RAISE invalid_parameter_value; END IF;

    SELECT * INTO v_existing
    FROM public.parent_lesson_change_requests
    WHERE tenant_id = p_tenant AND id = v_request_id
    FOR UPDATE;

    IF NOT FOUND OR v_existing.account_id IS DISTINCT FROM v_account THEN
      RAISE insufficient_privilege;
    END IF;
    IF v_existing.status <> 'pending' THEN
      RAISE EXCEPTION 'Only pending requests can be withdrawn.' USING ERRCODE = 'PT409';
    END IF;

    UPDATE public.parent_lesson_change_requests
    SET status = 'withdrawn',
        withdrawn_at = clock_timestamp(),
        updated_at = clock_timestamp(),
        outcome_summary = 'Withdrawn before staff review. Your original lesson remains scheduled.'
    WHERE tenant_id = p_tenant AND id = v_request_id;

    INSERT INTO public.parent_lesson_change_events(tenant_id, request_id, actor_id, actor_kind, event_type, detail)
    VALUES (p_tenant, v_request_id, v_holder, 'parent', 'withdrawn', jsonb_build_object('referenceCode', v_existing.reference_code));

    RETURN jsonb_build_object('request', public.serialize_parent_lesson_change_request(p_tenant, v_request_id));
  END IF;

  -- Action 3 & 4: preview or submit
  v_lesson := (p_payload->>'lesson')::uuid;
  v_scope := coalesce(p_payload->>'scope', 'one_time');
  v_change_type := coalesce(p_payload->>'changeType', 'move');
  v_proposed_text := nullif(trim(coalesce(p_payload->>'proposedStart', '')), '');
  v_note := left(trim(coalesce(p_payload->>'note', '')), 500);

  IF v_lesson IS NULL OR v_scope NOT IN ('one_time', 'recurring') OR v_change_type NOT IN ('move', 'cancel') THEN
    RAISE invalid_parameter_value;
  END IF;
  IF (v_change_type = 'cancel') <> (v_proposed_text IS NULL) THEN
    RAISE invalid_parameter_value;
  END IF;
  IF v_proposed_text IS NOT NULL THEN
    IF v_proposed_text !~ '^\d{4}-\d\d-\d\dT\d\d:\d\d$' THEN RAISE invalid_parameter_value; END IF;
    v_proposed := replace(v_proposed_text, 'T', ' ')::timestamp without time zone;
    IF NOT isfinite(v_proposed) OR date_trunc('minute', v_proposed) <> v_proposed THEN
      RAISE invalid_parameter_value;
    END IF;
  END IF;

  -- Serialize retries before taking calendar locks.
  IF p_action = 'submit' THEN
    v_client_request_id := (p_payload->>'clientRequestId')::uuid;
    v_version := nullif(trim(coalesce(p_payload->>'version', '')), '');
    IF v_client_request_id IS NULL OR v_version IS NULL THEN
      RAISE invalid_parameter_value;
    END IF;

    PERFORM pg_advisory_xact_lock(hashtextextended(p_tenant::text || v_account::text || v_client_request_id::text, 0));
    SELECT * INTO v_existing
    FROM public.parent_lesson_change_requests
    WHERE tenant_id = p_tenant AND account_id = v_account AND client_request_id = v_client_request_id;
    IF FOUND THEN
      IF (v_existing.holder_id,v_existing.occurrence_id,v_existing.scope,v_existing.change_type,
          v_existing.proposed_start,v_existing.parent_note,v_existing.snapshot_version)
         IS DISTINCT FROM (v_holder,v_lesson,v_scope,v_change_type,v_proposed,v_note,v_version) THEN
        RAISE EXCEPTION 'Request details changed. Review again.' USING ERRCODE='PT409';
      END IF;
      RETURN jsonb_build_object(
        'duplicate', true,
        'request', public.serialize_parent_lesson_change_request(p_tenant, v_existing.id)
      );
    END IF;

    LOCK TABLE public.operational_calendar_series, public.operational_calendar_segments,
      public.operational_calendar_occurrences, public.operational_calendar_changes IN SHARE ROW EXCLUSIVE MODE;
    LOCK TABLE public.operational_calendar_series_students, public.academy_workspaces,
      public.operational_lesson_attendance, public.makeup_credits IN SHARE MODE;

    -- Re-check active parent grant under lock (revoked access fails cleanly)
    PERFORM 1
    FROM public.parent_portal_grants g
    WHERE g.tenant_id = p_tenant AND g.login_id = p_login AND g.account_id = v_account AND g.revoked_at IS NULL
    FOR SHARE OF g;
    IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
  END IF;

  -- Verify lesson ownership strictly belongs to v_account
  SELECT oc.* INTO STRICT v_occ
  FROM public.operational_calendar_occurrences oc
  JOIN public.operational_calendar_series sr ON sr.tenant_id = oc.tenant_id AND sr.id = oc.series_id
  JOIN public.students st ON st.tenant_id = sr.tenant_id AND st.id = sr.student_id AND st.account_id = v_account
  WHERE oc.tenant_id = p_tenant AND oc.id = v_lesson;

  SELECT * INTO STRICT v_series
  FROM public.operational_calendar_series
  WHERE tenant_id = p_tenant AND id = v_occ.series_id;

  v_opts := public.parent_lesson_options(p_tenant, v_account, v_lesson);
  IF v_opts IS NULL THEN
    RAISE EXCEPTION 'This lesson can no longer be changed. Reload your schedule to see the latest status.' USING ERRCODE = 'PT409';
  END IF;

  v_notice := coalesce((v_opts->>'notice')::int, 24);
  v_timely := coalesce(v_opts->>'timely', 'false') = 'true';
  v_credit := coalesce(v_opts->>'credit', 'false') = 'true';

  IF (v_change_type='move' AND (v_opts->>'move')::boolean IS NOT TRUE)
    OR (v_change_type='cancel' AND (v_scope<>'one_time' OR (v_opts->>'cancel')::boolean IS NOT TRUE)) THEN
    RAISE insufficient_privilege;
  END IF;
  IF v_scope='recurring' AND (v_occ.is_exception OR abs(v_proposed::date-v_occ.original_date)>=7
    OR EXISTS (SELECT FROM public.operational_calendar_segments WHERE series_id=v_series.id AND effective_from>v_occ.original_date)) THEN
    RAISE EXCEPTION 'Review the weekly series with staff before changing this lesson.' USING ERRCODE='PT409';
  END IF;

  -- Determine whether this change completes immediately or goes to staff approval
  IF v_scope = 'one_time' AND v_change_type = 'move' AND coalesce(v_opts->>'move', 'false') = 'true' AND v_timely THEN
    v_mode := 'immediate';
    v_policy_summary := format('More than %s hours before the lesson. Your reschedule updates the schedule right away.', v_notice);
    v_credit_effect := 'No makeup credit is used or lost.';
    v_uncertainty := NULL;
  ELSIF v_scope = 'one_time' AND v_change_type = 'cancel' AND coalesce(v_opts->>'cancel', 'false') = 'true' THEN
    v_mode := 'immediate';
    v_policy_summary := CASE WHEN v_timely
      THEN format('At least %s hours before the lesson. Cancellation applies immediately under academy policy.', v_notice)
      ELSE format('Less than %s hours before the lesson. Cancellation applies immediately as a late cancellation.', v_notice)
    END;
    v_credit_effect := CASE WHEN v_credit
      THEN 'Issues 1 makeup credit to this student.'
      ELSE 'No makeup credit is issued for this cancellation.'
    END;
    v_uncertainty := NULL;
  ELSE
    v_mode := 'staff_approval';
    IF v_scope = 'recurring' THEN
      v_policy_summary := 'Ongoing weekly schedule changes require academy staff approval. Your current weekly lesson stays booked until approved.';
      v_credit_effect := 'No makeup credits are used or changed while this request is pending.';
      v_uncertainty := 'Future weekly slots depend on ongoing teacher and room availability; staff will confirm whether every upcoming week can move.';
    ELSE
      v_policy_summary := format('Within %s hours of the lesson, so staff approval is required. Your current lesson stays booked until staff decide.', v_notice);
      v_credit_effect := 'No makeup credit is used or lost unless staff approve the change.';
      v_uncertainty := 'Short-notice slot availability is confirmed by academy staff before your schedule changes.';
    END IF;
  END IF;

  -- Check student-level overlap & future timing when moving
  IF v_change_type = 'move' THEN
    v_finish := v_proposed + make_interval(mins => v_occ.duration_minutes);
    IF v_proposed = v_occ.wall_start THEN
      RAISE EXCEPTION 'Choose a different day or time from the current lesson.' USING ERRCODE = 'PT409';
    END IF;
    IF (public.operational_calendar_unique_instant(v_proposed, v_series.timezone) > clock_timestamp()) IS NOT TRUE THEN
      RAISE EXCEPTION 'Choose a future day and time.' USING ERRCODE = 'PT409';
    END IF;
    IF EXISTS (
      SELECT 1
      FROM public.operational_calendar_occurrences other
      JOIN public.operational_calendar_series_students m
        ON m.tenant_id = other.tenant_id AND m.series_id = other.series_id
      WHERE other.tenant_id = p_tenant
        AND other.id <> v_occ.id
        AND other.status = 'confirmed'
        AND m.student_id = v_series.student_id
        AND m.joined_on <= other.original_date
        AND (m.left_on IS NULL OR m.left_on > other.original_date)
        AND tsrange(other.wall_start, other.wall_start + make_interval(mins => other.duration_minutes))
            && tsrange(v_proposed, v_finish)
    ) THEN
      RAISE EXCEPTION 'This student already has another lesson at that time.' USING ERRCODE = 'PT409';
    END IF;
  END IF;

  -- Keep the underlying lesson version separate from the specific family choice.
  v_review := encode(sha256(convert_to(jsonb_build_array(
    p_tenant,v_account,v_holder,v_lesson,v_opts->>'version',v_scope,v_change_type,
    v_proposed,v_mode,v_policy_summary,0,v_credit_effect,v_uncertainty,v_note
  )::text,'UTF8')),'hex');

  -- Preview returns exact arrangements, terms, fees, credits, uncertainty, mode, and version hash
  IF p_action = 'preview' THEN
    RETURN jsonb_build_object(
      'lesson', v_occ.id,
      'seriesId', v_series.id,
      'studentId', v_series.student_id,
      'scope', v_scope,
      'changeType', v_change_type,
      'executionMode', v_mode,
      'originalStart', to_char(v_occ.wall_start, 'YYYY-MM-DD"T"HH24:MI'),
      'proposedStart', v_proposed_text,
      'durationMinutes', v_occ.duration_minutes,
      'timezone', v_series.timezone,
      'policySummary', v_policy_summary,
      'feeCents', 0,
      'creditEffect', v_credit_effect,
      'uncertainty', v_uncertainty,
      'version', v_review,
      'noticeHours', v_notice,
      'timely', v_timely
    );
  END IF;

  -- Submit: recheck version hash so any material schedule/policy change asks for fresh confirmation
  IF v_review IS DISTINCT FROM v_version THEN
    RAISE EXCEPTION 'Schedule details or policy changed while you were reviewing. Refresh and confirm again.' USING ERRCODE = 'PT409';
  END IF;

  v_new_id := gen_random_uuid();
  v_ref := 'CHG-' || upper(substr(replace(v_new_id::text, '-', ''), 1, 6));

  IF v_mode = 'immediate' THEN
    v_immediate_result := public.change_parent_lesson(
      p_tenant, p_login, v_occ.id, v_opts->>'version', v_change_type, v_proposed
    );
    v_outcome := CASE
      WHEN v_change_type = 'move' THEN 'Schedule updated immediately to ' || to_char(v_proposed, 'Mon DD, YYYY HH12:MI AM') || '.'
      WHEN coalesce(v_immediate_result->>'credit', 'false') = 'true' THEN 'Lesson cancelled immediately. 1 makeup credit was added to this student.'
      ELSE 'Lesson cancelled immediately. No makeup credit was issued under academy policy.'
    END;

    INSERT INTO public.parent_lesson_change_requests(
      id, tenant_id, reference_code, client_request_id, account_id, holder_id, student_id,
      occurrence_id, series_id, scope, change_type, execution_mode, status,
      original_start, proposed_start, duration_minutes, timezone, snapshot_version,
      policy_summary, fee_cents, credit_effect, uncertainty, parent_note,
      outcome_summary
    ) VALUES (
      v_new_id, p_tenant, v_ref, v_client_request_id, v_account, v_holder, v_series.student_id,
      v_occ.id, v_series.id, v_scope, v_change_type, 'immediate', 'completed',
      v_occ.wall_start, v_proposed, v_occ.duration_minutes, v_series.timezone, v_version,
      v_policy_summary, 0, v_credit_effect, v_uncertainty, v_note,
      v_outcome
    );

    INSERT INTO public.parent_lesson_change_events(tenant_id, request_id, actor_id, actor_kind, event_type, detail)
    VALUES (
      p_tenant, v_new_id, v_holder, 'parent', 'completed',
      jsonb_build_object('referenceCode', v_ref, 'changeType', v_change_type, 'scope', v_scope, 'credit', coalesce(v_immediate_result->>'credit', 'false') = 'true')
    );

    RETURN jsonb_build_object(
      'duplicate', false,
      'request', public.serialize_parent_lesson_change_request(p_tenant, v_new_id)
    );
  END IF;

  -- Staff approval path: preserve original schedule completely and create pending request with reference
  v_outcome := 'Request submitted for academy review. Your original lesson remains scheduled until staff approve or decline.';
  INSERT INTO public.parent_lesson_change_requests(
    id, tenant_id, reference_code, client_request_id, account_id, holder_id, student_id,
    occurrence_id, series_id, scope, change_type, execution_mode, status,
    original_start, proposed_start, duration_minutes, timezone, snapshot_version,
    policy_summary, fee_cents, credit_effect, uncertainty, parent_note,
    outcome_summary
  ) VALUES (
    v_new_id, p_tenant, v_ref, v_client_request_id, v_account, v_holder, v_series.student_id,
    v_occ.id, v_series.id, v_scope, v_change_type, 'staff_approval', 'pending',
    v_occ.wall_start, v_proposed, v_occ.duration_minutes, v_series.timezone, v_version,
    v_policy_summary, 0, v_credit_effect, v_uncertainty, v_note,
    v_outcome
  );

  INSERT INTO public.parent_lesson_change_events(tenant_id, request_id, actor_id, actor_kind, event_type, detail)
  VALUES (
    p_tenant, v_new_id, v_holder, 'parent', 'submitted',
    jsonb_build_object('referenceCode', v_ref, 'changeType', v_change_type, 'scope', v_scope, 'note', v_note)
  );

  RETURN jsonb_build_object(
    'duplicate', false,
    'request', public.serialize_parent_lesson_change_request(p_tenant, v_new_id)
  );
EXCEPTION WHEN no_data_found THEN
  RAISE insufficient_privilege;
END;
$$;

REVOKE ALL ON FUNCTION public.parent_lesson_change_gateway(uuid, uuid, text, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.parent_lesson_change_gateway(uuid, uuid, text, jsonb) TO service_role;

-- ============================================================================
-- Staff gateway: list queue, approve (rechecks availability), decline (reason)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.staff_lesson_change_gateway(
  p_tenant uuid,
  p_actor uuid,
  p_auth_source text,
  p_action text,
  p_payload jsonb DEFAULT '{}'::jsonb
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_request_id uuid;
  v_req public.parent_lesson_change_requests;
  v_occ public.operational_calendar_occurrences;
  v_series public.operational_calendar_series;
  v_reason text;
  v_delta interval;
  v_outcome text;
  v_before jsonb;
  v_after jsonb;
  v_change_scope text;
  v_login uuid;
  v_review jsonb;
BEGIN
  IF p_action IS NULL OR p_action NOT IN ('list', 'approve', 'decline') THEN
    RAISE invalid_parameter_value;
  END IF;

  PERFORM public.operational_enrollment_member(p_tenant, p_actor, p_auth_source);

  IF p_action = 'list' THEN
    RETURN jsonb_build_object(
      'requests',
      coalesce((
        SELECT jsonb_agg(
          public.serialize_parent_lesson_change_request(p_tenant, r.id)
          ORDER BY CASE WHEN r.status = 'pending' THEN 0 ELSE 1 END, r.created_at DESC, r.id
        )
        FROM public.parent_lesson_change_requests r
        WHERE r.tenant_id = p_tenant
      ), '[]'::jsonb)
    );
  END IF;

  v_request_id := (p_payload->>'requestId')::uuid;
  IF v_request_id IS NULL THEN RAISE invalid_parameter_value; END IF;

  IF p_action = 'decline' THEN
    v_reason := left(trim(coalesce(p_payload->>'reason', '')), 500);
    IF v_reason = '' THEN
      RAISE EXCEPTION 'Include a short reason so the family knows why the original lesson remains.' USING ERRCODE = '22023';
    END IF;

    SELECT * INTO v_req
    FROM public.parent_lesson_change_requests
    WHERE tenant_id = p_tenant AND id = v_request_id
    FOR UPDATE;

    IF NOT FOUND THEN RAISE EXCEPTION 'Request not found.' USING ERRCODE = 'P0002'; END IF;
    IF v_req.status <> 'pending' THEN
      RAISE EXCEPTION 'This request has already been resolved.' USING ERRCODE = 'PT409';
    END IF;

    v_outcome := 'Request declined: ' || v_reason || ' Your original lesson remains scheduled.';
    UPDATE public.parent_lesson_change_requests
    SET status = 'declined',
        decision_by = p_actor,
        decision_at = clock_timestamp(),
        decision_reason = v_reason,
        outcome_summary = v_outcome,
        updated_at = clock_timestamp()
    WHERE tenant_id = p_tenant AND id = v_request_id;

    INSERT INTO public.parent_lesson_change_events(tenant_id, request_id, actor_id, actor_kind, event_type, detail)
    VALUES (p_tenant, v_request_id, p_actor, 'staff', 'declined', jsonb_build_object('reason', v_reason));

    RETURN jsonb_build_object('request', public.serialize_parent_lesson_change_request(p_tenant, v_request_id));
  END IF;

  -- Approve: lock request and calendar tables, recheck availability, apply cleanly or roll back
  LOCK TABLE public.operational_calendar_series, public.operational_calendar_segments,
    public.operational_calendar_occurrences, public.operational_calendar_changes IN SHARE ROW EXCLUSIVE MODE;

  SELECT * INTO v_req
  FROM public.parent_lesson_change_requests
  WHERE tenant_id = p_tenant AND id = v_request_id
  FOR UPDATE;

  IF NOT FOUND THEN RAISE EXCEPTION 'Request not found.' USING ERRCODE = 'P0002'; END IF;
  IF v_req.status <> 'pending' THEN
    RAISE EXCEPTION 'This request has already been resolved.' USING ERRCODE = 'PT409';
  END IF;

  SELECT * INTO v_occ
  FROM public.operational_calendar_occurrences
  WHERE tenant_id = p_tenant AND id = v_req.occurrence_id
  FOR UPDATE;

  IF NOT FOUND OR v_occ.status <> 'confirmed' OR v_occ.wall_start IS DISTINCT FROM v_req.original_start THEN
    RAISE EXCEPTION 'The original lesson has already changed. Ask the parent to submit a fresh request.' USING ERRCODE = 'PT409';
  END IF;

  SELECT * INTO STRICT v_series
  FROM public.operational_calendar_series
  WHERE tenant_id = p_tenant AND id = v_req.series_id
  FOR UPDATE;

  LOCK TABLE public.operational_calendar_series_students, public.academy_workspaces,
    public.operational_lesson_attendance, public.makeup_credits IN SHARE MODE;
  SELECT login_id INTO v_login FROM public.parent_portal_grants
    WHERE tenant_id=p_tenant AND account_id=v_req.account_id AND person_id=v_req.holder_id
      AND revoked_at IS NULL AND login_id IS NOT NULL FOR SHARE;
  IF v_login IS NULL OR v_req.change_type <> 'move' THEN
    RAISE EXCEPTION 'The family must review this change again.' USING ERRCODE='PT409';
  END IF;
  v_review:=public.parent_lesson_change_gateway(p_tenant,v_login,'preview',jsonb_build_object(
    'lesson',v_req.occurrence_id,'scope',v_req.scope,'changeType',v_req.change_type,
    'proposedStart',to_char(v_req.proposed_start,'YYYY-MM-DD"T"HH24:MI'),'note',v_req.parent_note));
  IF v_review->>'version' IS DISTINCT FROM v_req.snapshot_version THEN
    RAISE EXCEPTION 'Lesson or policy changed. Ask the family to review again.' USING ERRCODE='PT409';
  END IF;

  v_reason := left(trim(coalesce(p_payload->>'reason', '')), 500);
  v_before := jsonb_build_object('occurrence_id', v_occ.id, 'wall_start', v_occ.wall_start, 'status', v_occ.status);

  IF v_req.scope = 'one_time' THEN
    v_change_scope := 'occurrence';
    IF v_req.change_type = 'cancel' THEN
      UPDATE public.operational_calendar_occurrences
      SET status = 'cancelled', is_exception = true
      WHERE tenant_id = p_tenant AND id = v_occ.id;
      v_outcome := 'Approved by academy staff. This lesson has been cancelled.';
    ELSE
      UPDATE public.operational_calendar_occurrences
      SET wall_start = v_req.proposed_start, is_exception = true
      WHERE tenant_id = p_tenant AND id = v_occ.id;
      PERFORM public.validate_recurring_calendar_reservations(p_tenant, v_series.id);
      v_outcome := 'Approved by academy staff. Lesson moved to ' || to_char(v_req.proposed_start, 'Mon DD, YYYY HH12:MI AM') || '.';
    END IF;
    v_after := jsonb_build_object('occurrence_id', v_occ.id, 'wall_start', coalesce(v_req.proposed_start, v_occ.wall_start), 'status', CASE WHEN v_req.change_type = 'cancel' THEN 'cancelled' ELSE 'confirmed' END);
  ELSE
    v_change_scope := 'series_from_date';
    IF v_req.change_type = 'cancel' THEN
      UPDATE public.operational_calendar_occurrences
      SET status = 'cancelled', is_exception = true
      WHERE tenant_id = p_tenant AND series_id = v_series.id
        AND status = 'confirmed' AND original_date >= v_occ.original_date;
      v_outcome := 'Approved by academy staff. This and upcoming weekly lessons have been cancelled.';
    ELSE
      v_delta := v_req.proposed_start - v_req.original_start;
      UPDATE public.operational_calendar_occurrences
      SET wall_start = wall_start + v_delta
      WHERE tenant_id = p_tenant AND series_id = v_series.id
        AND status = 'confirmed' AND original_date >= v_occ.original_date AND NOT is_exception
        AND NOT coalesce(source_evidence ? 'makeup_credit',false);
      -- The recurrence generator reads segments, not the materialized rows.
      INSERT INTO public.operational_calendar_segments(series_id,effective_from,weekday,lesson_time,
        duration_minutes,teacher_person_id,location,room)
      VALUES (v_series.id,v_occ.original_date,extract(dow from v_req.proposed_start)::int,
        v_req.proposed_start::time,v_occ.duration_minutes,v_occ.teacher_person_id,v_occ.location,v_occ.room)
      ON CONFLICT (series_id,effective_from) DO UPDATE SET weekday=excluded.weekday,lesson_time=excluded.lesson_time;
      PERFORM public.validate_recurring_calendar_reservations(p_tenant, v_series.id);
      v_outcome := 'Approved by academy staff. Weekly lessons starting ' || to_char(v_req.proposed_start, 'Mon DD, YYYY HH12:MI AM') || ' have been updated.';
    END IF;
    v_after := jsonb_build_object('effective_from', v_occ.original_date, 'proposed_start', v_req.proposed_start, 'scope', 'recurring');
  END IF;

  UPDATE public.operational_calendar_series
  SET revision = revision + 1
  WHERE tenant_id = p_tenant AND id = v_series.id;

  INSERT INTO public.operational_calendar_changes(
    tenant_id, series_id, actor_membership_id, auth_source, changed_at, reason,
    scope, effective_from, occurrence_id, before_revision, after_revision, before_image, after_image
  ) VALUES (
    p_tenant, v_series.id, p_actor, CASE WHEN p_auth_source = 'legacy' THEN 'legacy' ELSE 'supabase' END,
    clock_timestamp(),
    coalesce(nullif(v_reason, ''), 'Approved parent lesson change ' || v_req.reference_code),
    v_change_scope,
    CASE WHEN v_change_scope = 'series_from_date' THEN v_occ.original_date ELSE NULL END,
    CASE WHEN v_change_scope = 'occurrence' THEN v_occ.id ELSE NULL END,
    v_series.revision,
    v_series.revision + 1,
    v_before,
    v_after
  );

  UPDATE public.parent_lesson_change_requests
  SET status = 'approved',
      decision_by = p_actor,
      decision_at = clock_timestamp(),
      decision_reason = nullif(v_reason, ''),
      outcome_summary = v_outcome,
      updated_at = clock_timestamp()
  WHERE tenant_id = p_tenant AND id = v_request_id;

  INSERT INTO public.parent_lesson_change_events(tenant_id, request_id, actor_id, actor_kind, event_type, detail)
  VALUES (
    p_tenant, v_request_id, p_actor, 'staff', 'approved',
    jsonb_build_object('note', nullif(v_reason, ''), 'scope', v_req.scope, 'changeType', v_req.change_type)
  );

  RETURN jsonb_build_object('request', public.serialize_parent_lesson_change_request(p_tenant, v_request_id));
END;
$$;

REVOKE ALL ON FUNCTION public.staff_lesson_change_gateway(uuid, uuid, text, text, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.staff_lesson_change_gateway(uuid, uuid, text, text, jsonb) TO service_role;

COMMIT;
