BEGIN;

-- UNAPPLIED. Private reviewed lifecycle reconciliation only. No browser/RPC
-- grants, new UI, messages, or guessed export date fields. The trusted importer
-- must still authenticate/normalize its source before calling this operation.
CREATE TABLE IF NOT EXISTS public.operational_calendar_lifecycle_reconciliations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  enrollment_id uuid NOT NULL,
  lifecycle_revision bigint NOT NULL,
  actor_membership_id uuid NOT NULL REFERENCES public.tenant_memberships(id),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  before_image jsonb NOT NULL,
  after_image jsonb NOT NULL,
  FOREIGN KEY(tenant_id,enrollment_id) REFERENCES public.operational_enrollment_lifecycles(tenant_id,enrollment_id),
  UNIQUE(enrollment_id,lifecycle_revision)
);
ALTER TABLE public.operational_calendar_lifecycle_reconciliations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.operational_calendar_lifecycle_reconciliations FROM PUBLIC,anon,authenticated,service_role;

-- Replace the staging blanket refusal with an invariant: the reconciler must
-- FIRST release invalid reservations and update recurrence end metadata. Ordinary
-- lifecycle updates cannot leave any invalid confirmed lesson behind.
DO $$
DECLARE definition text; needle text;
BEGIN
  definition:=pg_get_functiondef('public.validate_operational_enrollment_lifecycle()'::regprocedure);
  needle:=E'    IF EXISTS(SELECT 1 FROM public.operational_calendar_recurrences r\n      JOIN public.operational_calendar_series s ON s.id=r.series_id\n      WHERE s.tenant_id=OLD.tenant_id AND s.enrollment_id=OLD.enrollment_id)\n      THEN RAISE EXCEPTION ''Ongoing lifecycle reconciliation required''; END IF;';
  IF (length(definition)-length(replace(definition,needle,'')))/length(needle)<>1
    THEN RAISE EXCEPTION 'Unexpected lifecycle reconciliation boundary'; END IF;
  EXECUTE replace(definition,needle,E'    IF EXISTS(SELECT 1 FROM public.operational_calendar_recurrences r\n      JOIN public.operational_calendar_series s ON s.id=r.series_id\n      WHERE s.tenant_id=OLD.tenant_id AND s.enrollment_id=OLD.enrollment_id\n      AND (r.ends_on IS DISTINCT FROM NEW.ends_on OR s.timezone IS DISTINCT FROM NEW.timezone OR NEW.starts_on IS DISTINCT FROM OLD.starts_on))\n      OR EXISTS(SELECT 1 FROM public.operational_calendar_series s\n        JOIN public.operational_calendar_occurrences o ON o.series_id=s.id\n        WHERE s.tenant_id=NEW.tenant_id AND s.enrollment_id=NEW.enrollment_id AND o.status=''confirmed''\n        AND (o.original_date<NEW.starts_on OR o.wall_start::date<NEW.starts_on\n          OR (NEW.ends_on IS NOT NULL AND (o.original_date>NEW.ends_on OR o.wall_start::date>NEW.ends_on))\n          OR NEW.holds && tsmultirange(tsrange(o.wall_start,o.wall_start+o.duration_minutes*interval ''1 minute'',''[)''))))\n      THEN RAISE EXCEPTION ''Ongoing lifecycle reconciliation required''; END IF;');
END;
$$;

CREATE OR REPLACE FUNCTION public.reconcile_calendar_enrollment_lifecycle(
  p_tenant uuid,p_actor uuid,p_enrollment uuid,p_revision bigint,
  p_source_sha256 text,p_ends_on date,p_holds tsmultirange)
RETURNS jsonb LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
DECLARE l public.operational_enrollment_lifecycles; e public.enrollments;
  s public.operational_calendar_series; seg public.operational_calendar_segments;
  before_state jsonb; after_state jsonb; school jsonb; today date;
  cutoff timestamp; d timestamp; wall timestamp; ending timestamp;
  released integer:=0; added integer:=0; n integer; reconciliation uuid;
BEGIN
  -- Same lock order as initial save, background generation and corrections.
  school:=public.operational_onboarding_gateway(p_tenant,p_actor,'supabase','read');
  LOCK TABLE public.operational_resource_bindings IN SHARE MODE;
  LOCK TABLE public.operational_enrollment_lifecycles IN SHARE ROW EXCLUSIVE MODE;
  SELECT * INTO l FROM public.operational_enrollment_lifecycles
    WHERE tenant_id=p_tenant AND enrollment_id=p_enrollment FOR UPDATE;
  SELECT * INTO e FROM public.enrollments WHERE tenant_id=p_tenant AND id=p_enrollment;
  IF l.enrollment_id IS NULL OR e.id IS NULL OR p_revision IS NULL OR p_revision<>l.revision
    THEN RAISE EXCEPTION 'Stale lifecycle revision or identity'; END IF;
  IF e.status IS DISTINCT FROM 'active' OR e.custom_fields->>'status' IS DISTINCT FROM 'active'
    OR l.enrollment_sha256 IS DISTINCT FROM encode(sha256(convert_to(to_jsonb(e)::text,'UTF8')),'hex')
    OR l.timezone IS DISTINCT FROM school#>>'{setup,school,0,values,timezone}'
    OR p_source_sha256 IS NULL OR p_source_sha256 !~ '^[a-f0-9]{64}$' OR p_holds IS NULL
    OR (p_ends_on IS NOT NULL AND (NOT isfinite(p_ends_on) OR p_ends_on<l.starts_on))
    OR EXISTS(SELECT 1 FROM unnest(p_holds) h WHERE lower_inf(h) OR upper_inf(h)
      OR NOT isfinite(lower(h)) OR NOT isfinite(upper(h)) OR NOT lower_inc(h) OR upper_inc(h)
      OR date_trunc('minute',lower(h))<>lower(h) OR date_trunc('minute',upper(h))<>upper(h))
    THEN RAISE EXCEPTION 'Reviewed normalized lifecycle required'; END IF;
  -- Do not re-certify a changed source identity or teacher through a hold/end edit.
  FOR s IN SELECT * FROM public.operational_calendar_series
    WHERE tenant_id=p_tenant AND enrollment_id=p_enrollment ORDER BY id
  LOOP
    IF NOT EXISTS(SELECT 1 FROM public.operational_calendar_recurrences WHERE tenant_id=p_tenant AND series_id=s.id)
      OR s.source_subscription_id IS DISTINCT FROM e.custom_fields->>'subscription_id'
      OR s.source_client_id IS DISTINCT FROM e.custom_fields->>'source_client_id'
      OR s.source_staff_id IS DISTINCT FROM e.custom_fields->>'source_staff_id'
      OR s.student_id IS DISTINCT FROM e.student_id OR s.timezone IS DISTINCT FROM l.timezone
      OR NOT EXISTS(SELECT 1 FROM public.students st JOIN public.people p ON p.id=st.person_id AND p.tenant_id=st.tenant_id
        WHERE st.tenant_id=p_tenant AND st.id=e.student_id AND p.custom_fields->>'external_id'=s.source_client_id)
      OR NOT EXISTS(SELECT 1 FROM public.people p WHERE p.tenant_id=p_tenant AND p.id=e.instructor_person_id
        AND p.custom_fields->>'external_id'=s.source_staff_id)
      OR (SELECT count(*) FROM public.enrollments WHERE tenant_id=p_tenant AND custom_fields->>'subscription_id'=s.source_subscription_id)<>1
      OR (SELECT count(*) FROM public.people WHERE tenant_id=p_tenant AND custom_fields->>'external_id'=s.source_client_id)<>1
      THEN RAISE EXCEPTION 'Lifecycle source ownership requires review'; END IF;
  END LOOP;
  IF l.ends_on IS NOT DISTINCT FROM p_ends_on AND l.holds=p_holds AND l.source_sha256=p_source_sha256
    AND l.enrollment_sha256=encode(sha256(convert_to(to_jsonb(e)::text,'UTF8')),'hex') THEN
    RETURN jsonb_build_object('status','unchanged','revision',l.revision,'released',0,'added',0);
  END IF;
  cutoff:=clock_timestamp() AT TIME ZONE l.timezone; today:=cutoff::date;
  -- Historical attendance is not silently rewritten by a late source import.
  IF EXISTS(SELECT 1 FROM public.operational_calendar_occurrences o
    JOIN public.operational_calendar_series cs ON cs.id=o.series_id
    WHERE cs.tenant_id=p_tenant AND cs.enrollment_id=p_enrollment AND o.status='confirmed' AND o.wall_start<cutoff
      AND ((p_ends_on IS NOT NULL AND (o.original_date>p_ends_on OR o.wall_start::date>p_ends_on))
        OR p_holds && tsmultirange(tsrange(o.wall_start,o.wall_start+o.duration_minutes*interval '1 minute','[)'))))
    THEN RAISE EXCEPTION 'Historical lifecycle change requires review'; END IF;
  SELECT jsonb_build_object('lifecycle',to_jsonb(l),'schedules',coalesce(jsonb_agg(public.operational_calendar_image(cs.id) ORDER BY cs.id),'[]'::jsonb))
    INTO before_state FROM public.operational_calendar_series cs WHERE cs.tenant_id=p_tenant AND cs.enrollment_id=p_enrollment;
  UPDATE public.operational_calendar_occurrences o SET status='cancelled'
    FROM public.operational_calendar_series cs WHERE cs.id=o.series_id AND cs.tenant_id=p_tenant AND cs.enrollment_id=p_enrollment
    AND o.status='confirmed' AND o.wall_start>=cutoff
    AND ((p_ends_on IS NOT NULL AND (o.original_date>p_ends_on OR o.wall_start::date>p_ends_on))
      OR p_holds && tsmultirange(tsrange(o.wall_start,o.wall_start+o.duration_minutes*interval '1 minute','[)')));
  GET DIAGNOSTICS released=ROW_COUNT;
  UPDATE public.operational_calendar_recurrences r SET ends_on=p_ends_on,revision=r.revision+1,
    generation_status='ready',blocked_reason=NULL,updated_by_membership_id=p_actor
    FROM public.operational_calendar_series cs WHERE cs.id=r.series_id AND cs.tenant_id=p_tenant AND cs.enrollment_id=p_enrollment;
  UPDATE public.operational_enrollment_lifecycles SET revision=revision+1,source_sha256=p_source_sha256,
    enrollment_sha256=encode(sha256(convert_to(to_jsonb(e)::text,'UTF8')),'hex'),ends_on=p_ends_on,holds=p_holds,reviewed_by=p_actor
    WHERE tenant_id=p_tenant AND enrollment_id=p_enrollment;
  FOR s IN SELECT * FROM public.operational_calendar_series WHERE tenant_id=p_tenant AND enrollment_id=p_enrollment ORDER BY id
  LOOP
    -- Fill dates previously omitted by holds, but never restore a cancelled or
    -- moved occurrence. Their original-date identities are permanent tombstones.
    FOR d IN SELECT x FROM generate_series(greatest(today,s.starts_on)::timestamp,
      least(s.through_date,coalesce(p_ends_on,s.through_date))::timestamp,interval '1 day') x
    LOOP
      SELECT * INTO seg FROM public.operational_calendar_segments WHERE series_id=s.id AND effective_from<=d::date
        ORDER BY effective_from DESC LIMIT 1;
      IF seg.series_id IS NULL THEN RAISE EXCEPTION 'Recurrence segment required'; END IF;
      IF extract(dow FROM d)::int<>seg.weekday THEN CONTINUE; END IF;
      wall:=d::date+seg.lesson_time; ending:=wall+seg.duration_minutes*interval '1 minute';
      IF wall<cutoff OR (s.cancel_from IS NOT NULL AND ending>s.cancel_from)
        OR p_holds && tsmultirange(tsrange(wall,ending,'[)'))
        OR EXISTS(SELECT 1 FROM public.operational_calendar_occurrences WHERE series_id=s.id AND original_date=d::date)
        THEN CONTINUE; END IF;
      INSERT INTO public.operational_calendar_occurrences(tenant_id,series_id,original_date,wall_start,duration_minutes,teacher_person_id,location,room)
        VALUES(p_tenant,s.id,d::date,wall,seg.duration_minutes,seg.teacher_person_id,seg.location,seg.room);
      GET DIAGNOSTICS n=ROW_COUNT; added:=added+n;
    END LOOP;
    PERFORM public.validate_recurring_calendar_reservations(p_tenant,s.id);
    UPDATE public.operational_calendar_series SET revision=revision+1 WHERE id=s.id;
  END LOOP;
  SELECT jsonb_build_object('lifecycle',(SELECT to_jsonb(x) FROM public.operational_enrollment_lifecycles x WHERE x.enrollment_id=p_enrollment),
    'schedules',coalesce(jsonb_agg(public.operational_calendar_image(cs.id) ORDER BY cs.id),'[]'::jsonb))
    INTO after_state FROM public.operational_calendar_series cs WHERE cs.tenant_id=p_tenant AND cs.enrollment_id=p_enrollment;
  INSERT INTO public.operational_calendar_lifecycle_reconciliations(tenant_id,enrollment_id,lifecycle_revision,actor_membership_id,before_image,after_image)
    VALUES(p_tenant,p_enrollment,l.revision+1,p_actor,before_state,after_state) RETURNING id INTO reconciliation;
  RETURN jsonb_build_object('status','reconciled','revision',l.revision+1,'released',released,'added',added,'reconciliation_id',reconciliation);
END;
$$;
REVOKE ALL ON FUNCTION public.reconcile_calendar_enrollment_lifecycle(uuid,uuid,uuid,bigint,text,date,tsmultirange)
  FROM PUBLIC,anon,authenticated,service_role;
COMMIT;