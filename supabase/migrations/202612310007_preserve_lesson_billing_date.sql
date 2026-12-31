-- Scheduling › ODE-34. The calendar moves a single lesson without selling a
-- new seat. Keep the original local timestamp for tuition and draft snapshots.
BEGIN;
SET LOCAL lock_timeout='5s';

ALTER TABLE public.operational_calendar_occurrences
  ADD COLUMN billing_wall_start timestamp,
  ADD CONSTRAINT occurrence_billing_date_matches_original CHECK (
    billing_wall_start IS NULL OR (original_date IS NOT NULL AND billing_wall_start::date=original_date)
  ) NOT VALID;

-- In both calculations, use the billing anchor only for explicitly retained
-- seats. Unreviewed boundary crossings still need review. The makeup exclusion
-- continues to use actual booking times.
DO $billing$
DECLARE
  gross text:=pg_get_functiondef('public.contact_period_gross(uuid,uuid,uuid,uuid,uuid)'::regprocedure);
  outlook text:=pg_get_functiondef('public.read_contact_tuition_outlook(uuid,uuid,uuid,text)'::regprocedure);
  boundary int:=strpos(gross,'-- Inspect both windows:');
  finish int:=strpos(gross,'if lesson_rows is null');
BEGIN
  IF boundary=0 OR finish<=boundary OR strpos(gross,'Review lesson moved across billing boundary')=0
    OR strpos(outlook,'o.wall_start>=first_day and o.wall_start<last_day')=0 THEN
    RAISE EXCEPTION 'Unexpected lesson pricing rules';
  END IF;
  EXECUTE left(gross,boundary-1) ||
    replace(substr(gross,boundary,finish-boundary),'o.wall_start','coalesce(o.billing_wall_start,o.wall_start)') ||
    substr(gross,finish);
  EXECUTE replace(outlook,'o.wall_start>=first_day and o.wall_start<last_day',
    'coalesce(o.billing_wall_start,o.wall_start)>=first_day and coalesce(o.billing_wall_start,o.wall_start)<last_day');
END;
$billing$;

-- Financial review. Only the roster-based staff move can use the retained
-- date. Reject additional fields instead of accepting a client price override.
DO $review$
DECLARE
  change record;
  src text;
  previous_fn text;
BEGIN
  FOR change IN SELECT * FROM (VALUES
    ('compute_scheduling_financial_consequences(uuid,jsonb)',
     $a$v_coverage jsonb;$a$,
     $b$v_coverage jsonb;
  v_retain boolean := v_kind='reschedule_one_time' AND v_initiator='staff'
    AND v_scope='occurrence' AND p_proposal ? 'studentPersonId';$b$),
    ('compute_scheduling_financial_consequences(uuid,jsonb)',
     $a$SELECT * INTO v_terms FROM public.contact_billing_terms t$a$,
     $b$IF v_retain THEN
      IF (p_proposal - ARRAY['kind','initiator','scope','accountId','studentId','studentPersonId',
          'seriesId','enrollmentId','occurrenceId','originalWallStart','proposedWallStart',
          'currentDurationMinutes','proposedTeacherId','reason']) <> '{}'::jsonb
        OR v_lesson.original_date IS NULL
        OR (p_proposal->>'currentDurationMinutes')::int IS DISTINCT FROM v_lesson.duration_minutes
        OR (p_proposal->>'originalWallStart')::timestamp IS DISTINCT FROM v_lesson.wall_start
        OR v_teacher IS NULL
      THEN RAISE invalid_parameter_value; END IF;
      v_coverage:=jsonb_build_object('originalDate',v_lesson.original_date,
        'priorBillingStart',v_lesson.billing_wall_start,'retainBillingDate',true);
    ELSE
    SELECT * INTO v_terms FROM public.contact_billing_terms t$b$),
    ('compute_scheduling_financial_consequences(uuid,jsonb)',
     $a$v_per_lesson:=CASE WHEN v_terms.basis='Per scheduled lesson' THEN v_terms.rate_cents END;$a$,
     $b$v_per_lesson:=CASE WHEN v_terms.basis='Per scheduled lesson' THEN v_terms.rate_cents END;
    END IF;$b$),
    ('compute_scheduling_financial_consequences(uuid,jsonb)',
     $a$WITH affected AS ($a$,
     $b$IF NOT v_retain THEN
    WITH affected AS ($b$),
    ('compute_scheduling_financial_consequences(uuid,jsonb)',
     $a$IF v_kind IN ('reschedule_recurring','reschedule_one_time','change_terms') THEN$a$,
     $b$END IF;
    IF v_kind IN ('reschedule_recurring','reschedule_one_time','change_terms') THEN$b$),
    ('compute_scheduling_financial_consequences(uuid,jsonb)',
     $a$IF v_adj_kind='staff_review' THEN$a$,
     $b$IF v_retain THEN
    IF v_adj_kind<>'none' OR v_balance_delta<>0 OR v_makeup_action<>'preserve' OR v_makeup_delta<>0 THEN
      RAISE EXCEPTION 'Review this change separately' USING ERRCODE='PT409';
    END IF;
    v_fin_summary:='The original billing date stays the same.';
  END IF;
  IF v_adj_kind='staff_review' THEN$b$),
    ('compute_scheduling_financial_consequences(uuid,jsonb)',
     $a$'originalStart',v_occ_start,$a$,
     $b$'retainedBillingDate',CASE WHEN v_retain THEN v_lesson.original_date END,
    'priorBillingStart',v_lesson.billing_wall_start,'originalStart',v_occ_start,$b$),
    ('commit_scheduling_financial_consequences(uuid,uuid,text,uuid,uuid,text,text)',
     $a$SET wall_start = (v_input->>'proposedWallStart')::timestamp, is_exception = true,$a$,
     $b$SET wall_start = (v_input->>'proposedWallStart')::timestamp, is_exception = true,
          billing_wall_start = CASE WHEN v_live->>'retainedBillingDate' IS NOT NULL
            THEN coalesce(billing_wall_start,original_date+wall_start::time) ELSE billing_wall_start END,$b$),
    ('reverse_scheduling_financial_consequences(uuid,uuid,text,uuid,uuid,text)',
     $a$SET wall_start = (v_prop.proposed_consequences->>'originalStart')::timestamp,$a$,
     $b$SET wall_start = (v_prop.proposed_consequences->>'originalStart')::timestamp,
          billing_wall_start = CASE WHEN v_prop.proposed_consequences->>'retainedBillingDate' IS NOT NULL
            THEN (v_prop.proposed_consequences->>'priorBillingStart')::timestamp ELSE billing_wall_start END,$b$)
  ) AS edits(fn,needle,replacement) LOOP
    IF previous_fn IS DISTINCT FROM change.fn THEN
      IF previous_fn IS NOT NULL THEN EXECUTE src; END IF;
      src:=pg_get_functiondef(('public.'||change.fn)::regprocedure);
      previous_fn:=change.fn;
    END IF;
    IF length(src)-length(replace(src,change.needle,''))<>length(change.needle) THEN
      RAISE EXCEPTION 'Unexpected definition for % at %',change.fn,change.needle;
    END IF;
    src:=replace(src,change.needle,change.replacement);
  END LOOP;
  EXECUTE src;
END;
$review$;
COMMIT;
