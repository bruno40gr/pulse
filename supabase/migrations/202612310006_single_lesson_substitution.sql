-- Scheduling › ODE-34. Validate one private lesson against the whole calendar.
-- Keep the original two-argument functions intact for enrollment and series changes.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- Derive private overloads from the installed calendar rules. Project the selected
-- row in memory during preview. Never filter the competing reservation rows.
DO $migration$
DECLARE
  fn text;
  src text;
  signature text;
  scoped text;
  occurrence_loop text;
  wrapped boolean;
BEGIN
  FOREACH fn IN ARRAY ARRAY['validate_recurring_calendar_hours','validate_recurring_calendar_reservations'] LOOP
    src:=pg_get_functiondef(('public.'||fn||'(uuid,uuid)')::regprocedure);
    wrapped:=fn='validate_recurring_calendar_reservations' AND strpos(src,'validate_recurring_calendar_reservations_before_band_classes(')>0;
    IF wrapped THEN
      src:=pg_get_functiondef('public.validate_recurring_calendar_reservations_before_band_classes(uuid,uuid)'::regprocedure);
      src:=replace(src,'public.validate_recurring_calendar_reservations_before_band_classes(','public.validate_recurring_calendar_reservations(');
    END IF;
    signature:='public.'||fn||'(p_tenant uuid, p_series uuid)';
    scoped:='public.'||fn||'(p_tenant uuid, p_series uuid, p_occurrence uuid, p_at timestamp, p_teacher uuid)';
    occurrence_loop:=substring(src from $re$FOR o IN SELECT \* FROM public\.operational_calendar_occurrences WHERE [^;]+?status='confirmed'\s+LOOP$re$);
    IF strpos(src,signature)=0 OR occurrence_loop IS NULL THEN
      RAISE EXCEPTION 'Unexpected calendar validator shape: %',fn;
    END IF;
    src:=replace(src,signature,scoped);
    src:=replace(src,occurrence_loop,$body$
      SELECT * INTO STRICT o FROM public.operational_calendar_occurrences
       WHERE tenant_id=p_tenant AND series_id=p_series AND id=p_occurrence AND status='confirmed';
      o.wall_start:=coalesce(p_at,o.wall_start);
      o.teacher_person_id:=coalesce(p_teacher,o.teacher_person_id);
      BEGIN$body$);
    IF (length(src)-length(replace(src,'END LOOP;','')))/length('END LOOP;')<>1 THEN
      RAISE EXCEPTION 'Unexpected validator loop: %',fn;
    END IF;
    src:=replace(src,'END LOOP;','END;');
    IF fn='validate_recurring_calendar_reservations' THEN
      IF strpos(src,'public.validate_recurring_calendar_hours(p_tenant,p_series)')=0
        OR strpos(src,'WHERE a.series_id=p_series')=0 THEN RAISE EXCEPTION 'Unexpected reservation checks'; END IF;
      src:=replace(src,'public.validate_recurring_calendar_hours(p_tenant,p_series)',
        'public.validate_recurring_calendar_hours(p_tenant,p_series,p_occurrence,p_at,p_teacher)');
      IF wrapped THEN
        src:=replace(src,'SELECT x INTO item FROM','PERFORM public.validate_band_classes(p_tenant,setup); SELECT x INTO item FROM');
        IF strpos(src,'PERFORM public.validate_band_classes')=0 THEN RAISE EXCEPTION 'Unexpected band class checks'; END IF;
      END IF;
      src:=replace(src,'WHERE a.series_id=p_series','WHERE a.series_id=p_series AND a.id=p_occurrence');
      src:=replace(replace(src,'a.wall_start','o.wall_start'),'a.teacher_person_id','o.teacher_person_id');
    END IF;
    EXECUTE src;
    EXECUTE format('REVOKE ALL ON FUNCTION public.%I(uuid,uuid,uuid,timestamp,uuid) FROM PUBLIC,anon,authenticated,service_role',fn);
  END LOOP;
END;
$migration$;

-- Fail atomically on incompatible function definitions. Preserve existing
-- owners, ACLs, locks and checks outside the narrowly targeted changes.
DO $migration$
DECLARE
  patch record;
  src text;
BEGIN
  FOR patch IN SELECT * FROM (VALUES
  ('correct_operational_calendar(uuid,uuid,text,uuid,bigint,text,text,jsonb)',
    $old$PERFORM public.validate_operational_reservations(p_tenant,p_series);$old$,
    $new$IF p_scope='occurrence' AND p_patch->>'status'='confirmed'
        AND p_tenant='00000000-0000-0000-0000-000000000001'::uuid
        AND EXISTS (SELECT FROM public.operational_calendar_series s
          JOIN public.enrollments e ON (e.tenant_id,e.id)=(s.tenant_id,s.enrollment_id)
          WHERE s.tenant_id=p_tenant AND s.id=p_series AND e.service_type='private') THEN
        PERFORM public.validate_recurring_calendar_reservations(p_tenant,p_series,(p_patch->>'occurrence_id')::uuid,NULL,NULL);
      ELSE
        PERFORM public.validate_operational_reservations(p_tenant,p_series);
      END IF;$new$),
  ('compute_scheduling_financial_consequences(uuid,jsonb)',
    $old$v_fin_summary := format('No invoice change. Outstanding balance remains $%s.', to_char(v_unpaid_before / 100.0, 'FM9999990.00'));$old$,
    $new$v_fin_summary := CASE WHEN v_invoice_id IS NULL THEN 'The lesson stays in the same billing period.'
      ELSE format('No invoice change. Outstanding balance remains $%s.', to_char(v_unpaid_before / 100.0, 'FM9999990.00')) END;$new$),
  ('compute_scheduling_financial_consequences(uuid,jsonb)',
    $old$v_target timestamp;$old$,
    $new$v_target timestamp;
    v_teacher uuid := (p_proposal->>'proposedTeacherId')::uuid;$new$),
  ('compute_scheduling_financial_consequences(uuid,jsonb)',
    $old$IF v_account IS NULL THEN$old$,
    $new$IF p_proposal ? 'proposedTeacherId' AND (v_teacher IS NULL OR v_kind IS DISTINCT FROM 'reschedule_one_time'
        OR v_scope<>'occurrence' OR v_initiator<>'staff') THEN RAISE invalid_parameter_value; END IF;
    IF v_account IS NULL THEN$new$),
  ('compute_scheduling_financial_consequences(uuid,jsonb)',
    $old$OR v_target=v_lesson.wall_start$old$,
    $new$OR (v_target=v_lesson.wall_start AND (v_teacher IS NULL OR v_teacher=v_lesson.teacher_person_id))$new$),
  ('compute_scheduling_financial_consequences(uuid,jsonb)',
    $old$IF v_targets IS NULL OR v_conflict THEN RAISE EXCEPTION 'Review the proposed lesson times' USING ERRCODE='PT409'; END IF;$old$,
    $new$IF v_targets IS NULL OR v_conflict THEN RAISE EXCEPTION 'Review the proposed lesson times' USING ERRCODE='PT409'; END IF;
      IF v_kind='reschedule_one_time' THEN
        PERFORM public.validate_recurring_calendar_reservations(p_tenant,v_series_id,v_occ_id,v_target,v_teacher);
      END IF;$new$),
  ('compute_scheduling_financial_consequences(uuid,jsonb)',
    $old$a.teacher_person_id=b.teacher_person_id$old$,
    $new$coalesce(v_teacher,a.teacher_person_id)=b.teacher_person_id$new$),
  ('compute_scheduling_financial_consequences(uuid,jsonb)',
    $old$'originalException',v_lesson.is_exception,$old$,
    $new$'originalException',v_lesson.is_exception,
    'originalTeacherId',v_lesson.teacher_person_id,'proposedTeacherId',coalesce(v_teacher,v_lesson.teacher_person_id),$new$),
  ('commit_scheduling_financial_consequences(uuid,uuid,text,uuid,uuid,text,text)',
    $old$SET wall_start = (v_input->>'proposedWallStart')::timestamp, is_exception = true$old$,
    $new$SET wall_start = (v_input->>'proposedWallStart')::timestamp, is_exception = true,
          teacher_person_id = coalesce((v_input->>'proposedTeacherId')::uuid,teacher_person_id)$new$),
  ('reverse_scheduling_financial_consequences(uuid,uuid,text,uuid,uuid,text)',
    $old$SET wall_start = (v_prop.proposed_consequences->>'originalStart')::timestamp$old$,
    $new$SET wall_start = (v_prop.proposed_consequences->>'originalStart')::timestamp,
          teacher_person_id = CASE WHEN v_prop.proposed_consequences ? 'originalTeacherId'
            THEN (v_prop.proposed_consequences->>'originalTeacherId')::uuid ELSE teacher_person_id END$new$),
  ('commit_scheduling_financial_consequences(uuid,uuid,text,uuid,uuid,text,text)',
    'PERFORM public.validate_recurring_calendar_reservations(p_tenant,v_prop.series_id);',
    $new$IF v_prop.change_kind='reschedule_one_time' THEN
      PERFORM public.validate_recurring_calendar_reservations(p_tenant,v_prop.series_id,v_prop.occurrence_id,NULL,NULL);
    ELSE PERFORM public.validate_recurring_calendar_reservations(p_tenant,v_prop.series_id); END IF;$new$),
  ('reverse_scheduling_financial_consequences(uuid,uuid,text,uuid,uuid,text)',
    'PERFORM public.validate_recurring_calendar_reservations(p_tenant,v_prop.series_id);',
    $new$IF v_prop.change_kind='reschedule_one_time' THEN
      PERFORM public.validate_recurring_calendar_reservations(p_tenant,v_prop.series_id,v_prop.occurrence_id,NULL,NULL);
    ELSE PERFORM public.validate_recurring_calendar_reservations(p_tenant,v_prop.series_id); END IF;$new$)
  ) AS edits(fn,needle,replacement) LOOP
    src:=pg_get_functiondef(('public.'||patch.fn)::regprocedure);
    IF length(src)-length(replace(src,patch.needle,''))<>length(patch.needle) THEN
      RAISE EXCEPTION 'Unexpected definition for % at %',patch.fn,patch.needle;
    END IF;
    EXECUTE replace(src,patch.needle,patch.replacement);
  END LOOP;
END;
$migration$;
COMMIT;
