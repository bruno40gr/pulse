-- Fictional end-to-end PostgreSQL verification suite for Scheduling › ODE-34.
-- Exercises real tables, locks, SHA-256 fingerprints, immutable ledgers, reversals, and reconciliation.
DO $$
DECLARE
  v_tenant uuid := '00000000-0000-0000-0000-000000000001';
  v_role_owner uuid := '11111111-1111-1111-1111-111111111101';
  v_role_instr uuid := '11111111-1111-1111-1111-111111111102';
  v_owner uuid := '22222222-2222-2222-2222-222222222201';
  v_instr uuid := '22222222-2222-2222-2222-222222222202';
  v_acct uuid := '33333333-3333-3333-3333-333333333301';
  v_person uuid := gen_random_uuid();
  v_student uuid := '44444444-4444-4444-4444-444444444401';
  v_enroll uuid := '55555555-5555-5555-5555-555555555501';
  v_series uuid := '66666666-6666-6666-6666-666666666601';

  v_occ_move uuid := '77777777-7777-7777-7777-777777777701';
  v_occ_early uuid := '77777777-7777-7777-7777-777777777702';
  v_occ_late uuid := '77777777-7777-7777-7777-777777777703';
  v_occ_teacher uuid := '77777777-7777-7777-7777-777777777704';
  v_occ_upgrade uuid := '77777777-7777-7777-7777-777777777705';
  v_occ_missed uuid := '77777777-7777-7777-7777-777777777706';
  v_occ_decline uuid := '77777777-7777-7777-7777-777777777707';

  v_inv_tuition uuid := '88888888-8888-8888-8888-888888888801';
  v_inv_booking uuid := '88888888-8888-8888-8888-888888888802';
  v_cash_booking uuid := '88888888-8888-8888-8888-888888888809';

  v_prev jsonb;
  v_res jsonb;
  v_dup jsonb;
  v_rev jsonb;
  v_rec jsonb;
  v_req uuid;
  v_prop_id uuid;
  v_credit_id uuid;
  v_caught boolean;
  v_wall timestamp;
  v_status text;
  v_dur int;
  v_cnt int;
BEGIN
  -- Seed fictional Headliner-style school ("Riverbend Music Academy")
  INSERT INTO public.tenants VALUES (v_tenant, 'riverbend', 'Riverbend Music Academy');
  INSERT INTO public.roles VALUES (v_role_owner, v_tenant, 'owner'), (v_role_instr, v_tenant, 'instructor');
  INSERT INTO public.tenant_memberships VALUES
    (v_owner, v_tenant, v_role_owner, 'active', false),
    (v_instr, v_tenant, v_role_instr, 'active', false);
  INSERT INTO public.accounts VALUES (v_acct, v_tenant, 'Elena Rivera');
  INSERT INTO public.students VALUES (v_person, v_student, v_tenant, v_acct);
  INSERT INTO public.enrollments VALUES (v_enroll, v_tenant, v_student, 'private');
  INSERT INTO public.academy_workspaces VALUES (
    v_tenant, 1,
    jsonb_build_object('setup', jsonb_build_object('policies', jsonb_build_array(
      jsonb_build_object('values', jsonb_build_object(
        'notice', '24 hours',
        'timely', 'issue a makeup',
        'late', 'no makeup',
        'expiry', '6 months',
        'monetaryCreditPolicy', 'lesson_makeup_only'
      ))
    )))
  );
  INSERT INTO public.operational_calendar_series VALUES (v_series, v_tenant, v_student, v_enroll, 'America/Los_Angeles', 1);
  INSERT INTO public.operational_calendar_occurrences(id, tenant_id, series_id, original_date, wall_start, duration_minutes, status) VALUES
    (v_occ_move,    v_tenant, v_series, '2027-01-12', '2027-01-12 15:00:00', 30, 'confirmed'),
    (v_occ_early,   v_tenant, v_series, '2027-01-19', '2027-01-19 15:00:00', 30, 'confirmed'),
    (v_occ_late,    v_tenant, v_series, '2027-01-26', '2027-01-26 15:00:00', 30, 'confirmed'),
    (v_occ_teacher, v_tenant, v_series, '2027-02-02', '2027-02-02 15:00:00', 30, 'confirmed'),
    (v_occ_upgrade, v_tenant, v_series, '2027-02-09', '2027-02-09 15:00:00', 30, 'confirmed'),
    (v_occ_missed,  v_tenant, v_series, '2027-02-16', '2027-02-16 15:00:00', 30, 'confirmed'),
    (v_occ_decline, v_tenant, v_series, '2027-02-23', '2027-02-23 15:00:00', 30, 'confirmed');

  -- Seed two issued invoices: $180.00 monthly tuition (unpaid) + $80.00 studio booking ($30.00 paid, $50.00 unpaid)
  INSERT INTO public.contact_charges(tenant_id, account_id, id, student_id, description, cents, credit, due, created_by, issued_at, issued_by) VALUES
    (v_tenant, v_acct, v_inv_tuition, v_student, 'January Piano Tuition', 18000, 0, '2027-01-01', v_owner, now(), v_owner),
    (v_tenant, v_acct, v_inv_booking, v_student, 'Studio Rehearsal Room B', 8000, 0, '2027-01-10', v_owner, now(), v_owner);
  INSERT INTO public.contact_cash_receipts(tenant_id, account_id, id, actor, cents)
    VALUES (v_tenant, v_acct, v_cash_booking, v_owner, 3000);
  INSERT INTO public.contact_cash_allocations(tenant_id, account_id, receipt_id, charge_id, cents)
    VALUES (v_tenant, v_acct, v_cash_booking, v_inv_booking, 3000);

  -- =========================================================================
  INSERT INTO public.contact_billing_terms VALUES(v_tenant,v_acct,v_student,v_enroll,least(current_date-2,date '2027-01-01'),null,'Per scheduled lesson','monthly',5000);
  INSERT INTO public.contact_billing_periods VALUES(v_enroll,v_enroll,least(current_date-2,date '2027-01-01'),greatest(current_date+2,date '2027-03-01'));
  INSERT INTO public.contact_tuition_lines VALUES(v_tenant,v_acct,v_inv_tuition,v_enroll);
  INSERT INTO public.booking_invoices VALUES(v_tenant,v_acct,v_inv_booking,'booking-room-b');
  INSERT INTO public.operational_calendar_segments VALUES(v_series,'2027-01-01',2,'15:00',30,v_owner,'Studio','A');
  UPDATE public.academy_workspaces SET state=jsonb_set(state,'{setup}',state->'setup'||jsonb_build_object(
    'calendarPolicy',jsonb_build_array(jsonb_build_object('values',jsonb_build_object('policy',
      jsonb_build_object('series',jsonb_build_array(jsonb_build_object('series_id',v_series,'service_id','piano')))::text))),
    'services','[{"id":"piano","values":{"formats":["private"],"durations":"30,60","planIds":["monthly"]}}]'::jsonb,
    'plans','[{"id":"monthly","values":{"basis":"Per scheduled lesson","kind":"Subscription","durationPrices":[{"minutes":30,"price":"50"},{"minutes":60,"price":"90"}]}}]'::jsonb
  ));
  INSERT INTO public.people VALUES (v_owner,v_tenant,'{}'),(v_instr,v_tenant,'{}');
  INSERT INTO public.instructors VALUES (v_owner,v_tenant),(v_instr,v_tenant);
  UPDATE public.operational_calendar_occurrences SET teacher_person_id=v_owner;
  UPDATE public.academy_workspaces SET state=jsonb_set(state,'{setup,teachers}',
    (select jsonb_agg(jsonb_build_object('id',id,'values',jsonb_build_object('serviceIds','["piano"]'))) from public.people));
  -- The clock, not the caller, determines whether notice is late.
  UPDATE public.operational_calendar_occurrences SET wall_start=date_trunc('minute',clock_timestamp() AT TIME ZONE 'America/Los_Angeles')
    + CASE WHEN id=v_occ_teacher THEN interval '2 hours' ELSE interval '5 hours' END WHERE id IN(v_occ_late,v_occ_teacher);
  -- Review the same lesson with distinct destinations and reject invalid proposals.
  DECLARE
    base jsonb := jsonb_build_object('kind','reschedule_one_time','initiator','family','scope','occurrence',
      'accountId',v_acct,'studentId',v_student,'enrollmentId',v_enroll,'seriesId',v_series,
      'occurrenceId',v_occ_move,'originalWallStart','2027-01-12T15:00','proposedWallStart','2027-01-13T15:00');
    bad jsonb; failures text[] := '{}'; candidate jsonb; reviewed jsonb;
  BEGIN
    DECLARE
      roster jsonb:=(base-'studentId'-'accountId')||jsonb_build_object('studentPersonId',v_person);
    BEGIN
      BEGIN
        PERFORM public.preview_scheduling_financial_consequences(v_tenant,v_owner,'supabase',
          roster||jsonb_build_object('studentPersonId',v_student));
        ASSERT false,'Wrong calendar identity accepted';
      EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL; END;
      -- Reproduce the Dec 31 Voice move without any billing setup.
      BEGIN
        DELETE FROM public.contact_billing_periods;
        DELETE FROM public.contact_billing_terms;
        UPDATE operational_calendar_occurrences SET original_date='2026-12-31',wall_start='2026-12-31 18:30' WHERE id=v_occ_move;
        bad:=roster||jsonb_build_object('initiator','staff','proposedTeacherId',v_owner,'currentDurationMinutes',30,
          'originalWallStart','2026-12-31T18:30','proposedWallStart','2027-01-01T18:00');
        FOREACH candidate IN ARRAY ARRAY['{"proposedRateCents":100}','{"proposedServiceId":"other"}',
          '{"currentDurationMinutes":45}','{"billableLessonDelta":1}','{"proposedDurationMinutes":60}']::jsonb[] LOOP
          BEGIN
            PERFORM public.preview_scheduling_financial_consequences(v_tenant,v_owner,'supabase',bad||candidate);
            ASSERT false,'Invalid billing override accepted';
          EXCEPTION WHEN invalid_parameter_value OR SQLSTATE 'PT409' THEN NULL; END;
        END LOOP;
        FOREACH v_req IN ARRAY ARRAY[v_owner,v_instr] LOOP
          candidate:=public.preview_scheduling_financial_consequences(v_tenant,v_owner,'supabase',
            bad||jsonb_build_object('proposedTeacherId',v_req));
          ASSERT candidate->>'retainedBillingDate'='2026-12-31' AND (candidate->>'canConfirm')::boolean;
          ASSERT candidate#>>'{financial,adjustmentKind}'='none' AND candidate#>>'{financial,balanceDeltaCents}'='0';
          ASSERT candidate#>>'{makeup,action}'='preserve';
          PERFORM public.commit_scheduling_financial_consequences(v_tenant,v_owner,'supabase',gen_random_uuid(),
            (candidate->>'proposalId')::uuid,candidate->>'fingerprint','confirmed');
          ASSERT (SELECT billing_wall_start='2026-12-31 18:30' AND wall_start='2027-01-01 18:00'
            AND teacher_person_id=v_req FROM operational_calendar_occurrences WHERE id=v_occ_move);
          ASSERT NOT EXISTS(SELECT FROM scheduling_financial_adjustments);
          ASSERT (SELECT count(*)=2 AND sum(cents-credit)=26000 FROM contact_charges);
          PERFORM public.reverse_scheduling_financial_consequences(v_tenant,v_owner,'supabase',gen_random_uuid(),
            (candidate->>'proposalId')::uuid,'Undo test');
          ASSERT (SELECT billing_wall_start IS NULL AND wall_start='2026-12-31 18:30' AND teacher_person_id=v_owner
            FROM operational_calendar_occurrences WHERE id=v_occ_move);
        END LOOP;
        RAISE NOTICE 'Cross-year staff move and reversal without terms passed, same teacher and substitute';
        RAISE EXCEPTION USING ERRCODE='P0T01';
      EXCEPTION WHEN SQLSTATE 'P0T01' THEN NULL; END;
      reviewed:=public.preview_scheduling_financial_consequences(v_tenant,v_owner,'supabase',roster);
      ASSERT EXISTS(SELECT FROM public.scheduling_change_proposals WHERE id=(reviewed->>'proposalId')::uuid
        AND student_id=v_student AND account_id=v_acct);
      BEGIN
        UPDATE public.students SET person_id=gen_random_uuid() WHERE id=v_student;
        PERFORM public.commit_scheduling_financial_consequences(v_tenant,v_owner,'supabase',gen_random_uuid(),
          (reviewed->>'proposalId')::uuid,reviewed->>'fingerprint','confirmed');
        ASSERT false,'Stale roster accepted';
      EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL; END;
      BEGIN
        PERFORM public.commit_scheduling_financial_consequences(v_tenant,v_owner,'supabase',gen_random_uuid(),
          (reviewed->>'proposalId')::uuid,reviewed->>'fingerprint','confirmed');
        ASSERT (SELECT wall_start='2027-01-13 15:00' FROM public.operational_calendar_occurrences WHERE id=v_occ_move);
        RAISE EXCEPTION USING ERRCODE='P0T01';
      EXCEPTION WHEN SQLSTATE 'P0T01' THEN NULL; END;
      RAISE NOTICE 'Calendar person to billing account and locked recheck passed';
    END;
    reviewed := public.preview_scheduling_financial_consequences(v_tenant,v_owner,'supabase',base);
    BEGIN
      INSERT INTO public.operational_calendar_occurrences(id,tenant_id,series_id,original_date,wall_start,duration_minutes,teacher_person_id)
      VALUES(gen_random_uuid(),v_tenant,v_series,'2026-12-03','2026-12-03 18:00',30,v_owner);
      BEGIN
        PERFORM public.validate_recurring_calendar_reservations(v_tenant,v_series);
        ASSERT false,'Series validation ignored history';
      EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM='Outside coverage'; END;
      PERFORM public.correct_operational_calendar(v_tenant,v_owner,'supabase',v_series,1,'move','occurrence',
        jsonb_build_object('occurrence_id',v_occ_move,'status','confirmed'));
      BEGIN
        PERFORM public.validate_recurring_calendar_reservations(v_tenant,v_series,v_occ_move,'2027-07-01',v_instr);
        ASSERT false,'Unreviewed date allowed';
      EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM='Outside coverage'; END;
      bad:=base||jsonb_build_object('initiator','staff','proposedTeacherId',v_instr);
      BEGIN
        PERFORM public.preview_scheduling_financial_consequences(v_tenant,v_owner,'supabase',
          bad||jsonb_build_object('proposedTeacherId',gen_random_uuid()));
        ASSERT false,'Unqualified teacher accepted';
      EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM='Reviewed teaching qualification required'; END;
      candidate:=public.preview_scheduling_financial_consequences(v_tenant,v_owner,'supabase',bad);
      ASSERT (candidate->>'proposedTeacherId')::uuid=v_instr AND (candidate->>'canConfirm')::boolean;
      ASSERT (candidate#>>'{financial,balanceDeltaCents}')::int=0 AND (candidate#>>'{makeup,delta}')::int=0;
      ASSERT (select teacher_person_id=v_owner from operational_calendar_occurrences where id=v_occ_move);
      BEGIN
        INSERT INTO operational_calendar_series VALUES(v_instr,v_tenant,gen_random_uuid(),gen_random_uuid(),'America/Los_Angeles',1);
        INSERT INTO operational_calendar_occurrences(id,tenant_id,series_id,original_date,wall_start,duration_minutes,teacher_person_id)
        VALUES(gen_random_uuid(),v_tenant,v_instr,'2027-01-13','2027-01-13 15:15',30,v_instr);
        PERFORM public.commit_scheduling_financial_consequences(v_tenant,v_owner,'supabase',gen_random_uuid(),
          (candidate->>'proposalId')::uuid,candidate->>'fingerprint','confirmed');
        ASSERT false,'Late substitute conflict accepted';
      EXCEPTION WHEN SQLSTATE 'PT409' THEN ASSERT SQLERRM='Review the proposed lesson times'; END;
      PERFORM public.commit_scheduling_financial_consequences(v_tenant,v_owner,'supabase',gen_random_uuid(),
        (candidate->>'proposalId')::uuid,candidate->>'fingerprint','confirmed');
      ASSERT (select teacher_person_id=v_instr and is_exception and wall_start='2027-01-13 15:00' from operational_calendar_occurrences where id=v_occ_move);
      ASSERT NOT EXISTS(select from operational_calendar_occurrences where id<>v_occ_move and teacher_person_id<>v_owner);
      ASSERT (select teacher_person_id=v_owner from operational_calendar_segments where series_id=v_series);
      PERFORM public.reverse_scheduling_financial_consequences(v_tenant,v_owner,'supabase',gen_random_uuid(),
        (candidate->>'proposalId')::uuid,'Undo substitute');
      ASSERT (select teacher_person_id=v_owner and not is_exception and wall_start='2027-01-12 15:00' from operational_calendar_occurrences where id=v_occ_move);
      RAISE NOTICE 'Single occurrence, substitute qualification, stale conflict and reversal passed';
      RAISE EXCEPTION USING ERRCODE='P0T01';
    EXCEPTION WHEN SQLSTATE 'P0T01' THEN NULL; END;
    -- An otherwise authorized owner at a different school must not reach the pilot.
    DECLARE
      other_school uuid:=gen_random_uuid();
      other_owner uuid:=gen_random_uuid();
      other_role uuid:=gen_random_uuid();
    BEGIN
      INSERT INTO public.tenants VALUES(other_school,'other','Other School');
      INSERT INTO public.roles VALUES(other_role,other_school,'owner');
      INSERT INTO public.tenant_memberships VALUES(other_owner,other_school,other_role,'active',false);
      INSERT INTO public.accounts VALUES(other_owner,other_school,'Fictional account');
      INSERT INTO public.contact_charges(tenant_id,account_id,id,description,cents,credit,due,created_by,issued_at,issued_by)
        VALUES(other_school,other_owner,other_owner,'Other school',100,99,current_date,other_owner,now(),other_owner);
      BEGIN
        UPDATE public.contact_charges SET credit=cents WHERE tenant_id=other_school;
        ASSERT false,'Full waiver was available outside Headliner';
      EXCEPTION WHEN check_violation THEN NULL; END;
      PERFORM public.scheduling_financial_actor_check(other_school,other_owner,'supabase');
      ASSERT false,'Pilot accepted another school';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    BEGIN
      DELETE FROM public.contact_billing_periods WHERE enrollment_id=v_enroll;
      PERFORM public.preview_scheduling_financial_consequences(v_tenant,v_owner,'supabase',base);
      ASSERT false,'Terms alone authorized a move';
    EXCEPTION WHEN SQLSTATE 'PT409' THEN ASSERT SQLERRM='Review billing coverage for all affected dates'; END;
    BEGIN
      UPDATE public.contact_billing_terms SET verified_at=NULL WHERE enrollment_id=v_enroll;
      PERFORM public.preview_scheduling_financial_consequences(v_tenant,v_owner,'supabase',base);
      ASSERT false,'Unverified terms accepted';
    EXCEPTION WHEN SQLSTATE 'PT409' THEN ASSERT SQLERRM='Verify billing terms for this lesson'; END;
    BEGIN
      UPDATE public.contact_billing_periods SET service_end='2027-01-13' WHERE enrollment_id=v_enroll;
      INSERT INTO public.contact_billing_periods VALUES(gen_random_uuid(),v_enroll,'2027-01-13','2027-03-01');
      PERFORM public.preview_scheduling_financial_consequences(v_tenant,v_owner,'supabase',base);
      ASSERT false,'Move into a different billing period accepted';
    EXCEPTION WHEN SQLSTATE 'PT409' THEN ASSERT SQLERRM='Review billing coverage for all affected dates'; END;
    BEGIN
      UPDATE public.contact_billing_periods SET service_end='2027-02-23' WHERE enrollment_id=v_enroll;
      PERFORM public.preview_scheduling_financial_consequences(v_tenant,v_owner,'supabase',
        (base-'proposedWallStart')||jsonb_build_object('kind','reschedule_recurring','scope','series_from_date',
        'effectiveFrom','2027-01-12','proposedDeltaMinutes',30));
      ASSERT false,'Weekly change included an uncovered future lesson';
    EXCEPTION WHEN SQLSTATE 'PT409' THEN ASSERT SQLERRM='Review billing coverage for all affected dates'; END;
    BEGIN
      UPDATE public.contact_billing_periods SET id=gen_random_uuid() WHERE enrollment_id=v_enroll;
      PERFORM public.commit_scheduling_financial_consequences(v_tenant,v_owner,'supabase',gen_random_uuid(),
        (reviewed->>'proposalId')::uuid,reviewed->>'fingerprint','confirmed');
      ASSERT false,'Replaced period accepted on confirmation';
    EXCEPTION WHEN SQLSTATE 'PT409' THEN ASSERT SQLERRM LIKE 'Consequence preview changed%'; END;
    ASSERT (SELECT wall_start='2027-01-12 15:00' FROM public.operational_calendar_occurrences WHERE id=v_occ_move);
    ASSERT NOT EXISTS(SELECT FROM public.scheduling_financial_adjustments);
    RAISE NOTICE 'Pilot isolation, verified terms, exclusive periods, series coverage and stale checks passed';
    candidate := public.preview_scheduling_financial_consequences(v_tenant,v_owner,'supabase',
      base||jsonb_build_object('proposedWallStart','2027-01-13T16:00'));
    IF reviewed->>'fingerprint' = candidate->>'fingerprint' THEN failures:=array_append(failures,'same fingerprint'); END IF;
    BEGIN
      UPDATE public.operational_calendar_occurrences SET wall_start='2027-01-13 15:15' WHERE id=v_occ_early;
      PERFORM public.commit_scheduling_financial_consequences(v_tenant,v_owner,'supabase',gen_random_uuid(),
        (reviewed->>'proposalId')::uuid,reviewed->>'fingerprint','confirmed');
      ASSERT false,'A slot taken after preview must conflict';
    EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL; END;
    BEGIN
      PERFORM public.commit_scheduling_financial_consequences(v_tenant,v_owner,'supabase',gen_random_uuid(),
        (candidate->>'proposalId')::uuid,reviewed->>'fingerprint','confirmed');
      ASSERT false,'A different review cannot confirm this time';
    EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL; END;
    FOREACH bad IN ARRAY ARRAY[
      jsonb_build_object('kind','cancel_lesson','initiator','staff'),
      jsonb_build_object('proposedWallStart','2027-01-19T15:00'),
      jsonb_build_object('accountId',gen_random_uuid()),
      jsonb_build_object('kind','change_terms','currentRateCents',5000,'proposedRateCents',1234,
        'proposedDurationMinutes',60,'billingBasis','Per scheduled lesson'),
      jsonb_build_object('kind','reschedule_recurring','scope','series_from_date','effectiveFrom','2027-01-12')
    ] LOOP
      BEGIN
        candidate:=public.preview_scheduling_financial_consequences(v_tenant,v_owner,'supabase',base||bad);
        IF (candidate->>'canConfirm')::boolean THEN failures:=array_append(failures,bad::text); END IF;
      EXCEPTION WHEN SQLSTATE 'PT409' OR invalid_parameter_value OR insufficient_privilege THEN NULL; END;
    END LOOP;
    ASSERT cardinality(failures)=0, 'Unsafe proposals: '||failures::text;
  END;

  -- Scenario A: One-time reschedule ($0 billing delta, 0 credit change)
  -- =========================================================================
  v_prev := public.preview_scheduling_financial_consequences(v_tenant, v_owner, 'supabase', jsonb_build_object(
    'kind', 'reschedule_one_time', 'initiator', 'family', 'scope', 'occurrence',
    'accountId', v_acct, 'studentId', v_student, 'enrollmentId', v_enroll,
    'seriesId', v_series, 'occurrenceId', v_occ_move, 'invoiceId', v_inv_tuition,
    'originalWallStart', '2027-01-12 15:00:00', 'proposedWallStart', '2027-01-13 16:30:00',
    'reason', 'Family dentist conflict'
  ));
  ASSERT (v_prev->>'canConfirm')::boolean = true, 'Scenario A should be confirmable';
  ASSERT (v_prev#>>'{financial,balanceDeltaCents}')::int = 0, 'Scenario A billing delta must be 0';

  v_res := public.commit_scheduling_financial_consequences(
    v_tenant, v_owner, 'supabase', gen_random_uuid(), (v_prev->>'proposalId')::uuid, v_prev->>'fingerprint', 'confirmed'
  );
  ASSERT (v_res->>'duplicate')::boolean = false, 'Scenario A commit must not be duplicate';
  SELECT wall_start INTO v_wall FROM public.operational_calendar_occurrences WHERE id = v_occ_move;
  ASSERT v_wall = '2027-01-13 16:30:00'::timestamp, 'Scenario A occurrence wall_start must move';
  v_rec := public.reconcile_scheduling_financial_state(v_tenant, v_owner, 'supabase', v_acct);
  ASSERT (v_rec->>'consistent')::boolean = true, 'Scenario A reconciliation must agree';
  ASSERT (v_rec->>'outstandingCents')::int = 23000, 'Scenario A outstanding must remain $230.00';

  -- =========================================================================
  -- Scenario B: Timely family cancellation (+1 credit) + idempotent retry + conflicting retry
  -- =========================================================================
  v_prev := public.preview_scheduling_financial_consequences(v_tenant, v_owner, 'supabase', jsonb_build_object(
    'kind', 'cancel_lesson', 'initiator', 'family', 'scope', 'occurrence',
    'accountId', v_acct, 'studentId', v_student, 'enrollmentId', v_enroll,
    'seriesId', v_series, 'occurrenceId', v_occ_early, 'invoiceId', v_inv_tuition,
    'reason', 'Family travel notice 48h ahead'
  ));
  ASSERT (v_prev#>>'{makeup,action}') = 'issue', 'Scenario B must issue makeup credit';
  ASSERT (v_prev#>>'{makeup,delta}')::int = 1, 'Scenario B makeup delta must be +1';

  v_req := gen_random_uuid();
  v_prop_id := (v_prev->>'proposalId')::uuid;
  v_res := public.commit_scheduling_financial_consequences(
    v_tenant, v_owner, 'supabase', v_req, v_prop_id, v_prev->>'fingerprint', 'confirmed'
  );
  ASSERT v_res->>'creditId' IS NOT NULL, 'Scenario B must mint a makeup_credits row';

  -- Exact retry with same request_id returns duplicate=true and does NOT mint a second credit
  v_dup := public.commit_scheduling_financial_consequences(
    v_tenant, v_owner, 'supabase', v_req, v_prop_id, v_prev->>'fingerprint', 'confirmed'
  );
  ASSERT (v_dup->>'duplicate')::boolean = true, 'Scenario B retry must return duplicate=true';
  SELECT count(*) INTO v_cnt FROM public.makeup_credits WHERE tenant_id = v_tenant AND student_id = v_student AND status = 'available';
  ASSERT v_cnt = 1, 'Scenario B retry must still have exactly 1 available credit';

  -- Conflicting retry with same request_id and different fingerprint MUST fail PT409
  v_caught := false;
  BEGIN
    PERFORM public.commit_scheduling_financial_consequences(
      v_tenant, v_owner, 'supabase', v_req, v_prop_id, repeat('b', 64), 'confirmed'
    );
  EXCEPTION WHEN SQLSTATE 'PT409' THEN
    v_caught := true;
  END;
  ASSERT v_caught, 'Scenario B conflicting retry must raise PT409';

  -- =========================================================================
  -- Scenario C: Late family cancellation (0 credit) + stale fingerprint rejected
  -- =========================================================================
  v_prev := public.preview_scheduling_financial_consequences(v_tenant, v_owner, 'supabase', jsonb_build_object(
    'kind', 'cancel_lesson', 'initiator', 'family', 'scope', 'occurrence',
    'accountId', v_acct, 'studentId', v_student, 'enrollmentId', v_enroll,
    'seriesId', v_series, 'occurrenceId', v_occ_late, 'invoiceId', v_inv_tuition,
    'reason', 'Late family cancellation'
  ));
  ASSERT (v_prev#>>'{makeup,action}') = 'none', 'Scenario C late cancellation must not issue credit';

  -- Mutate series revision behind the preview's back -> commit MUST fail PT409
  UPDATE public.operational_calendar_series SET revision = revision + 1 WHERE id = v_series;
  v_caught := false;
  BEGIN
    PERFORM public.commit_scheduling_financial_consequences(
      v_tenant, v_owner, 'supabase', gen_random_uuid(), (v_prev->>'proposalId')::uuid, v_prev->>'fingerprint', 'confirmed'
    );
  EXCEPTION WHEN SQLSTATE 'PT409' THEN
    v_caught := true;
  END;
  ASSERT v_caught, 'Scenario C stale fingerprint must raise PT409';
  SELECT status INTO v_status FROM public.operational_calendar_occurrences WHERE id = v_occ_late;
  ASSERT v_status = 'confirmed', 'Scenario C stale rejection must not mutate calendar';

  -- Re-preview fresh state and confirm cleanly
  v_prev := public.preview_scheduling_financial_consequences(v_tenant, v_owner, 'supabase', jsonb_build_object(
    'kind', 'cancel_lesson', 'initiator', 'family', 'scope', 'occurrence',
    'accountId', v_acct, 'studentId', v_student, 'enrollmentId', v_enroll,
    'seriesId', v_series, 'occurrenceId', v_occ_late, 'invoiceId', v_inv_tuition,
    'reason', 'Late family cancellation'
  ));
  v_res := public.commit_scheduling_financial_consequences(
    v_tenant, v_owner, 'supabase', gen_random_uuid(), (v_prev->>'proposalId')::uuid, v_prev->>'fingerprint', 'confirmed'
  );
  ASSERT v_res->>'creditId' IS NULL, 'Scenario C late cancellation must not create credit';

  -- =========================================================================
  -- Scenario D: Teacher cancellation at 2h notice (+1 credit) + full reversal (passes guard_credited_lesson!)
  -- =========================================================================
  v_prev := public.preview_scheduling_financial_consequences(v_tenant, v_owner, 'supabase', jsonb_build_object(
    'kind', 'cancel_lesson', 'initiator', 'teacher', 'scope', 'occurrence',
    'accountId', v_acct, 'studentId', v_student, 'enrollmentId', v_enroll,
    'seriesId', v_series, 'occurrenceId', v_occ_teacher, 'invoiceId', v_inv_tuition,
    'reason', 'Teacher illness 2h before lesson'
  ));
  ASSERT (v_prev#>>'{makeup,action}') = 'issue', 'Scenario D teacher cancellation must protect family at 2h notice';
  v_prop_id := (v_prev->>'proposalId')::uuid;
  v_res := public.commit_scheduling_financial_consequences(
    v_tenant, v_owner, 'supabase', gen_random_uuid(), v_prop_id, v_prev->>'fingerprint', 'confirmed'
  );
  v_credit_id := (v_res->>'creditId')::uuid;
  ASSERT v_credit_id IS NOT NULL, 'Scenario D must issue makeup credit';

  -- Now reverse the teacher cancellation (verifying guard_credited_lesson compatibility!)
  v_req := gen_random_uuid();
  v_rev := public.reverse_scheduling_financial_consequences(
    v_tenant, v_owner, 'supabase', v_req, v_prop_id, 'Substitute teacher found in time'
  );
  ASSERT (v_rev->>'duplicate')::boolean = false, 'Scenario D reversal must succeed';
  SELECT status INTO v_status FROM public.operational_calendar_occurrences WHERE id = v_occ_teacher;
  ASSERT v_status = 'confirmed', 'Scenario D reversed occurrence must return to confirmed';
  SELECT status INTO v_status FROM public.makeup_credits WHERE id = v_credit_id;
  ASSERT v_status = 'forfeited', 'Scenario D reversed credit must be forfeited';

  -- Duplicate reversal returns duplicate=true
  v_dup := public.reverse_scheduling_financial_consequences(
    v_tenant, v_owner, 'supabase', v_req, v_prop_id, 'Substitute teacher found in time'
  );
  ASSERT (v_dup->>'duplicate')::boolean = true, 'Scenario D duplicate reversal must return duplicate=true';

  -- =========================================================================
  -- Scenario E: School cancellation of one-off invoiced booking ($80 invoice, $30 paid -> waives $50 exact + $30 refund review)
  -- =========================================================================
  v_prev := public.preview_scheduling_financial_consequences(v_tenant, v_owner, 'supabase', jsonb_build_object(
    'kind', 'cancel_booking', 'initiator', 'school', 'scope', 'booking',
    'accountId', v_acct, 'studentId', v_student, 'bookingId', 'booking-room-b',
    'invoiceId', v_inv_booking, 'billingBasis', 'One-off booking',
    'reason', 'School power outage closed Room B'
  ));
  ASSERT (v_prev#>>'{financial,waiveCents}')::int = 5000, 'Scenario E must waive exact $50.00 unpaid';
  ASSERT (v_prev#>>'{financial,refundReviewCents}')::int = 3000, 'Scenario E must flag $30.00 paid for external refund review';
  v_res := public.commit_scheduling_financial_consequences(
    v_tenant, v_owner, 'supabase', gen_random_uuid(), (v_prev->>'proposalId')::uuid, v_prev->>'fingerprint', 'confirmed'
  );
  v_rec := public.reconcile_scheduling_financial_state(v_tenant, v_owner, 'supabase', v_acct);
  ASSERT (v_rec->>'consistent')::boolean = true, 'Scenario E reconciliation must agree';
  ASSERT (v_rec->>'outstandingCents')::int = 18000, 'Scenario E outstanding must drop from $230 to $180 exact';
  ASSERT (v_rec->>'pendingRefundReviewCents')::int = 3000, 'Scenario E pending refund review must be $30.00';

  -- =========================================================================
  -- Scenario F: Duration & pricing upgrade (30 min $50 -> 60 min $90 = +$40 supplemental charge) + full reversal
  -- =========================================================================
  DECLARE
    upgrade jsonb := jsonb_build_object(
    'kind', 'change_terms', 'initiator', 'family', 'scope', 'occurrence',
    'accountId', v_acct, 'studentId', v_student, 'enrollmentId', v_enroll,
    'seriesId', v_series, 'occurrenceId', v_occ_upgrade, 'invoiceId', v_inv_tuition,
    'billingBasis', 'Per scheduled lesson',
    'currentDurationMinutes', 30, 'proposedDurationMinutes', 60,
    'currentRateCents', 5000, 'proposedRateCents', 9000, 'affectedLessonsInPeriod', 1,
    'reason', 'Extended recital prep lesson to 60 minutes'
  );
    invalid jsonb;
  BEGIN
    FOREACH invalid IN ARRAY ARRAY[
      jsonb_build_object('proposedRateCents',1234),
      jsonb_build_object('payerId',gen_random_uuid()),
      jsonb_build_object('invoiceId',v_inv_booking)
    ] LOOP
      BEGIN
        PERFORM public.preview_scheduling_financial_consequences(v_tenant,v_owner,'supabase',upgrade||invalid);
        ASSERT false,'Invalid financial override accepted '||invalid::text;
      EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL; END;
    END LOOP;
    v_prev:=public.preview_scheduling_financial_consequences(v_tenant,v_owner,'supabase',upgrade-'currentRateCents'-'proposedRateCents');
  END;
  ASSERT (v_prev#>>'{financial,additionalChargeCents}')::int = 4000, 'Scenario F must add +$40.00 supplemental charge';
  v_prop_id := (v_prev->>'proposalId')::uuid;
  v_res := public.commit_scheduling_financial_consequences(
    v_tenant, v_owner, 'supabase', gen_random_uuid(), v_prop_id, v_prev->>'fingerprint', 'confirmed'
  );
  ASSERT v_res->>'supplementalInvoiceId' IS NOT NULL, 'Scenario F must create supplemental issued invoice';
  SELECT duration_minutes INTO v_dur FROM public.operational_calendar_occurrences WHERE id = v_occ_upgrade;
  ASSERT v_dur = 60, 'Scenario F occurrence duration must become 60';
  v_rec := public.reconcile_scheduling_financial_state(v_tenant, v_owner, 'supabase', v_acct);
  ASSERT (v_rec->>'consistent')::boolean = true AND (v_rec->>'outstandingCents')::int = 22000, 'Scenario F outstanding must be $220.00';

  -- Reverse the upgrade -> duration returns to 30, supplemental charge unissued, offsetting reversal posted, outstanding returns to $180.00
  v_rev := public.reverse_scheduling_financial_consequences(
    v_tenant, v_owner, 'supabase', gen_random_uuid(), v_prop_id, 'Family returned to 30 minutes'
  );
  SELECT duration_minutes INTO v_dur FROM public.operational_calendar_occurrences WHERE id = v_occ_upgrade;
  ASSERT v_dur = 30, 'Scenario F reversal must restore duration to 30';
  v_rec := public.reconcile_scheduling_financial_state(v_tenant, v_owner, 'supabase', v_acct);
  ASSERT (v_rec->>'consistent')::boolean = true AND (v_rec->>'outstandingCents')::int = 18000, 'Scenario F reversed outstanding must return to $180.00';

  -- =========================================================================
  -- Scenario G: Missed lesson (Excused timely -> credit) + cannot reverse once credit is booked
  -- =========================================================================
  v_prev := public.preview_scheduling_financial_consequences(v_tenant, v_owner, 'supabase', jsonb_build_object(
    'kind', 'missed_lesson', 'initiator', 'family', 'scope', 'occurrence',
    'accountId', v_acct, 'studentId', v_student, 'enrollmentId', v_enroll,
    'seriesId', v_series, 'occurrenceId', v_occ_missed, 'invoiceId', v_inv_tuition,
    'attendanceStatus', 'Excused absence', 'reason', 'Excused sick day'
  ));
  ASSERT (v_prev#>>'{makeup,action}') = 'issue', 'Scenario G timely excused absence must issue credit';
  v_prop_id := (v_prev->>'proposalId')::uuid;
  v_res := public.commit_scheduling_financial_consequences(
    v_tenant, v_owner, 'supabase', gen_random_uuid(), v_prop_id, v_prev->>'fingerprint', 'confirmed'
  );
  v_credit_id := (v_res->>'creditId')::uuid;

  -- Simulate family booking that credit -> reversal MUST be blocked with PT409
  UPDATE public.makeup_credits SET status = 'booked', booked_occurrence_id = gen_random_uuid() WHERE id = v_credit_id;
  v_caught := false;
  BEGIN
    PERFORM public.reverse_scheduling_financial_consequences(
      v_tenant, v_owner, 'supabase', gen_random_uuid(), v_prop_id, 'Should fail because credit is booked'
    );
  EXCEPTION WHEN SQLSTATE 'PT409' THEN
    v_caught := true;
  END;
  ASSERT v_caught, 'Scenario G reversal after booking credit must raise PT409';

  -- =========================================================================
  -- Scenario H: Declined proposal recorded cleanly with zero mutations (ODE-34 AC #4)
  -- =========================================================================
  v_prev := public.preview_scheduling_financial_consequences(v_tenant, v_owner, 'supabase', jsonb_build_object(
    'kind', 'cancel_lesson', 'initiator', 'family', 'scope', 'occurrence',
    'accountId', v_acct, 'studentId', v_student, 'enrollmentId', v_enroll,
    'seriesId', v_series, 'occurrenceId', v_occ_decline, 'invoiceId', v_inv_tuition,
    'reason', 'Parent reconsidered after seeing no-makeup warning'
  ));
  v_prop_id := (v_prev->>'proposalId')::uuid;
  v_res := public.commit_scheduling_financial_consequences(
    v_tenant, v_owner, 'supabase', gen_random_uuid(), v_prop_id, v_prev->>'fingerprint', 'declined'
  );
  ASSERT (v_res->>'chosenAction') = 'declined', 'Scenario H must record declined decision';
  SELECT status INTO v_status FROM public.operational_calendar_occurrences WHERE id = v_occ_decline;
  ASSERT v_status = 'confirmed', 'Scenario H declined proposal must leave lesson confirmed';

  -- =========================================================================
  -- Scenario I: Immutable financial ledger + instructor role rejection
  -- =========================================================================
  v_caught := false;
  BEGIN
    UPDATE public.scheduling_financial_adjustments SET amount_cents = -1 WHERE tenant_id = v_tenant;
  EXCEPTION WHEN SQLSTATE 'PT409' THEN
    v_caught := true;
  END;
  ASSERT v_caught, 'Scenario I ledger UPDATE must be blocked by immutability trigger';

  v_caught := false;
  BEGIN
    DELETE FROM public.scheduling_financial_adjustments WHERE tenant_id = v_tenant;
  EXCEPTION WHEN SQLSTATE 'PT409' THEN
    v_caught := true;
  END;
  ASSERT v_caught, 'Scenario I ledger DELETE must be blocked by immutability trigger';

  v_caught := false;
  BEGIN
    PERFORM public.preview_scheduling_financial_consequences(v_tenant, v_instr, 'supabase', jsonb_build_object(
      'kind', 'reschedule_one_time', 'initiator', 'staff', 'scope', 'occurrence', 'accountId', v_acct
    ));
  EXCEPTION WHEN insufficient_privilege THEN
    v_caught := true;
  END;
  ASSERT v_caught, 'Scenario I instructor role must be rejected with insufficient_privilege';

  -- =========================================================================
  -- Scenario J: Recurring reschedule shift at unchanged lesson count + reversal,
  -- plus automatic contact_manual_returns guard
  -- =========================================================================
  v_prev := public.preview_scheduling_financial_consequences(v_tenant, v_owner, 'supabase', jsonb_build_object(
    'kind', 'reschedule_recurring', 'initiator', 'family', 'scope', 'series_from_date',
    'accountId', v_acct, 'studentId', v_student, 'enrollmentId', v_enroll,
    'seriesId', v_series, 'occurrenceId', v_occ_decline, 'invoiceId', v_inv_tuition,
    'billingBasis', 'Per scheduled lesson', 'perLessonCents', 5000, 'billableLessonDelta', 0,
    'effectiveFrom', '2027-02-23', 'proposedDeltaMinutes', 60,
    'reason', 'Move weekly slot from 3pm to 4pm starting Feb 23'
  ));
  ASSERT (v_prev#>>'{financial,additionalChargeCents}')::int = 0, 'Scenario J shift does not add a lesson';
  v_prop_id := (v_prev->>'proposalId')::uuid;
  v_res := public.commit_scheduling_financial_consequences(
    v_tenant, v_owner, 'supabase', gen_random_uuid(), v_prop_id, v_prev->>'fingerprint', 'confirmed'
  );
  SELECT wall_start INTO v_wall FROM public.operational_calendar_occurrences WHERE id = v_occ_decline;
  ASSERT v_wall = '2027-02-23 16:00:00'::timestamp, 'Scenario J recurring shift must move occurrence +60m to 16:00';
  v_rec := public.reconcile_scheduling_financial_state(v_tenant, v_owner, 'supabase', v_acct);
  ASSERT (v_rec->>'consistent')::boolean = true AND (v_rec->>'outstandingCents')::int = 18000, 'Scenario J shift must not increase tuition';

  ASSERT EXISTS(SELECT FROM public.operational_calendar_segments WHERE series_id=v_series AND effective_from='2027-02-23' AND lesson_time='16:00');
  -- Reverse recurring reschedule -> returns to 15:00 and $180.00
  v_rev := public.reverse_scheduling_financial_consequences(
    v_tenant, v_owner, 'supabase', gen_random_uuid(), v_prop_id, 'Keep original 3pm recurring slot'
  );
  SELECT wall_start INTO v_wall FROM public.operational_calendar_occurrences WHERE id = v_occ_decline;
  ASSERT v_wall = '2027-02-23 15:00:00'::timestamp, 'Scenario J reversal must restore 15:00 slot';

  ASSERT NOT EXISTS(SELECT FROM public.operational_calendar_segments WHERE series_id=v_series AND effective_from='2027-02-23');
  -- Automatic contact_manual_returns guard: once a manual return exists on v_inv_booking, preview forces staff_review
  INSERT INTO public.contact_manual_returns(tenant_id, account_id, charge_id, cents)
    VALUES (v_tenant, v_acct, v_inv_booking, 1000);
  v_prev := public.preview_scheduling_financial_consequences(v_tenant, v_owner, 'supabase', jsonb_build_object(
    'kind', 'cancel_booking', 'initiator', 'school', 'scope', 'booking',
    'accountId', v_acct, 'studentId', v_student, 'bookingId', 'booking-room-b',
    'invoiceId', v_inv_booking, 'billingBasis', 'One-off booking'
  ));
  ASSERT (v_prev#>>'{financial,adjustmentKind}') = 'staff_review', 'Scenario J prior manual return must force staff_review automatically';

  -- Final end-to-end reconciliation check
  v_rec := public.reconcile_scheduling_financial_state(v_tenant, v_owner, 'supabase', v_acct);
  ASSERT (v_rec->>'consistent')::boolean = true, 'Final reconciliation must report consistent=true';
  ASSERT (v_rec->>'availableMakeupCredits')::int = 1, 'Final available makeup credits must be 1';
  ASSERT (v_rec->>'bookedMakeupCredits')::int = 1, 'Final booked makeup credits must be 1';
  ASSERT (v_rec->>'outstandingCents')::int = 18000, 'Final outstanding balance must be $180.00';
  ASSERT (v_rec->>'pendingRefundReviewCents')::int = 3000, 'Final pending refund review must be $30.00';

  RAISE NOTICE 'ALL_SCENARIOS_PASSED: %', v_rec;
END $$;

-- Verify anon and authenticated have ZERO direct execute privileges on ODE-34 RPCs
DO $$
BEGIN
  ASSERT NOT has_function_privilege('anon', 'public.preview_scheduling_financial_consequences(uuid,uuid,text,jsonb)', 'EXECUTE');
  ASSERT NOT has_function_privilege('authenticated', 'public.preview_scheduling_financial_consequences(uuid,uuid,text,jsonb)', 'EXECUTE');
  ASSERT has_function_privilege('service_role', 'public.preview_scheduling_financial_consequences(uuid,uuid,text,jsonb)', 'EXECUTE');
  ASSERT NOT has_table_privilege('anon', 'public.scheduling_financial_adjustments', 'SELECT');
  ASSERT NOT has_table_privilege('authenticated', 'public.scheduling_financial_adjustments', 'SELECT');
  ASSERT NOT has_table_privilege('service_role', 'public.scheduling_financial_adjustments', 'INSERT');
  RAISE NOTICE 'PRIVILEGE_ISOLATION_PASSED';
END $$;
