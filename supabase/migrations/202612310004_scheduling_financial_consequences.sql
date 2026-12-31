-- Scheduling › ODE-34 (coordinated with ODE-30, ODE-35, Billing › ODE-119).
-- Local branch migration only — rehearse in isolated Docker PostgreSQL before any production cutover.
-- Closed tables, immutable financial adjustment ledger, atomic commit & reversal, and reconciliation.
BEGIN;

-- Allow full post-issuance invoice waivers (credit = cents) so waived unpaid invoices settle to $0.00 exactly.
DO $relax_credit$
DECLARE
  v_con text;
BEGIN
  SELECT conname INTO v_con
  FROM pg_catalog.pg_constraint
  WHERE conrelid = 'public.contact_charges'::regclass
    AND contype = 'c'
    AND pg_catalog.pg_get_constraintdef(oid) ~* 'credit\s*<\s*cents'
  LIMIT 1;
  IF v_con IS NOT NULL THEN
    EXECUTE format('ALTER TABLE public.contact_charges DROP CONSTRAINT %I', v_con);
    ALTER TABLE public.contact_charges
      ADD CONSTRAINT contact_charges_credit_range CHECK (credit >= 0 AND credit <= cents);
  END IF;
END $relax_credit$;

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
  v_initiator text := coalesce(p_proposal->>'initiator', 'family');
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
    INTO v_charge_cents, v_charge_credit, v_charge_draft, v_charge_paid
    FROM public.contact_charges c
    WHERE c.tenant_id = p_tenant AND c.account_id = v_account AND c.id = v_invoice_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Invoice not found for account' USING ERRCODE = 'PT409';
    END IF;
    v_unpaid_before := CASE WHEN v_charge_draft THEN 0 ELSE greatest(0, v_charge_cents - v_charge_credit - v_charge_paid) END;
    v_has_prior_returns := coalesce((p_proposal->>'hasPriorReturns')::boolean, false);
    IF NOT v_has_prior_returns AND to_regclass('public.contact_manual_returns') IS NOT NULL THEN
      EXECUTE 'SELECT EXISTS(SELECT 1 FROM public.contact_manual_returns WHERE tenant_id = $1 AND account_id = $2 AND charge_id = $3)'
        INTO v_has_prior_returns
        USING p_tenant, v_account, v_invoice_id;
    END IF;
  END IF;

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

  v_fp_payload := jsonb_build_object(
    'version', 1,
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
BEGIN
  PERFORM public.scheduling_financial_actor_check(p_tenant, p_actor, p_auth_source);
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
  p_decision text DEFAULT 'confirmed'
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
  IF p_request_id IS NULL OR p_proposal_id IS NULL OR p_decision NOT IN ('confirmed', 'declined') THEN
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
    UPDATE public.operational_calendar_occurrences
    SET wall_start = wall_start + make_interval(mins => (v_input->>'proposedDeltaMinutes')::int)
    WHERE tenant_id = p_tenant AND series_id = v_prop.series_id
      AND status = 'confirmed'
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
    UPDATE public.operational_calendar_occurrences
    SET wall_start = wall_start - make_interval(mins => (v_prop.input_snapshot->>'proposedDeltaMinutes')::int)
    WHERE tenant_id = p_tenant AND series_id = v_prop.series_id
      AND status = 'confirmed'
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
    ELSIF v_prop.change_kind = 'reschedule_one_time' AND nullif(v_prop.input_snapshot->>'originalWallStart', '') IS NOT NULL THEN
      UPDATE public.operational_calendar_occurrences
      SET wall_start = (v_prop.input_snapshot->>'originalWallStart')::timestamp
      WHERE tenant_id = p_tenant AND id = v_prop.occurrence_id;
    ELSIF v_prop.change_kind = 'change_terms' AND nullif(v_prop.input_snapshot->>'currentDurationMinutes', '') IS NOT NULL THEN
      IF v_prop.scope = 'series_from_date' AND v_prop.series_id IS NOT NULL THEN
        UPDATE public.operational_calendar_occurrences
        SET duration_minutes = (v_prop.input_snapshot->>'currentDurationMinutes')::int
        WHERE tenant_id = p_tenant AND series_id = v_prop.series_id
          AND status = 'confirmed'
          AND original_date >= coalesce(
            nullif(v_prop.input_snapshot->>'effectiveFrom', '')::date,
            (SELECT original_date FROM public.operational_calendar_occurrences WHERE tenant_id = p_tenant AND id = v_prop.occurrence_id)
          );
      ELSE
        UPDATE public.operational_calendar_occurrences
        SET duration_minutes = (v_prop.input_snapshot->>'currentDurationMinutes')::int
        WHERE tenant_id = p_tenant AND id = v_prop.occurrence_id;
      END IF;
    END IF;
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
