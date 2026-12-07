BEGIN;

-- UNAPPLIED. Recurrence is restricted to normal availability. Legacy bounded
-- exception tooling is not changed or used by this writer. Only the fixed-scope
-- batch scheduler below has a service-role grant, not the per-series writer.
DO $$
DECLARE definition text; needle text;
BEGIN
  definition:=pg_get_functiondef('public.validate_operational_reservations_before_admin(uuid,uuid)'::regprocedure);
  needle:='AND (overrides<>0 OR NOT public.matches_bound_pupil_review(p_tenant,p_series,o.id,service,binding.location_id,binding.room_id)) ';
  IF (length(definition)-length(replace(definition,needle,'')))/length(needle)<>1
    THEN RAISE EXCEPTION 'Unexpected recurring availability boundary'; END IF;
  definition:=replace(definition,'public.validate_operational_reservations_before_admin(', 'public.validate_recurring_calendar_hours(');
  EXECUTE replace(definition,needle,'');
END;
$$;

CREATE OR REPLACE FUNCTION public.validate_recurring_calendar_reservations(p_tenant uuid,p_series uuid)
RETURNS void LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
DECLARE s public.operational_calendar_series; o public.operational_calendar_occurrences;
  setup jsonb; policy jsonb; item jsonb; teacher jsonb; ending timestamp;
BEGIN
  PERFORM public.validate_recurring_calendar_hours(p_tenant,p_series);
  PERFORM public.validate_operational_admin(p_tenant);
  SELECT * INTO s FROM public.operational_calendar_series WHERE tenant_id=p_tenant AND id=p_series;
  SELECT state->'setup' INTO setup FROM public.academy_workspaces WHERE tenant_id=p_tenant;
  policy:=(setup#>>'{calendarPolicy,0,values,policy}')::jsonb;
  SELECT x INTO item FROM jsonb_array_elements(policy->'series') x WHERE x->>'series_id'=p_series::text;
  FOR o IN SELECT * FROM public.operational_calendar_occurrences WHERE tenant_id=p_tenant AND series_id=p_series AND status='confirmed'
  LOOP
    SELECT x INTO teacher FROM jsonb_array_elements(setup->'teachers') x WHERE x->>'id'=o.teacher_person_id::text;
    IF NOT (coalesce(nullif(teacher#>>'{values,serviceIds}',''),'[]')::jsonb ? (item->>'service_id'))
      OR (SELECT count(*) FROM public.instructors i JOIN public.people p ON p.id=i.person_id AND p.tenant_id=i.tenant_id
        WHERE i.tenant_id=p_tenant AND p.id=o.teacher_person_id
        AND lower(coalesce(p.custom_fields->>'staff_status','active')) NOT IN ('sunset','inactive','ended','archived'))<>1
      THEN RAISE EXCEPTION 'Reviewed teaching qualification required'; END IF;
    ending:=o.wall_start+o.duration_minutes*interval '1 minute';
    IF public.operational_calendar_unique_instant(ending,s.timezone)-public.operational_calendar_unique_instant(o.wall_start,s.timezone)
      <>o.duration_minutes*interval '1 minute' THEN RAISE EXCEPTION 'Lesson crosses timezone transition'; END IF;
  END LOOP;
  IF EXISTS(SELECT 1 FROM public.operational_calendar_series WHERE tenant_id=p_tenant AND timezone<>s.timezone)
    THEN RAISE EXCEPTION 'Mixed school timezones require review'; END IF;
  IF EXISTS(SELECT 1 FROM public.operational_calendar_occurrences a
    JOIN public.operational_calendar_occurrences b ON a.id<>b.id AND a.tenant_id=b.tenant_id
    JOIN public.operational_calendar_series bs ON bs.id=b.series_id
    WHERE a.series_id=p_series AND a.status='confirmed' AND b.status='confirmed'
      AND (a.teacher_person_id=b.teacher_person_id OR (a.location=b.location AND a.room=b.room) OR s.student_id=bs.student_id)
      AND tsrange(a.wall_start,a.wall_start+a.duration_minutes*interval '1 minute','[)') &&
        tsrange(b.wall_start,b.wall_start+b.duration_minutes*interval '1 minute','[)'))
    THEN RAISE EXCEPTION 'Calendar resource overlap'; END IF;
END;
$$;

-- Validate in the existing save's rollback boundary, including preview. The
-- legacy bounded writer is untouched. No recurring approval can be requested.
DO $$
DECLARE definition text; needle text;
BEGIN
  definition:=pg_get_functiondef('public.save_initial_calendar_recurrence(uuid,uuid,text,uuid,text,jsonb,boolean,text)'::regprocedure);
  needle:='  saved:=public.operational_onboarding_gateway(p_tenant,p_actor,p_auth_source,''read'');';
  IF (length(definition)-length(replace(definition,needle,'')))/length(needle)<>1
    THEN RAISE EXCEPTION 'Unexpected initial recurrence authorization boundary'; END IF;
  definition:=replace(definition,needle,E'  IF p_preserve_time IS DISTINCT FROM false THEN RAISE EXCEPTION ''Recurring lessons require normal availability''; END IF;\n'||needle);
  needle:='    INSERT INTO public.operational_calendar_recurrences(';
  IF (length(definition)-length(replace(definition,needle,'')))/length(needle)<>1
    THEN RAISE EXCEPTION 'Unexpected initial recurrence insertion boundary'; END IF;
  EXECUTE replace(definition,needle,E'    PERFORM public.validate_recurring_calendar_reservations(p_tenant,(p_proposal->>''series_id'')::uuid);\n'||needle);
END;
$$;

-- Finite initial bookings remain limited by the original provisioning parser.
-- Only series WITH explicit recurrence intent may grow beyond the old year cap.
DO $$
DECLARE constraint_name text;
BEGIN
  SELECT conname INTO STRICT constraint_name FROM pg_constraint
    WHERE conrelid='public.operational_calendar_series'::regclass AND contype='c'
      AND pg_get_constraintdef(oid) LIKE '%through_date <= (starts_on + 366)%';
  EXECUTE format('ALTER TABLE public.operational_calendar_series DROP CONSTRAINT %I',constraint_name);
END;
$$;
ALTER TABLE public.operational_calendar_series ADD CHECK (through_date>=starts_on);
-- Deferred checks fire after a SECURITY DEFINER gateway has returned, under the
-- runtime role. Give only this fixed-search-path invariant checker owner rights,
-- never table access to the runtime role. It returns no private data.
ALTER FUNCTION public.check_calendar_recurrence_coverage() SECURITY DEFINER;
CREATE OR REPLACE FUNCTION public.check_calendar_bounded_coverage()
RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN
  IF NEW.through_date>NEW.starts_on+366 AND NOT EXISTS(
    SELECT 1 FROM public.operational_calendar_recurrences WHERE tenant_id=NEW.tenant_id AND series_id=NEW.id)
    THEN RAISE EXCEPTION 'Bounded schedule exceeds initial horizon'; END IF;
  RETURN NEW;
END;
$$;
CREATE OR REPLACE TRIGGER operational_calendar_bounded_coverage BEFORE INSERT OR UPDATE ON public.operational_calendar_series
  FOR EACH ROW EXECUTE FUNCTION public.check_calendar_bounded_coverage();

-- Private per-series runner. The scheduler/automation authorization is separate;
-- no service-role grant or end-user extension control is introduced here.
CREATE OR REPLACE FUNCTION public.materialize_calendar_recurrence(p_tenant uuid,p_series uuid,p_through date)
RETURNS jsonb LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
DECLARE s public.operational_calendar_series; r public.operational_calendar_recurrences;
  l public.operational_enrollment_lifecycles; seg public.operational_calendar_segments;
  actor uuid; person uuid; saved jsonb; proposal jsonb; evidence jsonb;
  target date; d timestamp; wall timestamp; ending timestamp; count_added integer:=0;
  reason text:='identity'; error_message text;
BEGIN
  IF current_setting('transaction_isolation')<>'read committed' THEN RAISE EXCEPTION 'Recurrence requires read committed isolation'; END IF;
  LOCK TABLE public.operational_calendar_series,public.operational_calendar_segments,
    public.operational_calendar_occurrences,public.operational_calendar_changes IN SHARE ROW EXCLUSIVE MODE;
  LOCK TABLE public.tenant_memberships,public.roles,public.enrollments,public.students,public.people,public.instructors IN SHARE MODE;
  LOCK TABLE public.academy_workspaces IN SHARE ROW EXCLUSIVE MODE;
  LOCK TABLE public.operational_resource_bindings,public.operational_enrollment_lifecycles IN SHARE MODE;
  SELECT * INTO s FROM public.operational_calendar_series WHERE tenant_id=p_tenant AND id=p_series FOR UPDATE;
  SELECT * INTO r FROM public.operational_calendar_recurrences WHERE tenant_id=p_tenant AND series_id=p_series FOR UPDATE;
  IF s.id IS NULL OR r.series_id IS NULL THEN RAISE EXCEPTION 'Explicit recurrence required'; END IF;
  IF p_through IS NULL OR NOT isfinite(p_through) OR p_through>r.materialized_through+366
    THEN RAISE EXCEPTION 'Bounded rolling window required'; END IF;
  target:=least(p_through,coalesce(r.ends_on,p_through),coalesce(s.cancel_from::date,p_through));
  IF target<=r.materialized_through THEN
    RETURN jsonb_build_object('status','unchanged','added',0,'materialized_through',r.materialized_through);
  END IF;
  -- Until a separately authorized automation identity exists, retain the
  -- originating owner authority and fail closed if it is no longer valid.
  actor:=r.created_by_membership_id;
  BEGIN
    saved:=public.operational_onboarding_gateway(p_tenant,actor,'supabase','read');
    SELECT st.person_id INTO person FROM public.students st WHERE st.tenant_id=p_tenant AND st.id=s.student_id;
    SELECT p.proposal INTO proposal FROM public.operational_calendar_provisions p WHERE p.tenant_id=p_tenant AND p.series_id=p_series;
    reason:='lifecycle';
    evidence:=public.read_initial_recurrence_evidence(p_tenant,actor,'supabase',person,proposal);
    SELECT * INTO l FROM public.operational_enrollment_lifecycles WHERE tenant_id=p_tenant AND enrollment_id=s.enrollment_id;
    IF l.ends_on IS DISTINCT FROM r.ends_on OR s.source_subscription_id IS DISTINCT FROM evidence->>'source_subscription_id'
      OR s.source_client_id IS DISTINCT FROM evidence->>'source_client_id' OR s.source_staff_id IS DISTINCT FROM evidence->>'source_staff_id'
      THEN RAISE EXCEPTION 'Lifecycle reconciliation required'; END IF;
    FOR d IN SELECT x FROM generate_series((r.materialized_through+1)::timestamp,target::timestamp,interval '1 day') x
    LOOP
      SELECT * INTO seg FROM public.operational_calendar_segments WHERE series_id=p_series AND effective_from<=d::date
        ORDER BY effective_from DESC LIMIT 1;
      IF seg.series_id IS NULL THEN RAISE EXCEPTION 'Recurrence segment required'; END IF;
      IF extract(dow FROM d)::integer<>seg.weekday THEN CONTINUE; END IF;
      wall:=d::date+seg.lesson_time; ending:=wall+seg.duration_minutes*interval '1 minute';
      IF (s.cancel_from IS NOT NULL AND ending>s.cancel_from)
        OR NOT public.initial_calendar_date_eligible(p_tenant,s.enrollment_id,wall,seg.duration_minutes)
        OR EXISTS(SELECT 1 FROM public.operational_calendar_occurrences WHERE series_id=p_series AND original_date=d::date)
        THEN CONTINUE; END IF;
      INSERT INTO public.operational_calendar_occurrences(tenant_id,series_id,original_date,wall_start,duration_minutes,teacher_person_id,location,room)
        VALUES(p_tenant,p_series,d::date,wall,seg.duration_minutes,seg.teacher_person_id,seg.location,seg.room);
      count_added:=count_added+1;
    END LOOP;
    reason:='recovery';
    PERFORM public.validate_recurring_calendar_reservations(p_tenant,p_series);
    UPDATE public.operational_calendar_series SET through_date=target,revision=revision+1 WHERE id=p_series;
    UPDATE public.operational_calendar_recurrences SET materialized_through=target,revision=revision+1,
      generation_status='ready',blocked_reason=NULL,updated_by_membership_id=actor WHERE series_id=p_series;
  EXCEPTION WHEN SQLSTATE 'P0001' THEN
    GET STACKED DIAGNOSTICS error_message=MESSAGE_TEXT;
    -- All inserts/coverage changes above roll back before storing a safe status.
    reason:=CASE error_message
      WHEN 'Outside teacher availability' THEN 'availability' WHEN 'Teacher time off' THEN 'availability'
      WHEN 'Calendar resource overlap' THEN 'conflict' WHEN 'External reservation conflict' THEN 'conflict'
      WHEN 'Room capacity exceeded (all occupants including staff)' THEN 'capacity'
      WHEN 'Existing commitments must be reviewed through the booking horizon' THEN 'commitment_coverage'
      WHEN 'Reviewed teaching qualification required' THEN 'qualification'
      WHEN 'Ambiguous or nonexistent calendar wall time' THEN 'timezone'
      WHEN 'Lesson crosses timezone transition' THEN 'timezone'
      WHEN 'Calendar occurrence crosses timezone transition' THEN 'timezone' ELSE reason END;
    UPDATE public.operational_calendar_recurrences SET revision=revision+1,generation_status='blocked',blocked_reason=reason,
      updated_by_membership_id=actor WHERE series_id=p_series
      AND (generation_status IS DISTINCT FROM 'blocked' OR blocked_reason IS DISTINCT FROM reason);
    RETURN jsonb_build_object('status','blocked','reason',reason,'added',0,'materialized_through',r.materialized_through);
  END;
  RETURN jsonb_build_object('status','ready','added',count_added,'materialized_through',target);
END;
$$;
REVOKE ALL ON FUNCTION public.validate_recurring_calendar_hours(uuid,uuid),
  public.validate_recurring_calendar_reservations(uuid,uuid),public.check_calendar_bounded_coverage(),
  public.materialize_calendar_recurrence(uuid,uuid,date) FROM PUBLIC,anon,authenticated,service_role;

-- Separate attempt metadata rotates blocked series without inventing lifecycle
-- revisions or exposing source data. No direct runtime table access.
CREATE TABLE IF NOT EXISTS public.operational_calendar_generation_attempts (
  tenant_id uuid NOT NULL,
  series_id uuid PRIMARY KEY,
  attempted_at timestamptz NOT NULL,
  status text NOT NULL CHECK (status IN ('ready','blocked','unchanged','failed')),
  FOREIGN KEY(tenant_id,series_id) REFERENCES public.operational_calendar_recurrences(tenant_id,series_id)
);
ALTER TABLE public.operational_calendar_generation_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.operational_calendar_generation_attempts FROM PUBLIC,anon,authenticated,service_role;

-- Scheduler cannot supply arbitrary dates, resources, people or override hours.
-- Generate 12 school-local weeks ahead, at most one year per catch-up attempt.
CREATE OR REPLACE FUNCTION public.run_calendar_recurrence_generation(p_limit integer DEFAULT 10)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE item record; result jsonb; target date; attempted integer:=0;
  ready integer:=0; blocked integer:=0; failed integer:=0;
BEGIN
  IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 20 THEN RAISE EXCEPTION 'Invalid generation batch'; END IF;
  -- All calendar writers share canonical locks. A concurrent worker skips the
  -- batch rather than retaining row locks in reverse order or duplicating work.
  IF NOT pg_try_advisory_xact_lock(270022,1) THEN RETURN jsonb_build_object('busy',true,'attempted',0,'ready',0,'blocked',0,'failed',0); END IF;
  FOR item IN SELECT r.tenant_id,r.series_id,r.materialized_through,s.timezone,r.ends_on,s.cancel_from
    FROM public.operational_calendar_recurrences r JOIN public.operational_calendar_series s ON s.id=r.series_id
    LEFT JOIN public.operational_calendar_generation_attempts a ON a.series_id=r.series_id
    WHERE r.materialized_through<least((clock_timestamp() AT TIME ZONE s.timezone)::date+84,
      coalesce(r.ends_on,'infinity'::date),coalesce(s.cancel_from::date,'infinity'::date))
    ORDER BY a.attempted_at NULLS FIRST,r.materialized_through,r.series_id LIMIT p_limit
  LOOP
    target:=least((clock_timestamp() AT TIME ZONE item.timezone)::date+84,item.materialized_through+366);
    attempted:=attempted+1;
    BEGIN
      result:=public.materialize_calendar_recurrence(item.tenant_id,item.series_id,target);
    EXCEPTION WHEN OTHERS THEN
      -- Individual transaction sub-boundary rolls back unexpected failures too.
      -- Never put SQL errors or source details in a scheduler response or table.
      result:=jsonb_build_object('status','failed');
    END;
    INSERT INTO public.operational_calendar_generation_attempts VALUES(item.tenant_id,item.series_id,clock_timestamp(),result->>'status')
      ON CONFLICT(series_id) DO UPDATE SET attempted_at=excluded.attempted_at,status=excluded.status;
    IF result->>'status'='ready' THEN ready:=ready+1;
    ELSIF result->>'status'='blocked' THEN blocked:=blocked+1;
    ELSIF result->>'status'='failed' THEN failed:=failed+1; END IF;
  END LOOP;
  RETURN jsonb_build_object('busy',false,'attempted',attempted,'ready',ready,'blocked',blocked,'failed',failed);
END;
$$;
REVOKE ALL ON FUNCTION public.run_calendar_recurrence_generation(integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.run_calendar_recurrence_generation(integer) TO service_role;
COMMIT;