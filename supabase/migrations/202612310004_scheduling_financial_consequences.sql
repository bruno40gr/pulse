-- Scheduling › ODE-34. Headliner staff financial review.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- Only Headliner can fully waive an issued charge. All other schools and
-- unissued charges retain the existing strict credit limit.
ALTER TABLE public.contact_charges
  DROP CONSTRAINT contact_charges_check,
  ADD CONSTRAINT contact_charges_credit_range CHECK (
    credit >= 0 AND (credit < cents OR (
      tenant_id = '00000000-0000-0000-0000-000000000001'::uuid
      AND issued_at IS NOT NULL AND credit = cents
    ))
  );

CREATE TABLE IF NOT EXISTS public.scheduling_change_proposals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  request_id uuid,
  actor_membership_id uuid NOT NULL,
  auth_source text NOT NULL CHECK (auth_source IN ('supabase', 'legacy')),
  account_id uuid NOT NULL,
  student_id uuid,
  enrollment_id uuid,
  series_id uuid,
  occurrence_id uuid,
  booking_id text,
  change_kind text NOT NULL CHECK (change_kind IN (
    'reschedule_one_time', 'reschedule_recurring', 'cancel_lesson',
    'cancel_booking', 'missed_lesson', 'change_terms', 'reversal'
  )),
  initiator text NOT NULL CHECK (initiator IN ('family', 'teacher', 'school', 'staff')),
  scope text NOT NULL CHECK (scope IN ('occurrence', 'series_from_date', 'booking', 'reversal')),
  proposal_fingerprint text NOT NULL CHECK (proposal_fingerprint ~ '^[a-f0-9]{64}$'),
  input_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  proposed_consequences jsonb NOT NULL,
  chosen_action text NOT NULL DEFAULT 'pending' CHECK (chosen_action IN ('pending', 'confirmed', 'declined', 'reversed')),
  reason text NOT NULL DEFAULT '',
  calendar_change_id uuid,
  credit_id uuid,
  reverses_proposal_id uuid REFERENCES public.scheduling_change_proposals(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  decided_at timestamptz,
  reversed_at timestamptz
);

CREATE UNIQUE INDEX IF NOT EXISTS scheduling_change_proposals_request_unique
  ON public.scheduling_change_proposals (tenant_id, request_id)
  WHERE request_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS scheduling_change_proposals_reverse_unique
  ON public.scheduling_change_proposals (tenant_id, reverses_proposal_id)
  WHERE reverses_proposal_id IS NOT NULL AND chosen_action = 'confirmed';

CREATE INDEX IF NOT EXISTS scheduling_change_proposals_account_idx
  ON public.scheduling_change_proposals (tenant_id, account_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.scheduling_financial_adjustments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  proposal_id uuid NOT NULL REFERENCES public.scheduling_change_proposals(id) ON DELETE RESTRICT,
  account_id uuid NOT NULL,
  student_id uuid,
  invoice_id uuid,
  adjustment_kind text NOT NULL CHECK (adjustment_kind IN (
    'supplemental_charge', 'invoice_credit', 'invoice_waiver',
    'account_credit', 'refund_review', 'reversal'
  )),
  amount_cents integer NOT NULL CHECK (amount_cents <> 0),
  previous_balance_cents integer NOT NULL CHECK (previous_balance_cents >= 0),
  new_balance_cents integer NOT NULL CHECK (new_balance_cents >= 0),
  reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 1 AND 500),
  reverses_adjustment_id uuid REFERENCES public.scheduling_financial_adjustments(id) ON DELETE RESTRICT,
  actor_membership_id uuid NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE UNIQUE INDEX IF NOT EXISTS scheduling_financial_adjustments_proposal_kind_unique
  ON public.scheduling_financial_adjustments (tenant_id, proposal_id, adjustment_kind)
  WHERE reverses_adjustment_id IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS scheduling_financial_adjustments_reverse_unique
  ON public.scheduling_financial_adjustments (tenant_id, reverses_adjustment_id)
  WHERE reverses_adjustment_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS scheduling_financial_adjustments_account_idx
  ON public.scheduling_financial_adjustments (tenant_id, account_id, recorded_at DESC);

CREATE TABLE IF NOT EXISTS public.scheduling_account_credits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  account_id uuid NOT NULL,
  adjustment_id uuid NOT NULL UNIQUE REFERENCES public.scheduling_financial_adjustments(id) ON DELETE RESTRICT,
  cents integer NOT NULL CHECK (cents <> 0),
  reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 1 AND 500),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE INDEX IF NOT EXISTS scheduling_account_credits_account_idx
  ON public.scheduling_account_credits (tenant_id, account_id, recorded_at DESC);

ALTER TABLE public.scheduling_change_proposals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.scheduling_financial_adjustments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.scheduling_account_credits ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.scheduling_change_proposals,
  public.scheduling_financial_adjustments,
  public.scheduling_account_credits
  FROM PUBLIC, anon, authenticated, service_role;

-- Append-only immutability on financial adjustment & monetary credit ledgers.
CREATE OR REPLACE FUNCTION public.keep_scheduling_financial_ledger()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
BEGIN
  RAISE EXCEPTION 'Scheduling financial ledger is immutable' USING ERRCODE = 'PT409';
END;
$$;

REVOKE ALL ON FUNCTION public.keep_scheduling_financial_ledger()
  FROM PUBLIC, anon, authenticated, service_role;

DROP TRIGGER IF EXISTS keep_scheduling_financial_adjustments ON public.scheduling_financial_adjustments;
CREATE TRIGGER keep_scheduling_financial_adjustments
  BEFORE UPDATE OR DELETE ON public.scheduling_financial_adjustments
  FOR EACH ROW EXECUTE FUNCTION public.keep_scheduling_financial_ledger();

DROP TRIGGER IF EXISTS keep_scheduling_account_credits ON public.scheduling_account_credits;
CREATE TRIGGER keep_scheduling_account_credits
  BEFORE UPDATE OR DELETE ON public.scheduling_account_credits
  FOR EACH ROW EXECUTE FUNCTION public.keep_scheduling_financial_ledger();

-- Internal staff guard (owner or admin active membership).
CREATE OR REPLACE FUNCTION public.scheduling_financial_actor_check(
  p_tenant uuid,
  p_actor uuid,
  p_auth_source text
) RETURNS void
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
BEGIN
  -- Match the server's Headliner pilot even for service-role callers.
  IF p_tenant IS DISTINCT FROM '00000000-0000-0000-0000-000000000001'::uuid THEN
    RAISE insufficient_privilege;
  END IF;
  IF p_actor IS NULL OR p_auth_source IS NULL OR p_auth_source NOT IN ('supabase', 'legacy') THEN
    RAISE insufficient_privilege;
  END IF;
  PERFORM 1
  FROM public.tenant_memberships m
  JOIN public.roles r ON r.id = m.role_id AND r.tenant_id = m.tenant_id
  WHERE m.tenant_id = p_tenant
    AND m.id = p_actor
    AND r.key IN ('owner', 'admin')
    AND (
      (p_auth_source = 'supabase' AND m.status = 'active')
      OR (p_auth_source = 'legacy' AND m.legacy_access_enabled IS TRUE AND m.status IN ('active', 'invited', 'unclaimed'))
    );
  IF NOT FOUND THEN
    RAISE insufficient_privilege;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.scheduling_financial_actor_check(uuid, uuid, text)
  FROM PUBLIC, anon, authenticated, service_role;

-- Internal evaluator computing live consequences and deterministic SHA-256 fingerprint under active locks.
CREATE OR REPLACE FUNCTION public.compute_scheduling_financial_consequences(
  p_tenant uuid,
  p_proposal jsonb
) RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_kind text := coalesce(p_proposal->>'kind', '');
  v_initiator text := p_proposal->>'initiator';
  v_scope text := coalesce(p_proposal->>'scope', 'occurrence');
  v_account uuid := (p_proposal->>'accountId')::uuid;
  v_student uuid := nullif(p_proposal->>'studentId', '')::uuid;
  v_enrollment uuid := nullif(p_proposal->>'enrollmentId', '')::uuid;
  v_series_id uuid := nullif(p_proposal->>'seriesId', '')::uuid;
  v_occ_id uuid := nullif(p_proposal->>'occurrenceId', '')::uuid;
  v_booking_id text := nullif(p_proposal->>'bookingId', '');
  v_invoice_id uuid := nullif(p_proposal->>'invoiceId', '')::uuid;
  v_billing_basis text := coalesce(nullif(p_proposal->>'billingBasis', ''), 'Fixed amount');
  v_policy jsonb;
  v_workspace_state jsonb := '{}'::jsonb;
  v_workspace_rev bigint := 0;
  v_monetary_policy text := 'lesson_makeup_only';
  v_notice int := 24;
  v_timely_outcome text := 'issue a makeup';
  v_late_outcome text := 'no makeup';
  v_expiry_months int := 6;
  v_series_rev bigint := NULL;
  v_series_tz text := 'UTC';
  v_occ_start timestamp;
  v_occ_duration int := coalesce((p_proposal->>'currentDurationMinutes')::int, 30);
  v_occ_status text := 'confirmed';
  v_occ_is_makeup boolean := false;
  v_hours_ahead numeric := NULL;
  v_timely boolean := NULL;
  v_teacher_or_school boolean := v_initiator IN ('teacher', 'school');
  v_charge_cents int := 0;
  v_charge_credit int := 0;
  v_charge_paid int := 0;
  v_charge_draft boolean := false;
  v_unpaid_before int := 0;
  v_has_prior_returns boolean := false;
  v_avail_credits int := 0;
  v_booked_credits int := 0;
  v_existing_credit_id uuid := NULL;
  v_existing_credit_status text := NULL;
  v_existing_credit_expires timestamptz := NULL;
  v_makeup_action text := 'preserve';
  v_makeup_delta int := 0;
  v_makeup_summary text := 'Makeup credit balance is unchanged.';
  v_adj_kind text := 'none';
  v_balance_delta int := 0;
  v_add_charge int := 0;
  v_waive int := 0;
  v_acct_credit int := 0;
  v_refund_review int := 0;
  v_sub_migration boolean := false;
  v_fin_summary text := 'No invoice change.';
  v_can_confirm boolean := true;
  v_review_reasons jsonb := '[]'::jsonb;
  v_old_rate int := nullif(p_proposal->>'currentRateCents', '')::int;
  v_new_rate int := nullif(p_proposal->>'proposedRateCents', '')::int;
  v_per_lesson int := nullif(p_proposal->>'perLessonCents', '')::int;
  v_lesson_delta int := coalesce((p_proposal->>'billableLessonDelta')::int, 0);
  v_affected_lessons int := coalesce((p_proposal->>'affectedLessonsInPeriod')::int, 1);
  v_total_lessons int := nullif(p_proposal->>'totalLessonsInPeriod', '')::int;
  v_period_delta int := 0;
  v_overpaid int := 0;
  v_paid_action text := 'refund';
  v_booking_action text := 'review';
  v_booking_notice int := 24;
  v_booking_timely boolean := NULL;
  v_attendance text := coalesce(p_proposal->>'attendanceStatus', 'No-show');
  v_fp_payload jsonb;
  v_fingerprint text;
  v_lesson public.operational_calendar_occurrences;
  v_terms public.contact_billing_terms;
  v_segment public.operational_calendar_segments;
  v_service_id text;
  v_plan jsonb;
  v_service jsonb;
  v_source jsonb;
  v_price text;
  v_minutes int;
  v_shift int;
  v_target timestamp;
  v_targets jsonb;
  v_coverage jsonb;
  v_conflict boolean;
  v_recipient jsonb;
BEGIN
  IF v_account IS NULL THEN
    RAISE EXCEPTION 'Account is required' USING ERRCODE = '22023';
  END IF;

  SELECT coalesce(w.state, '{}'::jsonb), coalesce(w.revision, 0)
  INTO v_workspace_state, v_workspace_rev
  FROM public.academy_workspaces w
  WHERE w.tenant_id = p_tenant;

  v_policy := public.school_makeup_policy(p_tenant);
  v_notice := coalesce((v_policy->>'notice_hours')::int, 24);
  v_timely_outcome := coalesce(v_policy->>'timely', 'issue a makeup');
  v_late_outcome := coalesce(v_policy->>'late', 'no makeup');
  v_expiry_months := coalesce((v_policy->>'expiry_months')::int, 6);
  v_monetary_policy := coalesce(
    nullif(v_workspace_state#>>'{setup,policies,0,values,monetaryCreditPolicy}', ''),
    'lesson_makeup_only'
  );

  -- Resolve identity from the saved calendar. Never let supplied student or
  -- invoice identifiers substitute for the enrollment's actual household.
  IF v_kind IS NULL OR v_initiator IS NULL OR v_kind NOT IN ('reschedule_one_time','reschedule_recurring','cancel_lesson','cancel_booking','missed_lesson','change_terms')
    OR v_scope IS DISTINCT FROM (CASE v_kind WHEN 'cancel_booking' THEN 'booking'
      WHEN 'reschedule_recurring' THEN 'series_from_date' ELSE 'occurrence' END)
    OR v_initiator NOT IN ('teacher','school','family','staff')
    OR (v_kind IN ('cancel_booking','cancel_lesson') AND v_initiator='staff')
    OR p_proposal ?| ARRAY['hoursAhead','bookingNoticeHours','bookingPaidAction','bookingTimelyAction','bookingLateAction']
  THEN RAISE invalid_parameter_value; END IF;

  IF v_kind='cancel_booking' THEN
    IF v_series_id IS NOT NULL OR v_occ_id IS NOT NULL OR v_enrollment IS NOT NULL
       OR NOT EXISTS (SELECT FROM public.booking_invoices b WHERE b.tenant_id=p_tenant
         AND b.booking_id=v_booking_id AND b.account_id=v_account AND b.invoice_id=v_invoice_id)
    THEN RAISE EXCEPTION 'Review the booking and invoiced account' USING ERRCODE='PT409'; END IF;
    IF NOT v_teacher_or_school THEN
      v_can_confirm:=false;
      v_review_reasons:=jsonb_build_array('Verify the booking cancellation policy with staff.');
    END IF;
  ELSE
    SELECT o.* INTO v_lesson FROM public.operational_calendar_occurrences o
    JOIN public.operational_calendar_series s ON (s.tenant_id,s.id)=(o.tenant_id,o.series_id)
    JOIN public.students st ON (st.tenant_id,st.id,st.account_id)=(s.tenant_id,s.student_id,v_account)
    JOIN public.enrollments e ON (e.tenant_id,e.id,e.student_id)=(s.tenant_id,s.enrollment_id,st.id)
    WHERE o.tenant_id=p_tenant AND o.id=v_occ_id AND s.id=v_series_id AND o.status='confirmed'
      AND (NOT (p_proposal ? 'studentPersonId') OR st.person_id=(p_proposal->>'studentPersonId')::uuid)
      AND e.service_type='private' AND st.id=v_student AND e.id=v_enrollment
      AND NOT EXISTS (SELECT FROM public.operational_calendar_series_students m
        WHERE m.tenant_id=p_tenant AND m.series_id=s.id AND m.joined_on<=o.original_date
          AND (m.left_on IS NULL OR m.left_on>o.original_date)
          AND (m.student_id,m.enrollment_id) IS DISTINCT FROM (st.id,e.id));
    IF NOT FOUND OR v_booking_id IS NOT NULL THEN
      RAISE EXCEPTION 'Verify this private lesson, enrollment and billing account' USING ERRCODE='PT409';
    END IF;
    IF p_proposal ? 'originalWallStart' AND (p_proposal->>'originalWallStart')::timestamp IS DISTINCT FROM v_lesson.wall_start
       OR p_proposal ? 'currentDurationMinutes' AND (p_proposal->>'currentDurationMinutes')::int IS DISTINCT FROM v_lesson.duration_minutes
    THEN RAISE EXCEPTION 'Lesson details changed' USING ERRCODE='PT409'; END IF;
    SELECT * INTO v_terms FROM public.contact_billing_terms t
      WHERE (t.tenant_id,t.account_id,t.student_id,t.enrollment_id)=(p_tenant,v_account,v_student,v_enrollment)
        AND t.starts_on<=v_lesson.original_date AND (t.ends_before IS NULL OR t.ends_before>v_lesson.original_date);
    IF NOT FOUND OR v_terms.verified_at IS NULL OR v_terms.verified_at>now() THEN
      RAISE EXCEPTION 'Verify billing terms for this lesson' USING ERRCODE='PT409';
    END IF;
    v_billing_basis:=v_terms.basis;
    IF v_lesson_delta<>0 OR v_affected_lessons<>1 OR v_total_lessons IS NOT NULL
      OR (p_proposal ? 'billingBasis' AND p_proposal->>'billingBasis' IS DISTINCT FROM v_billing_basis)
      OR (v_per_lesson IS NOT NULL AND v_per_lesson IS DISTINCT FROM v_terms.rate_cents)
      OR (v_kind<>'change_terms' AND (v_old_rate IS NOT NULL OR v_new_rate IS NOT NULL OR p_proposal ? 'proposedDurationMinutes'))
      OR (v_kind<>'reschedule_recurring' AND p_proposal ?| ARRAY['effectiveFrom','proposedDeltaMinutes'])
    THEN RAISE EXCEPTION 'Verify lesson count, scope and price against saved terms' USING ERRCODE='PT409'; END IF;
    v_per_lesson:=CASE WHEN v_terms.basis='Per scheduled lesson' THEN v_terms.rate_cents END;
    IF v_kind='change_terms' THEN
      -- Only a single private duration change can use the current subscription.
      -- Plan, service and level migrations require a separately verified agreement.
      v_minutes:=(p_proposal->>'proposedDurationMinutes')::int;
      IF v_minutes IS NULL OR v_minutes NOT BETWEEN 5 AND 480 OR v_minutes=v_lesson.duration_minutes
        OR v_terms.basis IS DISTINCT FROM 'Per scheduled lesson' OR v_invoice_id IS NULL
        OR p_proposal ?| ARRAY['proposedService','proposedServiceId','proposedLevel','proposedLevelId','proposedPlanId']
      THEN RAISE EXCEPTION 'Verify the subscription and duration' USING ERRCODE='PT409'; END IF;
      SELECT item->>'service_id' INTO v_service_id
        FROM jsonb_array_elements((v_workspace_state#>>'{setup,calendarPolicy,0,values,policy}')::jsonb->'series') item
        WHERE item->>'series_id'=v_series_id::text;
      SELECT row->'values' INTO v_service FROM jsonb_array_elements(v_workspace_state#>'{setup,services}') row
        WHERE row->>'id'=v_service_id;
      SELECT row->'values' INTO v_plan FROM jsonb_array_elements(v_workspace_state#>'{setup,plans}') row
        WHERE row->>'id'=v_terms.plan_id;
      IF NOT coalesce(v_plan->>'basis'=v_terms.basis AND v_plan->>'kind'='Subscription'
        AND (v_service->>'formats')::jsonb ? 'private'
        AND (v_minutes::text=ANY(regexp_split_to_array(v_service->>'durations','\s*,\s*')))
        AND (NOT (v_service ? 'offeredPairs') OR (v_service->>'offeredPairs')::jsonb @>
          jsonb_build_array(jsonb_build_object('format','private','minutes',v_minutes)))
        AND ((v_service->>'planIds')::jsonb='[]'::jsonb OR (v_service->>'planIds')::jsonb ? v_terms.plan_id),false)
      THEN RAISE EXCEPTION 'Verify the offered service and plan' USING ERRCODE='PT409'; END IF;
      v_source:=CASE WHEN v_service->>'ownPrice'='Has its own price' THEN v_service ELSE v_plan END;
      SELECT CASE WHEN count(*)=1 THEN min(rate->>'price') END INTO v_price
        FROM jsonb_array_elements(coalesce((v_source->>'formatDurationPrices')::jsonb,(v_source->>'durationPrices')::jsonb)) rate
        WHERE (rate->>'minutes')::int=v_minutes AND coalesce(rate->>'format','private')='private';
      IF v_price IS NULL OR v_price !~ '^[0-9]{1,7}([.][0-9]{1,2})?$'
        OR (v_old_rate IS NOT NULL AND v_old_rate<>v_terms.rate_cents)
        OR (v_new_rate IS NOT NULL AND v_new_rate<>v_price::numeric*100)
      THEN RAISE EXCEPTION 'Review the verified price before confirming' USING ERRCODE='PT409'; END IF;
      v_old_rate:=v_terms.rate_cents;
      v_new_rate:=(v_price::numeric*100)::int;
    END IF;

    IF v_kind='reschedule_one_time' THEN
      v_target:=(p_proposal->>'proposedWallStart')::timestamp;
      IF v_target IS NULL OR NOT isfinite(v_target) OR v_target=v_lesson.wall_start
         OR date_trunc('minute',v_target)<>v_target THEN RAISE invalid_parameter_value; END IF;
    ELSIF v_kind='reschedule_recurring' THEN
      v_shift:=(p_proposal->>'proposedDeltaMinutes')::int;
      SELECT * INTO v_segment FROM public.operational_calendar_segments WHERE series_id=v_series_id
        AND effective_from<=v_lesson.original_date ORDER BY effective_from DESC LIMIT 1;
      IF v_shift IS NULL OR v_shift=0 OR v_shift NOT BETWEEN -1439 AND 1439
        OR (p_proposal->>'effectiveFrom')::date IS DISTINCT FROM v_lesson.original_date
        OR v_lesson.is_exception OR v_segment.series_id IS NULL
        OR v_segment.lesson_time IS DISTINCT FROM v_lesson.wall_start::time
        OR EXISTS(SELECT FROM public.operational_calendar_segments WHERE series_id=v_series_id
          AND effective_from>v_lesson.original_date)
        OR p_proposal ? 'proposedWallStart' THEN
        RAISE EXCEPTION 'Choose a valid weekly interval and first lesson' USING ERRCODE='PT409';
      END IF;
    END IF;
    -- One verified service period must cover the original, current and
    -- destination dates of each changed lesson. Never silently move a fee
    -- across periods, or skip a gap later in a weekly series.
    WITH affected AS (
      SELECT o.id,o.original_date,o.wall_start::date AS current_day,
        coalesce(v_target,o.wall_start+make_interval(mins=>v_shift),o.wall_start)::date AS new_day
      FROM public.operational_calendar_occurrences o
      WHERE o.tenant_id=p_tenant AND o.series_id=v_series_id AND o.status='confirmed'
        AND (o.id=v_occ_id OR (v_kind='reschedule_recurring' AND o.original_date>=v_lesson.original_date
          AND NOT o.is_exception AND NOT coalesce(o.source_evidence ? 'makeup_credit',false)))
    )
    SELECT jsonb_agg(jsonb_build_array(a.id,bp.id,bp.service_start,bp.service_end,bp.verified_at) ORDER BY a.id)
    INTO v_coverage FROM affected a
    LEFT JOIN public.contact_billing_periods bp ON bp.enrollment_id=v_terms.enrollment_id
      AND bp.verified_at<=now()
      AND bp.service_start>=v_terms.starts_on
      AND (v_terms.ends_before IS NULL OR bp.service_end<=v_terms.ends_before)
      AND bp.service_start<=least(a.original_date,a.current_day,a.new_day)
      AND bp.service_end>greatest(a.original_date,a.current_day,a.new_day)
    HAVING count(*)=count(bp.id) AND count(*)=count(DISTINCT a.id);
    IF v_coverage IS NULL THEN
      RAISE EXCEPTION 'Review billing coverage for all affected dates' USING ERRCODE='PT409';
    END IF;

    IF v_kind IN ('reschedule_recurring','reschedule_one_time','change_terms') THEN
      -- Compare all resulting intervals, including untouched exceptions and other series.
      WITH projected AS (
        SELECT o.*,s.student_id AS pupil, o.series_id=v_series_id AND
          (o.id=v_occ_id OR (v_kind='reschedule_recurring' AND o.original_date>=v_lesson.original_date
            AND NOT o.is_exception AND NOT coalesce(o.source_evidence ? 'makeup_credit',false))) AS affected
        FROM public.operational_calendar_occurrences o JOIN public.operational_calendar_series s
          ON (s.tenant_id,s.id)=(o.tenant_id,o.series_id)
        WHERE o.tenant_id=p_tenant AND o.status='confirmed'
      ), targets AS (
        SELECT p.*,CASE WHEN affected THEN coalesce(v_target,wall_start+make_interval(mins=>v_shift),wall_start)
          ELSE wall_start END AS proposed,CASE WHEN affected THEN coalesce(v_minutes,duration_minutes)
          ELSE duration_minutes END AS length_minutes FROM projected p
      )
      SELECT jsonb_agg(jsonb_build_array(a.id,a.wall_start,a.proposed,a.length_minutes,a.teacher_person_id,a.location,a.room) ORDER BY a.id),
        bool_or((v_kind='reschedule_recurring' AND a.proposed::date<>a.wall_start::date)
          OR EXISTS(SELECT FROM targets b WHERE b.id<>a.id AND
            (a.series_id=b.series_id OR a.pupil=b.pupil OR a.teacher_person_id=b.teacher_person_id
              OR (nullif(a.room,'')=b.room AND a.location=b.location))
            AND tsrange(a.proposed,a.proposed+make_interval(mins=>a.length_minutes)) &&
                tsrange(b.proposed,b.proposed+make_interval(mins=>b.length_minutes))))
      INTO v_targets,v_conflict FROM targets a WHERE a.affected;
      IF v_targets IS NULL OR v_conflict THEN RAISE EXCEPTION 'Review the proposed lesson times' USING ERRCODE='PT409'; END IF;
    END IF;
  END IF;

  IF v_series_id IS NOT NULL THEN
    SELECT s.revision, coalesce(s.timezone, 'UTC'), coalesce(v_student, s.student_id), coalesce(v_enrollment, s.enrollment_id)
    INTO v_series_rev, v_series_tz, v_student, v_enrollment
    FROM public.operational_calendar_series s
    WHERE s.tenant_id = p_tenant AND s.id = v_series_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Calendar series unavailable' USING ERRCODE = 'PT409';
    END IF;
  END IF;

  IF v_occ_id IS NOT NULL THEN
    SELECT o.wall_start, o.duration_minutes, o.status, coalesce(o.source_evidence ? 'makeup_credit', false)
    INTO v_occ_start, v_occ_duration, v_occ_status, v_occ_is_makeup
    FROM public.operational_calendar_occurrences o
    WHERE o.tenant_id = p_tenant AND o.id = v_occ_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Lesson occurrence unavailable' USING ERRCODE = 'PT409';
    END IF;
    v_hours_ahead := coalesce(
      nullif(p_proposal->>'hoursAhead', '')::numeric,
      extract(epoch FROM ((v_occ_start AT TIME ZONE v_series_tz) - clock_timestamp())) / 3600.0
    );
  ELSE
    v_hours_ahead := nullif(p_proposal->>'hoursAhead', '')::numeric;
  END IF;

  IF v_hours_ahead IS NOT NULL THEN
    v_timely := v_hours_ahead >= v_notice;
  END IF;

  IF v_student IS NOT NULL THEN
    SELECT
      count(*) FILTER (WHERE status = 'available' AND (expires_at IS NULL OR expires_at > clock_timestamp())),
      count(*) FILTER (WHERE status = 'booked')
    INTO v_avail_credits, v_booked_credits
    FROM public.makeup_credits
    WHERE tenant_id = p_tenant AND student_id = v_student;

    IF v_occ_id IS NOT NULL AND v_occ_is_makeup THEN
      SELECT id, status, expires_at
      INTO v_existing_credit_id, v_existing_credit_status, v_existing_credit_expires
      FROM public.makeup_credits
      WHERE tenant_id = p_tenant AND booked_occurrence_id = v_occ_id
      LIMIT 1;
    ELSIF v_occ_id IS NOT NULL THEN
      SELECT id, status, expires_at
      INTO v_existing_credit_id, v_existing_credit_status, v_existing_credit_expires
      FROM public.makeup_credits
      WHERE tenant_id = p_tenant AND source_occurrence_id = v_occ_id
      LIMIT 1;
    END IF;
  END IF;

  IF v_invoice_id IS NOT NULL THEN
    SELECT c.cents, c.credit, (c.issued_at IS NULL),
      coalesce((SELECT sum(a.cents) FROM public.contact_cash_allocations a
                WHERE (a.tenant_id, a.account_id, a.charge_id) = (c.tenant_id, c.account_id, c.id)), 0)
      , c.invoice_recipient
    INTO v_charge_cents, v_charge_credit, v_charge_draft, v_charge_paid, v_recipient
    FROM public.contact_charges c
    WHERE c.tenant_id = p_tenant AND c.account_id = v_account AND c.id = v_invoice_id
      AND c.student_id IS NOT DISTINCT FROM v_student
      AND (v_kind='cancel_booking' OR NOT EXISTS(SELECT FROM public.booking_invoices b
        WHERE (b.tenant_id,b.account_id,b.invoice_id)=(p_tenant,v_account,v_invoice_id)))
      AND (v_kind='cancel_booking' OR EXISTS(SELECT FROM public.contact_tuition_lines l
        JOIN public.contact_billing_periods bp ON bp.id=l.period_id
        WHERE (l.tenant_id,l.account_id,l.invoice_id)=(p_tenant,v_account,v_invoice_id)
          AND bp.enrollment_id=v_enrollment AND v_lesson.original_date>=bp.service_start
          AND v_lesson.original_date<bp.service_end));
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Invoice not found for account' USING ERRCODE = 'PT409';
    END IF;
    IF (p_proposal ? 'payerId' AND p_proposal->>'payerId' IS DISTINCT FROM v_recipient->>'id')
      OR (v_recipient IS NOT NULL AND NOT EXISTS(SELECT FROM public.service_invoice_payers sp
        WHERE sp.tenant_id=p_tenant AND sp.account_id=v_account AND sp.person_id::text=v_recipient->>'id'
          AND sp.verified_at<=now() AND sp.revoked_at IS NULL))
    THEN RAISE EXCEPTION 'Verify the invoice payer' USING ERRCODE='PT409'; END IF;
    v_unpaid_before := CASE WHEN v_charge_draft THEN 0 ELSE greatest(0, v_charge_cents - v_charge_credit - v_charge_paid) END;
    v_has_prior_returns := coalesce((p_proposal->>'hasPriorReturns')::boolean, false);
    IF NOT v_has_prior_returns AND to_regclass('public.contact_manual_returns') IS NOT NULL THEN
      EXECUTE 'SELECT EXISTS(SELECT 1 FROM public.contact_manual_returns WHERE tenant_id = $1 AND account_id = $2 AND charge_id = $3)'
        INTO v_has_prior_returns
        USING p_tenant, v_account, v_invoice_id;
    END IF;
  END IF;

  IF v_invoice_id IS NULL AND p_proposal ? 'payerId' THEN RAISE invalid_parameter_value; END IF;
  -- Evaluate each scheduling change kind
  IF v_kind IN ('reschedule_one_time', 'reschedule_recurring') THEN
    v_makeup_action := 'preserve';
    v_makeup_summary := CASE WHEN v_occ_is_makeup
      THEN 'Keeps the existing makeup credit reserved on the new time without minting a second credit.'
      ELSE 'Rescheduling preserves the lesson and leaves makeup credits unchanged.'
    END;
    IF v_billing_basis = 'Per scheduled lesson' AND v_lesson_delta <> 0 THEN
      IF v_per_lesson IS NULL OR v_per_lesson <= 0 THEN
        v_can_confirm := false;
        v_review_reasons := v_review_reasons || jsonb_build_array('Per-lesson rate is unavailable; verify pricing before shifting billable lesson count.');
      ELSE
        v_period_delta := v_lesson_delta * v_per_lesson;
        IF v_period_delta > 0 THEN
          v_adj_kind := 'supplemental_charge';
          v_add_charge := v_period_delta;
          v_balance_delta := v_period_delta;
          v_fin_summary := format('Adds %s billable lesson(s) in this cycle (+$%s).', v_lesson_delta, to_char(v_period_delta / 100.0, 'FM9999990.00'));
        ELSE
          v_waive := least(abs(v_period_delta), v_unpaid_before);
          v_overpaid := greatest(0, abs(v_period_delta) - v_waive);
          IF v_overpaid = 0 THEN
            v_adj_kind := CASE WHEN v_waive = v_unpaid_before AND v_unpaid_before > 0 THEN 'invoice_waiver' ELSE 'invoice_credit' END;
            v_balance_delta := -v_waive;
            v_fin_summary := format('Reduces unpaid invoice balance by $%s.', to_char(v_waive / 100.0, 'FM9999990.00'));
          ELSIF v_monetary_policy = 'allow_monetary_credit' THEN
            v_adj_kind := 'account_credit';
            v_acct_credit := v_overpaid;
            v_balance_delta := -v_waive;
            v_fin_summary := format('Waives $%s unpaid and posts $%s monetary account credit.', to_char(v_waive / 100.0, 'FM9999990.00'), to_char(v_overpaid / 100.0, 'FM9999990.00'));
          ELSE
            v_adj_kind := 'refund_review';
            v_refund_review := v_overpaid;
            v_balance_delta := -v_waive;
            v_review_reasons := v_review_reasons || jsonb_build_array('Paid portion requires external manual refund review.');
            v_fin_summary := format('Waives $%s unpaid and flags $%s already paid for manual refund review.', to_char(v_waive / 100.0, 'FM9999990.00'), to_char(v_overpaid / 100.0, 'FM9999990.00'));
          END IF;
        END IF;
      END IF;
    ELSE
      v_fin_summary := format('No invoice change. Outstanding balance remains $%s.', to_char(v_unpaid_before / 100.0, 'FM9999990.00'));
    END IF;

  ELSIF v_kind = 'cancel_lesson' THEN
    IF v_occ_status <> 'confirmed' THEN
      v_can_confirm := false;
      v_review_reasons := v_review_reasons || jsonb_build_array('Lesson is already cancelled.');
    END IF;
    IF v_occ_is_makeup THEN
      IF v_teacher_or_school THEN
        v_makeup_action := 'return_available';
        v_makeup_delta := 1;
        v_makeup_summary := 'Teacher/school cancellation returns the makeup credit to available regardless of notice.';
      ELSIF (CASE WHEN coalesce(v_timely, false) THEN v_timely_outcome ELSE v_late_outcome END) = 'issue a makeup' THEN
        IF v_existing_credit_expires IS NOT NULL AND v_existing_credit_expires <= clock_timestamp() THEN
          v_makeup_action := 'return_expired';
          v_makeup_delta := 0;
          v_makeup_summary := 'Cancelled in time, but the original makeup credit has already expired.';
        ELSE
          v_makeup_action := 'return_available';
          v_makeup_delta := 1;
          v_makeup_summary := format('Cancelled with at least %s hours notice: returns 1 makeup credit to available.', v_notice);
        END IF;
      ELSE
        v_makeup_action := 'forfeit';
        v_makeup_delta := 0;
        v_makeup_summary := format('Cancelled within %s hours notice: booked makeup credit is forfeited.', v_notice);
      END IF;
      v_fin_summary := format('Cancelling a booked makeup leaves tuition unchanged ($%s outstanding).', to_char(v_unpaid_before / 100.0, 'FM9999990.00'));
    ELSE
      IF v_existing_credit_id IS NOT NULL THEN
        v_can_confirm := false;
        v_review_reasons := v_review_reasons || jsonb_build_array('A makeup credit already exists for this lesson.');
      END IF;
      IF v_teacher_or_school AND v_billing_basis = 'Per scheduled lesson' AND v_monetary_policy = 'allow_monetary_credit' AND coalesce(v_per_lesson, v_old_rate, 0) > 0 THEN
        v_period_delta := -coalesce(v_per_lesson, v_old_rate);
        v_waive := least(abs(v_period_delta), v_unpaid_before);
        v_overpaid := greatest(0, abs(v_period_delta) - v_waive);
        v_makeup_action := 'none';
        v_makeup_summary := 'Monetary credit policy applied in place of a lesson makeup credit.';
        IF v_overpaid = 0 THEN
          v_adj_kind := CASE WHEN v_waive = v_unpaid_before AND v_unpaid_before > 0 THEN 'invoice_waiver' ELSE 'invoice_credit' END;
          v_balance_delta := -v_waive;
        ELSE
          v_adj_kind := 'account_credit';
          v_acct_credit := v_overpaid;
          v_balance_delta := -v_waive;
        END IF;
        v_fin_summary := format('Teacher/school cancellation adjusts per-lesson billing by -$%s.', to_char(abs(v_period_delta) / 100.0, 'FM9999990.00'));
      ELSIF v_teacher_or_school OR (CASE WHEN coalesce(v_timely, false) THEN v_timely_outcome ELSE v_late_outcome END) = 'issue a makeup' THEN
        v_makeup_action := 'issue';
        v_makeup_delta := 1;
        v_makeup_summary := CASE WHEN v_teacher_or_school
          THEN format('%s cancellation always protects the family: issues 1 makeup credit.', initcap(v_initiator))
          ELSE format('Cancelled with at least %s hours notice: issues 1 makeup credit.', v_notice)
        END;
        v_fin_summary := format('Tuition invoice is unchanged ($%s outstanding); lesson makeup credit covers the missed lesson.', to_char(v_unpaid_before / 100.0, 'FM9999990.00'));
      ELSE
        v_makeup_action := 'none';
        v_makeup_delta := 0;
        v_makeup_summary := format('Cancelled within %s hours notice: no makeup credit issued.', v_notice);
        v_fin_summary := format('Tuition invoice remains payable ($%s outstanding) under late cancellation policy.', to_char(v_unpaid_before / 100.0, 'FM9999990.00'));
      END IF;
    END IF;

  ELSIF v_kind = 'cancel_booking' THEN
    v_makeup_action := 'none';
    v_makeup_summary := 'One-off bookings do not issue lesson makeup credits.';
    IF v_invoice_id IS NULL THEN
      v_fin_summary := 'No invoice is linked to this booking.';
    ELSIF v_has_prior_returns THEN
      v_adj_kind := 'staff_review';
      v_review_reasons := v_review_reasons || jsonb_build_array('An earlier return exists on this booking invoice; owner review required.');
      v_fin_summary := 'Earlier return recorded on this booking invoice — owner review required.';
    ELSE
      v_booking_notice := coalesce((p_proposal->>'bookingNoticeHours')::int, v_notice);
      v_booking_timely := coalesce(v_hours_ahead >= v_booking_notice, false);
      v_paid_action := coalesce(nullif(p_proposal->>'bookingPaidAction', ''), 'refund');
      IF v_teacher_or_school THEN
        v_booking_action := 'waive';
      ELSE
        v_booking_action := coalesce(
          nullif(p_proposal->>(CASE WHEN v_booking_timely THEN 'bookingTimelyAction' ELSE 'bookingLateAction' END), ''),
          CASE WHEN v_booking_timely THEN 'waive' ELSE 'retain' END
        );
      END IF;

      IF v_booking_action = 'retain' THEN
        v_adj_kind := 'none';
        v_fin_summary := format('Retains booking charge under cancellation policy ($%s remains due).', to_char(v_unpaid_before / 100.0, 'FM9999990.00'));
      ELSIF v_booking_action = 'waive' THEN
        v_waive := v_unpaid_before;
        v_overpaid := v_charge_paid;
        IF v_overpaid = 0 THEN
          v_adj_kind := CASE WHEN v_waive > 0 THEN 'invoice_waiver' ELSE 'none' END;
          v_balance_delta := -v_waive;
          v_fin_summary := format('Waives $%s unpaid balance on this cancelled booking.', to_char(v_waive / 100.0, 'FM9999990.00'));
        ELSIF v_paid_action = 'credit' AND v_monetary_policy = 'allow_monetary_credit' THEN
          v_adj_kind := 'account_credit';
          v_acct_credit := v_overpaid;
          v_balance_delta := -v_waive;
          v_fin_summary := format('Waives $%s unpaid and posts $%s account credit for the paid portion.', to_char(v_waive / 100.0, 'FM9999990.00'), to_char(v_overpaid / 100.0, 'FM9999990.00'));
        ELSE
          v_adj_kind := 'refund_review';
          v_refund_review := v_overpaid;
          v_balance_delta := -v_waive;
          v_review_reasons := v_review_reasons || jsonb_build_array(format('$%s already paid requires manual external refund handling.', to_char(v_overpaid / 100.0, 'FM9999990.00')));
          v_fin_summary := format('Waives $%s unpaid and flags $%s already paid for manual refund review.', to_char(v_waive / 100.0, 'FM9999990.00'), to_char(v_overpaid / 100.0, 'FM9999990.00'));
        END IF;
      ELSE
        v_adj_kind := 'staff_review';
        v_review_reasons := v_review_reasons || jsonb_build_array('Booking cancellation outcome requires staff review.');
        v_fin_summary := 'Booking cancellation requires staff review.';
      END IF;
    END IF;

  ELSIF v_kind = 'missed_lesson' THEN
    IF v_occ_is_makeup THEN
      v_makeup_action := 'consume';
      v_makeup_delta := 0;
      v_makeup_summary := 'Missed booked makeup consumes the credit; a makeup never mints a second makeup.';
    ELSIF v_attendance = 'Excused absence' AND coalesce(v_timely, false) AND v_timely_outcome = 'issue a makeup' THEN
      v_makeup_action := 'issue';
      v_makeup_delta := 1;
      v_makeup_summary := format('Excused absence with at least %s hours notice: issues 1 makeup credit.', v_notice);
    ELSIF v_late_outcome = 'issue a makeup' THEN
      v_makeup_action := 'issue';
      v_makeup_delta := 1;
      v_makeup_summary := 'Academy policy issues 1 makeup credit for this missed lesson.';
    ELSE
      v_makeup_action := 'none';
      v_makeup_delta := 0;
      v_makeup_summary := CASE WHEN v_attendance = 'No-show'
        THEN 'No-show: no makeup credit issued.'
        ELSE format('Excused absence within %s hours notice: no makeup credit issued.', v_notice)
      END;
    END IF;
    v_fin_summary := format('Original lesson stays in tuition ($%s outstanding).', to_char(v_unpaid_before / 100.0, 'FM9999990.00'));

  ELSIF v_kind = 'change_terms' THEN
    v_sub_migration := (v_scope = 'series_from_date' AND v_billing_basis <> 'One-off booking');
    v_makeup_action := 'preserve';
    v_makeup_summary := CASE WHEN v_sub_migration
      THEN 'Subscription migration preserves existing makeup credits and does not count as a cancellation.'
      ELSE 'Existing makeup credits are unchanged.'
    END;
    IF v_old_rate IS NULL OR v_new_rate IS NULL THEN
      v_can_confirm := false;
      v_adj_kind := 'staff_review';
      v_review_reasons := v_review_reasons || jsonb_build_array('Updated lesson duration, service, or pricing requires a verified rate before confirming.');
      v_fin_summary := 'Verify the updated rate in school onboarding before confirming.';
    ELSE
      v_period_delta := v_new_rate - v_old_rate;
      IF v_billing_basis = 'Per scheduled lesson' THEN
        v_period_delta := (v_new_rate - v_old_rate) * v_affected_lessons;
      ELSIF v_billing_basis = 'Fixed amount' AND v_total_lessons IS NOT NULL AND v_total_lessons > 0 THEN
        v_period_delta := round(((v_new_rate - v_old_rate)::numeric * v_affected_lessons) / v_total_lessons)::int;
      END IF;

      IF v_period_delta > 0 THEN
        v_adj_kind := 'supplemental_charge';
        v_add_charge := v_period_delta;
        v_balance_delta := v_period_delta;
        v_fin_summary := format('Adds $%s invoice adjustment (new balance $%s).', to_char(v_period_delta / 100.0, 'FM9999990.00'), to_char((v_unpaid_before + v_period_delta) / 100.0, 'FM9999990.00'));
      ELSIF v_period_delta < 0 THEN
        v_waive := least(abs(v_period_delta), v_unpaid_before);
        v_overpaid := greatest(0, abs(v_period_delta) - v_waive);
        IF v_overpaid = 0 THEN
          v_adj_kind := CASE WHEN v_waive = v_unpaid_before AND v_unpaid_before > 0 THEN 'invoice_waiver' ELSE 'invoice_credit' END;
          v_balance_delta := -v_waive;
          v_fin_summary := format('Reduces unpaid invoice balance by $%s.', to_char(v_waive / 100.0, 'FM9999990.00'));
        ELSIF v_monetary_policy = 'allow_monetary_credit' THEN
          v_adj_kind := 'account_credit';
          v_acct_credit := v_overpaid;
          v_balance_delta := -v_waive;
          v_fin_summary := format('Waives $%s unpaid and posts $%s monetary account credit.', to_char(v_waive / 100.0, 'FM9999990.00'), to_char(v_overpaid / 100.0, 'FM9999990.00'));
        ELSE
          v_adj_kind := 'refund_review';
          v_refund_review := v_overpaid;
          v_balance_delta := -v_waive;
          v_review_reasons := v_review_reasons || jsonb_build_array(format('$%s already paid requires external manual refund review.', to_char(v_overpaid / 100.0, 'FM9999990.00')));
          v_fin_summary := format('Waives $%s unpaid and flags $%s already paid for manual refund review.', to_char(v_waive / 100.0, 'FM9999990.00'), to_char(v_overpaid / 100.0, 'FM9999990.00'));
        END IF;
      ELSE
        v_fin_summary := 'Same verified rate: no invoice adjustment needed.';
      END IF;
    END IF;
  ELSE
    RAISE EXCEPTION 'Unsupported scheduling change kind' USING ERRCODE = '22023';
  END IF;

  IF v_adj_kind='staff_review' THEN v_can_confirm:=false; END IF;
  v_fp_payload := jsonb_build_object(
    'version', 2, 'tenant',p_tenant,'proposal',p_proposal,'targets',v_targets,
    'coverage',v_coverage,'recipient',v_recipient,'terms',to_jsonb(v_terms),'segment',to_jsonb(v_segment),
    'timely',v_timely,'policy',v_policy,'verifiedPrice',v_price,'review',v_review_reasons,
    'kind', v_kind,
    'initiator', v_initiator,
    'scope', v_scope,
    'seriesRev', v_series_rev,
    'workspaceRev', v_workspace_rev,
    'occStatus', v_occ_status,
    'occStart', v_occ_start,
    'occDuration', v_occ_duration,
    'invoice', CASE WHEN v_invoice_id IS NULL THEN NULL ELSE jsonb_build_object('id', v_invoice_id, 'cents', v_charge_cents, 'credit', v_charge_credit, 'paid', v_charge_paid, 'draft', v_charge_draft) END,
    'credits', jsonb_build_object('avail', v_avail_credits, 'booked', v_booked_credits, 'existingId', v_existing_credit_id, 'existingStatus', v_existing_credit_status),
    'makeupAction', v_makeup_action,
    'makeupDelta', v_makeup_delta,
    'adjKind', v_adj_kind,
    'balanceDelta', v_balance_delta,
    'addCharge', v_add_charge,
    'waive', v_waive,
    'acctCredit', v_acct_credit,
    'refundReview', v_refund_review,
    'canConfirm', v_can_confirm
  );
  v_fingerprint := encode(pg_catalog.sha256(convert_to(v_fp_payload::text, 'UTF8')), 'hex');

  RETURN jsonb_build_object(
    'originalStart',v_occ_start,'originalDuration',v_occ_duration,'originalException',v_lesson.is_exception,
    'seriesRevision',v_series_rev,'priorSegment',to_jsonb(v_segment),
    'kind', v_kind,
    'initiator', v_initiator,
    'scope', v_scope,
    'canConfirm', v_can_confirm,
    'requiresReview', jsonb_array_length(v_review_reasons) > 0,
    'reviewReasons', v_review_reasons,
    'fingerprint', v_fingerprint,
    'makeup', jsonb_build_object(
      'action', v_makeup_action,
      'delta', v_makeup_delta,
      'availableBefore', v_avail_credits,
      'availableAfter', greatest(0, v_avail_credits + v_makeup_delta),
      'bookedBefore', v_booked_credits,
      'bookedAfter', CASE WHEN v_makeup_action IN ('return_available', 'return_expired', 'forfeit', 'consume') THEN greatest(0, v_booked_credits - 1) ELSE v_booked_credits END,
      'noticeHours', v_notice,
      'timely', v_timely,
      'expiryMonths', v_expiry_months,
      'policySource', coalesce(v_policy->>'source', 'default'),
      'summary', v_makeup_summary
    ),
    'financial', jsonb_build_object(
      'adjustmentKind', v_adj_kind,
      'balanceDeltaCents', v_balance_delta,
      'additionalChargeCents', v_add_charge,
      'waiveCents', v_waive,
      'accountCreditCents', v_acct_credit,
      'refundReviewCents', v_refund_review,
      'outstandingBeforeCents', v_unpaid_before,
      'outstandingAfterCents', greatest(0, v_unpaid_before + v_balance_delta),
      'subscriptionMigration', v_sub_migration,
      'summary', v_fin_summary
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.compute_scheduling_financial_consequences(uuid, jsonb)
  FROM PUBLIC, anon, authenticated, service_role;

-- 1. Preview & persist proposal record (zero calendar, billing, or credit mutations).
CREATE OR REPLACE FUNCTION public.preview_scheduling_financial_consequences(
  p_tenant uuid,
  p_actor uuid,
  p_auth_source text,
  p_proposal jsonb
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_eval jsonb;
  v_id uuid := gen_random_uuid();
  v_account uuid := (p_proposal->>'accountId')::uuid;
  v_student uuid;
BEGIN
  PERFORM public.scheduling_financial_actor_check(p_tenant, p_actor, p_auth_source);
  -- The calendar roster uses people, not billing student IDs. Resolve the
  -- exact enrollment and save both identities for the locked recheck.
  IF p_proposal ? 'studentPersonId' THEN
    IF p_proposal ?| ARRAY['studentId','accountId'] OR p_proposal->>'kind'='cancel_booking' THEN
      RAISE invalid_parameter_value;
    END IF;
    SELECT st.id,st.account_id INTO v_student,v_account
    FROM public.operational_calendar_occurrences o
    JOIN public.operational_calendar_series s ON (s.tenant_id,s.id)=(o.tenant_id,o.series_id)
    JOIN public.students st ON (st.tenant_id,st.id)=(s.tenant_id,s.student_id)
    WHERE o.tenant_id=p_tenant AND o.id=(p_proposal->>'occurrenceId')::uuid
      AND s.id=(p_proposal->>'seriesId')::uuid AND s.enrollment_id=(p_proposal->>'enrollmentId')::uuid
      AND st.person_id=(p_proposal->>'studentPersonId')::uuid;
    IF NOT FOUND OR v_account IS NULL THEN
      RAISE EXCEPTION 'Verify the student and account for this lesson' USING ERRCODE='PT409';
    END IF;
    p_proposal:=p_proposal||jsonb_build_object('studentId',v_student,'accountId',v_account);
  END IF;
  v_eval := public.compute_scheduling_financial_consequences(p_tenant, p_proposal);

  INSERT INTO public.scheduling_change_proposals(
    id, tenant_id, actor_membership_id, auth_source, account_id,
    student_id, enrollment_id, series_id, occurrence_id, booking_id,
    change_kind, initiator, scope, proposal_fingerprint, input_snapshot,
    proposed_consequences, chosen_action, reason
  ) VALUES (
    v_id, p_tenant, p_actor, p_auth_source, v_account,
    nullif(p_proposal->>'studentId', '')::uuid,
    nullif(p_proposal->>'enrollmentId', '')::uuid,
    nullif(p_proposal->>'seriesId', '')::uuid,
    nullif(p_proposal->>'occurrenceId', '')::uuid,
    nullif(p_proposal->>'bookingId', ''),
    v_eval->>'kind',
    v_eval->>'initiator',
    v_eval->>'scope',
    v_eval->>'fingerprint',
    p_proposal,
    v_eval,
    'pending',
    left(btrim(coalesce(p_proposal->>'reason', '')), 500)
  );

  RETURN v_eval || jsonb_build_object('proposalId', v_id);
END;
$$;

REVOKE ALL ON FUNCTION public.preview_scheduling_financial_consequences(uuid, uuid, text, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.preview_scheduling_financial_consequences(uuid, uuid, text, jsonb) TO service_role;

-- 2. Commit (or decline) a reviewed proposal atomically across calendar, makeup credits, and billing.
CREATE OR REPLACE FUNCTION public.commit_scheduling_financial_consequences(
  p_tenant uuid,
  p_actor uuid,
  p_auth_source text,
  p_request_id uuid,
  p_proposal_id uuid,
  p_fingerprint text,
  p_decision text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_existing public.scheduling_change_proposals;
  v_prop public.scheduling_change_proposals;
  v_live jsonb;
  v_input jsonb;
  v_credit_id uuid := NULL;
  v_adj_id uuid := NULL;
  v_new_charge_id uuid := NULL;
  v_invoice_id uuid := NULL;
  v_unpaid_before int;
  v_unpaid_after int;
  v_waive int;
  v_add_charge int;
  v_acct_credit int;
  v_refund_review int;
  v_makeup_action text;
  v_expiry_months int;
  v_series_tz text := 'UTC';
  v_expiry timestamptz;
  v_reason text;
  v_moment timestamptz := clock_timestamp();
BEGIN
  IF p_request_id IS NULL OR p_proposal_id IS NULL OR p_decision IS NULL OR p_decision NOT IN ('confirmed', 'declined') THEN
    RAISE invalid_parameter_value;
  END IF;

  PERFORM public.scheduling_financial_actor_check(p_tenant, p_actor, p_auth_source);

  -- Idempotency check BEFORE write locks
  SELECT * INTO v_existing
  FROM public.scheduling_change_proposals
  WHERE tenant_id = p_tenant AND request_id = p_request_id;
  IF FOUND THEN
    IF v_existing.id IS DISTINCT FROM p_proposal_id
      OR v_existing.proposal_fingerprint IS DISTINCT FROM p_fingerprint
      OR v_existing.chosen_action IS DISTINCT FROM p_decision THEN
      RAISE EXCEPTION 'Conflicting scheduling confirmation retry' USING ERRCODE = 'PT409';
    END IF;
    RETURN jsonb_build_object(
      'duplicate', true,
      'proposalId', v_existing.id,
      'chosenAction', v_existing.chosen_action,
      'creditId', v_existing.credit_id,
      'consequences', v_existing.proposed_consequences
    );
  END IF;

  -- Acquire locks in strict deterministic order: calendar -> account advisory lock
  LOCK TABLE public.operational_calendar_series, public.operational_calendar_segments,
    public.operational_calendar_occurrences, public.operational_calendar_changes IN SHARE ROW EXCLUSIVE MODE;

  SELECT * INTO v_prop
  FROM public.scheduling_change_proposals
  WHERE tenant_id = p_tenant AND id = p_proposal_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Proposal not found' USING ERRCODE = 'P0002';
  END IF;
  IF v_prop.actor_membership_id IS DISTINCT FROM p_actor OR v_prop.proposal_fingerprint IS DISTINCT FROM p_fingerprint THEN
    RAISE EXCEPTION 'Review this exact proposal first' USING ERRCODE='PT409';
  END IF;
  IF v_prop.chosen_action <> 'pending' THEN
    RAISE EXCEPTION 'Proposal has already been decided' USING ERRCODE = 'PT409';
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_tenant::text || v_prop.account_id::text, 0));

  IF p_decision = 'declined' THEN
    UPDATE public.scheduling_change_proposals
    SET chosen_action = 'declined',
        request_id = p_request_id,
        decided_at = v_moment
    WHERE tenant_id = p_tenant AND id = p_proposal_id;

    RETURN jsonb_build_object(
      'duplicate', false,
      'proposalId', p_proposal_id,
      'chosenAction', 'declined',
      'creditId', NULL,
      'consequences', v_prop.proposed_consequences
    );
  END IF;

  PERFORM public.operational_calendar_corrector(p_tenant,p_actor,p_auth_source);
  LOCK TABLE public.students, public.enrollments, public.academy_workspaces,
    public.operational_calendar_series_students,public.service_invoice_payers,
    public.contact_billing_terms,public.contact_billing_periods,public.contact_tuition_lines,
    public.booking_invoices,public.contact_manual_returns,public.contact_cash_allocations IN SHARE MODE;
  PERFORM 1 FROM public.contact_charges WHERE tenant_id=p_tenant AND account_id=v_prop.account_id
    AND id=(v_prop.input_snapshot->>'invoiceId')::uuid FOR UPDATE;
  -- Re-evaluate live state under lock and enforce exact fingerprint match
  v_input := v_prop.input_snapshot;
  v_live := public.compute_scheduling_financial_consequences(p_tenant, v_input);
  IF p_fingerprint IS DISTINCT FROM v_live->>'fingerprint' THEN
    RAISE EXCEPTION 'Consequence preview changed; review again' USING ERRCODE = 'PT409';
  END IF;
  IF coalesce(v_live->>'canConfirm', 'false') <> 'true' THEN
    RAISE EXCEPTION 'Proposal cannot be confirmed without resolving review items' USING ERRCODE = 'PT409';
  END IF;

  v_reason := coalesce(nullif(btrim(v_prop.reason), ''), 'Confirmed scheduling change ' || v_prop.change_kind);
  IF v_prop.series_id IS NOT NULL THEN
    SELECT coalesce(timezone, 'UTC') INTO v_series_tz
    FROM public.operational_calendar_series
    WHERE tenant_id = p_tenant AND id = v_prop.series_id;
  END IF;

  -- Step A: Apply calendar mutation atomically
  IF v_prop.change_kind = 'reschedule_recurring' AND v_prop.series_id IS NOT NULL AND nullif(v_input->>'proposedDeltaMinutes', '') IS NOT NULL THEN
    INSERT INTO public.operational_calendar_segments(series_id,effective_from,weekday,lesson_time,duration_minutes,teacher_person_id,location,room)
    SELECT series_id,(v_input->>'effectiveFrom')::date,weekday,lesson_time+make_interval(mins=>(v_input->>'proposedDeltaMinutes')::int),
      duration_minutes,teacher_person_id,location,room FROM public.operational_calendar_segments
      WHERE series_id=v_prop.series_id AND effective_from<=(v_input->>'effectiveFrom')::date
      ORDER BY effective_from DESC LIMIT 1
    ON CONFLICT (series_id,effective_from) DO UPDATE SET lesson_time=excluded.lesson_time;
    UPDATE public.operational_calendar_occurrences
    SET wall_start = wall_start + make_interval(mins => (v_input->>'proposedDeltaMinutes')::int)
    WHERE tenant_id = p_tenant AND series_id = v_prop.series_id
      AND status = 'confirmed' AND NOT is_exception AND NOT coalesce(source_evidence ? 'makeup_credit',false)
      AND original_date >= coalesce(
        nullif(v_input->>'effectiveFrom', '')::date,
        (SELECT original_date FROM public.operational_calendar_occurrences WHERE tenant_id = p_tenant AND id = v_prop.occurrence_id),
        (v_moment AT TIME ZONE v_series_tz)::date
      );
  ELSIF v_prop.occurrence_id IS NOT NULL THEN
    IF v_prop.change_kind = 'cancel_lesson' THEN
      UPDATE public.operational_calendar_occurrences
      SET status = 'cancelled', is_exception = true
      WHERE tenant_id = p_tenant AND id = v_prop.occurrence_id;
    ELSIF v_prop.change_kind = 'reschedule_one_time' AND nullif(v_input->>'proposedWallStart', '') IS NOT NULL THEN
      UPDATE public.operational_calendar_occurrences
      SET wall_start = (v_input->>'proposedWallStart')::timestamp, is_exception = true
      WHERE tenant_id = p_tenant AND id = v_prop.occurrence_id;
    ELSIF v_prop.change_kind = 'change_terms' AND nullif(v_input->>'proposedDurationMinutes', '') IS NOT NULL THEN
      IF v_prop.scope = 'occurrence' THEN
        UPDATE public.operational_calendar_occurrences
        SET duration_minutes = (v_input->>'proposedDurationMinutes')::int, is_exception = true
        WHERE tenant_id = p_tenant AND id = v_prop.occurrence_id;
      ELSIF v_prop.scope = 'series_from_date' AND v_prop.series_id IS NOT NULL THEN
        UPDATE public.operational_calendar_occurrences
        SET duration_minutes = (v_input->>'proposedDurationMinutes')::int
        WHERE tenant_id = p_tenant AND series_id = v_prop.series_id
          AND status = 'confirmed'
          AND original_date >= coalesce(nullif(v_input->>'effectiveFrom', '')::date, (SELECT original_date FROM public.operational_calendar_occurrences WHERE tenant_id = p_tenant AND id = v_prop.occurrence_id));
      END IF;
    END IF;
  END IF;

  IF v_prop.change_kind IN ('reschedule_one_time','reschedule_recurring','change_terms') THEN
    PERFORM public.validate_recurring_calendar_reservations(p_tenant,v_prop.series_id);
  END IF;
  IF v_prop.series_id IS NOT NULL AND v_prop.change_kind IN ('reschedule_one_time', 'reschedule_recurring', 'cancel_lesson', 'change_terms') THEN
    UPDATE public.operational_calendar_series
    SET revision = revision + 1
    WHERE tenant_id = p_tenant AND id = v_prop.series_id;
  END IF;

  -- Step B: Apply makeup credit consequence atomically
  v_makeup_action := v_live#>>'{makeup,action}';
  v_expiry_months := coalesce((v_live#>>'{makeup,expiryMonths}')::int, 6);
  IF v_makeup_action = 'issue' AND v_prop.student_id IS NOT NULL THEN
    v_expiry := CASE WHEN v_expiry_months > 0
      THEN ((v_moment AT TIME ZONE v_series_tz) + make_interval(months => v_expiry_months)) AT TIME ZONE v_series_tz
      ELSE NULL
    END;
    INSERT INTO public.makeup_credits(
      tenant_id, student_id, enrollment_id, source_occurrence_id, source_series_id,
      reason, policy_source, notice_hours, status, earned_at, expires_at
    ) VALUES (
      p_tenant, v_prop.student_id, v_prop.enrollment_id, v_prop.occurrence_id, v_prop.series_id,
      v_reason, coalesce(v_live#>>'{makeup,policySource}', 'default'),
      coalesce((v_live#>>'{makeup,noticeHours}')::int, 24),
      'available', v_moment, v_expiry
    )
    RETURNING id INTO v_credit_id;
  ELSIF v_makeup_action IN ('return_available', 'return_expired', 'forfeit', 'consume') AND v_prop.occurrence_id IS NOT NULL THEN
    UPDATE public.makeup_credits
    SET status = CASE v_makeup_action
          WHEN 'return_available' THEN 'available'
          WHEN 'return_expired' THEN 'expired'
          WHEN 'forfeit' THEN 'forfeited'
          WHEN 'consume' THEN 'used'
        END,
        booked_occurrence_id = CASE WHEN v_makeup_action = 'consume' THEN booked_occurrence_id ELSE NULL END
    WHERE tenant_id = p_tenant AND booked_occurrence_id = v_prop.occurrence_id
    RETURNING id INTO v_credit_id;
  END IF;

  -- Step C: Apply financial adjustment atomically to contact_charges + immutable ledger
  v_invoice_id := nullif(v_input->>'invoiceId', '')::uuid;
  v_unpaid_before := coalesce((v_live#>>'{financial,outstandingBeforeCents}')::int, 0);
  v_unpaid_after := coalesce((v_live#>>'{financial,outstandingAfterCents}')::int, 0);
  v_waive := coalesce((v_live#>>'{financial,waiveCents}')::int, 0);
  v_add_charge := coalesce((v_live#>>'{financial,additionalChargeCents}')::int, 0);
  v_acct_credit := coalesce((v_live#>>'{financial,accountCreditCents}')::int, 0);
  v_refund_review := coalesce((v_live#>>'{financial,refundReviewCents}')::int, 0);

  IF v_add_charge > 0 THEN
    v_new_charge_id := gen_random_uuid();
    INSERT INTO public.contact_charges(
      tenant_id, account_id, id, student_id, description, cents, credit, due, created_by, issued_at, issued_by
    ) VALUES (
      p_tenant, v_prop.account_id, v_new_charge_id, v_prop.student_id,
      left('Schedule adjustment · ' || v_reason, 120),
      v_add_charge, 0,
      coalesce(nullif(v_input->>'adjustmentDueDate', '')::date, (v_moment AT TIME ZONE v_series_tz)::date),
      p_actor, v_moment, p_actor
    );
    INSERT INTO public.scheduling_financial_adjustments(
      tenant_id, proposal_id, account_id, student_id, invoice_id, adjustment_kind,
      amount_cents, previous_balance_cents, new_balance_cents, reason, actor_membership_id
    ) VALUES (
      p_tenant, p_proposal_id, v_prop.account_id, v_prop.student_id, v_new_charge_id, 'supplemental_charge',
      v_add_charge, v_unpaid_before, v_unpaid_after, v_reason, p_actor
    )
    RETURNING id INTO v_adj_id;
  END IF;

  IF v_waive > 0 AND v_invoice_id IS NOT NULL THEN
    UPDATE public.contact_charges
    SET credit = least(cents, credit + v_waive)
    WHERE tenant_id = p_tenant AND account_id = v_prop.account_id AND id = v_invoice_id;

    INSERT INTO public.scheduling_financial_adjustments(
      tenant_id, proposal_id, account_id, student_id, invoice_id, adjustment_kind,
      amount_cents, previous_balance_cents, new_balance_cents, reason, actor_membership_id
    ) VALUES (
      p_tenant, p_proposal_id, v_prop.account_id, v_prop.student_id, v_invoice_id,
      CASE WHEN v_waive = v_unpaid_before THEN 'invoice_waiver' ELSE 'invoice_credit' END,
      -v_waive, v_unpaid_before, v_unpaid_after, v_reason, p_actor
    )
    RETURNING id INTO v_adj_id;
  END IF;

  IF v_acct_credit > 0 THEN
    INSERT INTO public.scheduling_financial_adjustments(
      tenant_id, proposal_id, account_id, student_id, invoice_id, adjustment_kind,
      amount_cents, previous_balance_cents, new_balance_cents, reason, actor_membership_id
    ) VALUES (
      p_tenant, p_proposal_id, v_prop.account_id, v_prop.student_id, v_invoice_id, 'account_credit',
      -v_acct_credit, v_unpaid_before, v_unpaid_after, v_reason, p_actor
    )
    RETURNING id INTO v_adj_id;

    INSERT INTO public.scheduling_account_credits(tenant_id, account_id, adjustment_id, cents, reason)
    VALUES (p_tenant, v_prop.account_id, v_adj_id, v_acct_credit, v_reason);
  END IF;

  IF v_refund_review > 0 THEN
    INSERT INTO public.scheduling_financial_adjustments(
      tenant_id, proposal_id, account_id, student_id, invoice_id, adjustment_kind,
      amount_cents, previous_balance_cents, new_balance_cents, reason, actor_membership_id
    ) VALUES (
      p_tenant, p_proposal_id, v_prop.account_id, v_prop.student_id, v_invoice_id, 'refund_review',
      -v_refund_review, v_unpaid_before, v_unpaid_after,
      left('External refund review required: ' || v_reason, 500), p_actor
    )
    RETURNING id INTO v_adj_id;
  END IF;

  UPDATE public.scheduling_change_proposals
  SET chosen_action = 'confirmed',
      request_id = p_request_id,
      credit_id = v_credit_id,
      decided_at = v_moment
  WHERE tenant_id = p_tenant AND id = p_proposal_id;

  RETURN jsonb_build_object(
    'duplicate', false,
    'proposalId', p_proposal_id,
    'chosenAction', 'confirmed',
    'creditId', v_credit_id,
    'adjustmentId', v_adj_id,
    'supplementalInvoiceId', v_new_charge_id,
    'consequences', v_live
  );
END;
$$;

REVOKE ALL ON FUNCTION public.commit_scheduling_financial_consequences(uuid, uuid, text, uuid, uuid, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.commit_scheduling_financial_consequences(uuid, uuid, text, uuid, uuid, text, text) TO service_role;

-- 3. Coordinated atomic reversal of calendar, unbooked makeup credit, and financial adjustments.
CREATE OR REPLACE FUNCTION public.reverse_scheduling_financial_consequences(
  p_tenant uuid,
  p_actor uuid,
  p_auth_source text,
  p_request_id uuid,
  p_proposal_id uuid,
  p_reason text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_existing public.scheduling_change_proposals;
  v_prop public.scheduling_change_proposals;
  v_rev_id uuid := gen_random_uuid();
  v_credit public.makeup_credits;
  v_adj public.scheduling_financial_adjustments;
  v_new_rev_adj uuid;
  v_moment timestamptz := clock_timestamp();
  v_clean_reason text := left(btrim(coalesce(p_reason, '')), 500);
BEGIN
  IF p_request_id IS NULL OR p_proposal_id IS NULL OR v_clean_reason = '' THEN
    RAISE invalid_parameter_value;
  END IF;

  PERFORM public.scheduling_financial_actor_check(p_tenant, p_actor, p_auth_source);

  SELECT * INTO v_existing
  FROM public.scheduling_change_proposals
  WHERE tenant_id = p_tenant AND request_id = p_request_id;
  IF FOUND THEN
    IF v_existing.reverses_proposal_id IS DISTINCT FROM p_proposal_id THEN
      RAISE EXCEPTION 'Conflicting reversal retry' USING ERRCODE = 'PT409';
    END IF;
    RETURN jsonb_build_object('duplicate', true, 'reversalProposalId', v_existing.id, 'reversedProposalId', p_proposal_id);
  END IF;

  LOCK TABLE public.operational_calendar_series, public.operational_calendar_segments,
    public.operational_calendar_occurrences, public.operational_calendar_changes IN SHARE ROW EXCLUSIVE MODE;

  SELECT * INTO v_prop
  FROM public.scheduling_change_proposals
  WHERE tenant_id = p_tenant AND id = p_proposal_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Proposal not found' USING ERRCODE = 'P0002'; END IF;
  PERFORM public.operational_calendar_corrector(p_tenant,p_actor,p_auth_source);
  IF v_prop.series_id IS NOT NULL AND NOT EXISTS(SELECT FROM public.operational_calendar_series
      WHERE tenant_id=p_tenant AND id=v_prop.series_id AND revision=(v_prop.proposed_consequences->>'seriesRevision')::bigint
        + CASE WHEN v_prop.change_kind='missed_lesson' THEN 0 ELSE 1 END)
  THEN RAISE EXCEPTION 'Review intervening changes before reversal' USING ERRCODE='PT409'; END IF;
  IF v_prop.chosen_action <> 'confirmed' THEN
    RAISE EXCEPTION 'Only a confirmed scheduling change can be reversed' USING ERRCODE = 'PT409';
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_tenant::text || v_prop.account_id::text, 0));

  -- Guard: cannot reverse if an issued makeup credit has already been booked or used
  IF v_prop.credit_id IS NOT NULL AND v_prop.proposed_consequences#>>'{makeup,action}' = 'issue' THEN
    SELECT * INTO v_credit
    FROM public.makeup_credits
    WHERE tenant_id = p_tenant AND id = v_prop.credit_id
    FOR UPDATE;
    IF FOUND AND (v_credit.status <> 'available' OR v_credit.booked_occurrence_id IS NOT NULL) THEN
      RAISE EXCEPTION 'Cannot reverse because the issued makeup credit is already booked or used' USING ERRCODE = 'PT409';
    END IF;
    -- Clear source_occurrence_id when forfeiting on reversal so guard_credited_lesson allows
    -- restoring the lesson and a future cancellation can legitimately earn a credit.
    UPDATE public.makeup_credits
    SET status = 'forfeited',
        source_occurrence_id = NULL,
        reason = left(reason || ' [Reversed: ' || v_clean_reason || ']', 2000)
    WHERE tenant_id = p_tenant AND id = v_prop.credit_id;
  END IF;

  -- Guard: cannot reverse if a supplemental charge already has payments or a linked invoice has manual returns
  FOR v_adj IN
    SELECT * FROM public.scheduling_financial_adjustments
    WHERE tenant_id = p_tenant AND proposal_id = p_proposal_id AND reverses_adjustment_id IS NULL
  LOOP
    IF v_adj.adjustment_kind = 'supplemental_charge' AND v_adj.invoice_id IS NOT NULL THEN
      IF EXISTS (
        SELECT 1 FROM public.contact_cash_allocations a
        WHERE (a.tenant_id, a.account_id, a.charge_id) = (p_tenant, v_adj.account_id, v_adj.invoice_id)
      ) THEN
        RAISE EXCEPTION 'Cannot reverse a supplemental charge that already has payments applied' USING ERRCODE = 'PT409';
      END IF;
    END IF;
    IF v_adj.invoice_id IS NOT NULL AND to_regclass('public.contact_manual_returns') IS NOT NULL THEN
      DECLARE v_has_ret boolean := false;
      BEGIN
        EXECUTE 'SELECT EXISTS(SELECT 1 FROM public.contact_manual_returns WHERE tenant_id = $1 AND account_id = $2 AND charge_id = $3)'
          INTO v_has_ret
          USING p_tenant, v_adj.account_id, v_adj.invoice_id;
        IF v_has_ret THEN
          RAISE EXCEPTION 'Cannot reverse because a manual payment return was recorded on this invoice' USING ERRCODE = 'PT409';
        END IF;
      END;
    END IF;
  END LOOP;

  -- Restore calendar occurrence state
  IF v_prop.change_kind = 'reschedule_recurring' AND v_prop.series_id IS NOT NULL AND nullif(v_prop.input_snapshot->>'proposedDeltaMinutes', '') IS NOT NULL THEN
    IF (v_prop.proposed_consequences#>>'{priorSegment,effective_from}')::date=(v_prop.input_snapshot->>'effectiveFrom')::date THEN
      UPDATE public.operational_calendar_segments SET lesson_time=(v_prop.proposed_consequences#>>'{priorSegment,lesson_time}')::time
      WHERE series_id=v_prop.series_id AND effective_from=(v_prop.input_snapshot->>'effectiveFrom')::date;
    ELSE
      DELETE FROM public.operational_calendar_segments WHERE series_id=v_prop.series_id AND effective_from=(v_prop.input_snapshot->>'effectiveFrom')::date;
    END IF;
    UPDATE public.operational_calendar_occurrences
    SET wall_start = wall_start - make_interval(mins => (v_prop.input_snapshot->>'proposedDeltaMinutes')::int)
    WHERE tenant_id = p_tenant AND series_id = v_prop.series_id
      AND status = 'confirmed' AND NOT is_exception AND NOT coalesce(source_evidence ? 'makeup_credit',false)
      AND original_date >= coalesce(
        nullif(v_prop.input_snapshot->>'effectiveFrom', '')::date,
        (SELECT original_date FROM public.operational_calendar_occurrences WHERE tenant_id = p_tenant AND id = v_prop.occurrence_id),
        '1900-01-01'::date
      );
  ELSIF v_prop.occurrence_id IS NOT NULL THEN
    IF v_prop.change_kind = 'cancel_lesson' THEN
      UPDATE public.operational_calendar_occurrences
      SET status = 'confirmed'
      WHERE tenant_id = p_tenant AND id = v_prop.occurrence_id;
    ELSIF v_prop.change_kind = 'reschedule_one_time' AND v_prop.proposed_consequences->>'originalStart' IS NOT NULL THEN
      UPDATE public.operational_calendar_occurrences
      SET wall_start = (v_prop.proposed_consequences->>'originalStart')::timestamp
      WHERE tenant_id = p_tenant AND id = v_prop.occurrence_id;
    ELSIF v_prop.change_kind = 'change_terms' AND v_prop.proposed_consequences->>'originalDuration' IS NOT NULL THEN
      IF v_prop.scope = 'series_from_date' AND v_prop.series_id IS NOT NULL THEN
        UPDATE public.operational_calendar_occurrences
        SET duration_minutes = (v_prop.proposed_consequences->>'originalDuration')::int
        WHERE tenant_id = p_tenant AND series_id = v_prop.series_id
          AND status = 'confirmed'
          AND original_date >= coalesce(
            nullif(v_prop.input_snapshot->>'effectiveFrom', '')::date,
            (SELECT original_date FROM public.operational_calendar_occurrences WHERE tenant_id = p_tenant AND id = v_prop.occurrence_id)
          );
      ELSE
        UPDATE public.operational_calendar_occurrences
        SET duration_minutes = (v_prop.proposed_consequences->>'originalDuration')::int
        WHERE tenant_id = p_tenant AND id = v_prop.occurrence_id;
      END IF;
    END IF;
  END IF;

  IF v_prop.series_id IS NOT NULL THEN
    IF v_prop.scope='occurrence' THEN
      UPDATE public.operational_calendar_occurrences SET is_exception=(v_prop.proposed_consequences->>'originalException')::boolean
        WHERE tenant_id=p_tenant AND id=v_prop.occurrence_id;
    END IF;
    PERFORM public.validate_recurring_calendar_reservations(p_tenant,v_prop.series_id);
  END IF;
  IF v_prop.series_id IS NOT NULL THEN
    UPDATE public.operational_calendar_series
    SET revision = revision + 1
    WHERE tenant_id = p_tenant AND id = v_prop.series_id;
  END IF;

  -- Record reversal proposal row
  INSERT INTO public.scheduling_change_proposals(
    id, tenant_id, request_id, actor_membership_id, auth_source, account_id,
    student_id, enrollment_id, series_id, occurrence_id, booking_id,
    change_kind, initiator, scope, proposal_fingerprint, input_snapshot,
    proposed_consequences, chosen_action, reason, reverses_proposal_id, decided_at
  ) VALUES (
    v_rev_id, p_tenant, p_request_id, p_actor, p_auth_source, v_prop.account_id,
    v_prop.student_id, v_prop.enrollment_id, v_prop.series_id, v_prop.occurrence_id, v_prop.booking_id,
    'reversal', 'staff', 'reversal', v_prop.proposal_fingerprint,
    jsonb_build_object('reversesProposalId', p_proposal_id, 'reason', v_clean_reason),
    jsonb_build_object('reversedProposalId', p_proposal_id),
    'confirmed', v_clean_reason, p_proposal_id, v_moment
  );

  -- Post offsetting immutable ledger entries for every prior financial adjustment
  FOR v_adj IN
    SELECT * FROM public.scheduling_financial_adjustments
    WHERE tenant_id = p_tenant AND proposal_id = p_proposal_id AND reverses_adjustment_id IS NULL
    ORDER BY recorded_at, id
  LOOP
    INSERT INTO public.scheduling_financial_adjustments(
      tenant_id, proposal_id, account_id, student_id, invoice_id, adjustment_kind,
      amount_cents, previous_balance_cents, new_balance_cents, reason, reverses_adjustment_id, actor_membership_id
    ) VALUES (
      p_tenant, v_rev_id, v_adj.account_id, v_adj.student_id, v_adj.invoice_id, 'reversal',
      -v_adj.amount_cents, v_adj.new_balance_cents, v_adj.previous_balance_cents,
      'Reversal: ' || v_clean_reason, v_adj.id, p_actor
    )
    RETURNING id INTO v_new_rev_adj;

    IF v_adj.adjustment_kind = 'account_credit' THEN
      INSERT INTO public.scheduling_account_credits(tenant_id, account_id, adjustment_id, cents, reason)
      VALUES (p_tenant, v_adj.account_id, v_new_rev_adj, v_adj.amount_cents, 'Reversal: ' || v_clean_reason);
    ELSIF v_adj.adjustment_kind IN ('invoice_credit', 'invoice_waiver') AND v_adj.invoice_id IS NOT NULL THEN
      UPDATE public.contact_charges
      SET credit = greatest(0, credit - abs(v_adj.amount_cents))
      WHERE tenant_id = p_tenant AND account_id = v_adj.account_id AND id = v_adj.invoice_id;
    ELSIF v_adj.adjustment_kind = 'supplemental_charge' AND v_adj.invoice_id IS NOT NULL THEN
      UPDATE public.contact_charges
      SET issued_at = NULL, issued_by = NULL
      WHERE tenant_id = p_tenant AND account_id = v_adj.account_id AND id = v_adj.invoice_id;
    END IF;
  END LOOP;

  UPDATE public.scheduling_change_proposals
  SET chosen_action = 'reversed', reversed_at = v_moment
  WHERE tenant_id = p_tenant AND id = p_proposal_id;

  RETURN jsonb_build_object(
    'duplicate', false,
    'reversalProposalId', v_rev_id,
    'reversedProposalId', p_proposal_id
  );
END;
$$;

REVOKE ALL ON FUNCTION public.reverse_scheduling_financial_consequences(uuid, uuid, text, uuid, uuid, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reverse_scheduling_financial_consequences(uuid, uuid, text, uuid, uuid, text) TO service_role;

-- 4. Read-only reconciliation proving calendar, billing records, and credit balances agree.
CREATE OR REPLACE FUNCTION public.reconcile_scheduling_financial_state(
  p_tenant uuid,
  p_actor uuid,
  p_auth_source text,
  p_account uuid
) RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_outstanding int := 0;
  v_account_credit int := 0;
  v_pending_refund_review int := 0;
  v_avail_makeups int := 0;
  v_booked_makeups int := 0;
  v_discrepancies jsonb := '[]'::jsonb;
  v_bad_count int := 0;
BEGIN
  PERFORM public.scheduling_financial_actor_check(p_tenant, p_actor, p_auth_source);

  -- Compute exact outstanding balance across issued invoices net of credits and cash allocations
  SELECT coalesce(sum(greatest(0,
    c.cents
    - c.credit
    - coalesce((SELECT sum(a.cents) FROM public.contact_cash_allocations a
                WHERE (a.tenant_id, a.account_id, a.charge_id) = (c.tenant_id, c.account_id, c.id)), 0)
  )), 0)
  INTO v_outstanding
  FROM public.contact_charges c
  WHERE c.tenant_id = p_tenant AND c.account_id = p_account AND c.issued_at IS NOT NULL;

  SELECT coalesce(sum(cents), 0)
  INTO v_account_credit
  FROM public.scheduling_account_credits
  WHERE tenant_id = p_tenant AND account_id = p_account;

  SELECT coalesce(sum(
    CASE WHEN adj.adjustment_kind = 'refund_review' THEN abs(adj.amount_cents)
         WHEN adj.adjustment_kind = 'reversal' AND orig.adjustment_kind = 'refund_review' THEN -abs(adj.amount_cents)
         ELSE 0 END
  ), 0)
  INTO v_pending_refund_review
  FROM public.scheduling_financial_adjustments adj
  LEFT JOIN public.scheduling_financial_adjustments orig ON orig.id = adj.reverses_adjustment_id
  WHERE adj.tenant_id = p_tenant AND adj.account_id = p_account;

  SELECT
    count(*) FILTER (WHERE mc.status = 'available' AND (mc.expires_at IS NULL OR mc.expires_at > clock_timestamp())),
    count(*) FILTER (WHERE mc.status = 'booked')
  INTO v_avail_makeups, v_booked_makeups
  FROM public.makeup_credits mc
  JOIN public.students st ON st.tenant_id = mc.tenant_id AND st.id = mc.student_id
  WHERE mc.tenant_id = p_tenant AND st.account_id = p_account;

  -- Check 1: Every confirmed cancel_lesson proposal has a cancelled occurrence
  SELECT count(*) INTO v_bad_count
  FROM public.scheduling_change_proposals p
  JOIN public.operational_calendar_occurrences o ON o.tenant_id = p.tenant_id AND o.id = p.occurrence_id
  WHERE p.tenant_id = p_tenant AND p.account_id = p_account
    AND p.change_kind = 'cancel_lesson' AND p.chosen_action = 'confirmed'
    AND o.status <> 'cancelled';
  IF v_bad_count > 0 THEN
    v_discrepancies := v_discrepancies || jsonb_build_array('Confirmed cancellation does not match occurrence status');
  END IF;

  -- Check 2: Every confirmed proposal that issued a makeup credit links to a real makeup_credits row
  SELECT count(*) INTO v_bad_count
  FROM public.scheduling_change_proposals p
  WHERE p.tenant_id = p_tenant AND p.account_id = p_account
    AND p.chosen_action = 'confirmed'
    AND p.proposed_consequences#>>'{makeup,action}' = 'issue'
    AND (p.credit_id IS NULL OR NOT EXISTS (
      SELECT 1 FROM public.makeup_credits mc WHERE mc.tenant_id = p.tenant_id AND mc.id = p.credit_id
    ));
  IF v_bad_count > 0 THEN
    v_discrepancies := v_discrepancies || jsonb_build_array('Confirmed credit issuance missing linked makeup credit');
  END IF;

  -- Check 3: Every reversed proposal has offsetting reversals for all its financial adjustments
  SELECT count(*) INTO v_bad_count
  FROM public.scheduling_change_proposals p
  JOIN public.scheduling_financial_adjustments adj ON adj.tenant_id = p.tenant_id AND adj.proposal_id = p.id
  WHERE p.tenant_id = p_tenant AND p.account_id = p_account
    AND p.chosen_action = 'reversed' AND adj.reverses_adjustment_id IS NULL
    AND NOT EXISTS (
      SELECT 1 FROM public.scheduling_financial_adjustments rev
      WHERE rev.tenant_id = p.tenant_id AND rev.reverses_adjustment_id = adj.id
    );
  IF v_bad_count > 0 THEN
    v_discrepancies := v_discrepancies || jsonb_build_array('Reversed proposal missing offsetting financial adjustment');
  END IF;

  -- Check 4: Net invoice waivers/credits in the adjustment ledger agree with contact_charges.credit
  SELECT count(*) INTO v_bad_count
  FROM (
    SELECT adj.invoice_id,
      sum(CASE WHEN adj.adjustment_kind IN ('invoice_waiver', 'invoice_credit') THEN abs(adj.amount_cents)
               WHEN adj.adjustment_kind = 'reversal' AND orig.adjustment_kind IN ('invoice_waiver', 'invoice_credit') THEN -abs(adj.amount_cents)
               ELSE 0 END) AS net_waived
    FROM public.scheduling_financial_adjustments adj
    LEFT JOIN public.scheduling_financial_adjustments orig ON orig.id = adj.reverses_adjustment_id
    WHERE adj.tenant_id = p_tenant AND adj.account_id = p_account AND adj.invoice_id IS NOT NULL
    GROUP BY adj.invoice_id
  ) ledger
  JOIN public.contact_charges c ON c.tenant_id = p_tenant AND c.account_id = p_account AND c.id = ledger.invoice_id
  WHERE ledger.net_waived > c.credit;
  IF v_bad_count > 0 THEN
    v_discrepancies := v_discrepancies || jsonb_build_array('Invoice credit is lower than net scheduling waivers in ledger');
  END IF;

  -- Check 5: Every confirmed duration change matches the calendar occurrence duration
  SELECT count(*) INTO v_bad_count
  FROM public.scheduling_change_proposals p
  JOIN public.operational_calendar_occurrences o ON o.tenant_id = p.tenant_id AND o.id = p.occurrence_id
  WHERE p.tenant_id = p_tenant AND p.account_id = p_account
    AND p.change_kind = 'change_terms' AND p.chosen_action = 'confirmed'
    AND nullif(p.input_snapshot->>'proposedDurationMinutes', '') IS NOT NULL
    AND o.duration_minutes <> (p.input_snapshot->>'proposedDurationMinutes')::int;
  IF v_bad_count > 0 THEN
    v_discrepancies := v_discrepancies || jsonb_build_array('Confirmed duration change does not match calendar occurrence duration');
  END IF;

  RETURN jsonb_build_object(
    'consistent', jsonb_array_length(v_discrepancies) = 0,
    'outstandingCents', v_outstanding,
    'accountCreditCents', v_account_credit,
    'pendingRefundReviewCents', greatest(0, v_pending_refund_review),
    'availableMakeupCredits', v_avail_makeups,
    'bookedMakeupCredits', v_booked_makeups,
    'discrepancies', v_discrepancies
  );
END;
$$;

REVOKE ALL ON FUNCTION public.reconcile_scheduling_financial_state(uuid, uuid, text, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reconcile_scheduling_financial_state(uuid, uuid, text, uuid) TO service_role;

COMMIT;
