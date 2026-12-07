BEGIN;

-- NOT INSTALLED. Review storage only: no booking permission, validator change,
-- general availability change or production seed. Installation needs approval.
CREATE TABLE IF NOT EXISTS public.operational_pupil_exception_reviews (
  tenant_id uuid NOT NULL REFERENCES public.tenants(id),
  enrollment_id uuid NOT NULL REFERENCES public.enrollments(id),
  revision bigint NOT NULL CHECK (revision >= 0),
  school_revision bigint NOT NULL CHECK (school_revision >= 0),
  approval jsonb NOT NULL,
  PRIMARY KEY (tenant_id,enrollment_id)
);
CREATE TABLE IF NOT EXISTS public.operational_pupil_exception_history (
  tenant_id uuid NOT NULL,
  enrollment_id uuid NOT NULL,
  revision bigint NOT NULL,
  actor_membership_id uuid NOT NULL REFERENCES public.tenant_memberships(id),
  auth_source text NOT NULL CHECK (auth_source IN ('supabase','legacy')),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  before_image jsonb,
  after_image jsonb NOT NULL,
  PRIMARY KEY (tenant_id,enrollment_id,revision),
  FOREIGN KEY (tenant_id,enrollment_id) REFERENCES public.operational_pupil_exception_reviews(tenant_id,enrollment_id)
);
ALTER TABLE public.operational_pupil_exception_reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.operational_pupil_exception_history ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.operational_pupil_exception_reviews,public.operational_pupil_exception_history FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.review_existing_pupil_exception(
  p_tenant uuid,p_actor uuid,p_auth_source text,p_school_revision bigint,
  p_enrollment uuid,p_revision bigint,p_action text,p_slot jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE saved jsonb; old public.operational_pupil_exception_reviews; next_approval jsonb;
  e public.enrollments; pupil public.students; teacher public.people; client public.people;
  next_revision bigint; first_date date; last_date date;
BEGIN
  -- Reuse existing locks/owner checks; acquire private review rows only AFTER
  -- calendar, identities and workspace. Concurrent source edits cannot pass.
  saved:=public.operational_onboarding_gateway(p_tenant,p_actor,p_auth_source,'read');
  IF p_school_revision IS NULL OR p_school_revision<0 OR p_revision IS NULL OR p_revision < -1
    OR p_action IS NULL OR p_action NOT IN ('approve','revoke') OR p_enrollment IS NULL
    THEN RAISE EXCEPTION 'Review action and revisions required'; END IF;
  IF (saved->>'revision')::bigint<>p_school_revision THEN RAISE EXCEPTION 'Stale school settings revision'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.academy_workspaces WHERE tenant_id=p_tenant
    AND state#>'{snapshot,data,demoSchool}'='false'::jsonb) THEN RAISE EXCEPTION 'Saved live school settings required'; END IF;
  SELECT * INTO old FROM public.operational_pupil_exception_reviews
    WHERE tenant_id=p_tenant AND enrollment_id=p_enrollment FOR UPDATE;
  IF coalesce(old.revision,-1)<>p_revision THEN RAISE EXCEPTION 'Stale exception revision'; END IF;
  -- Storage is deliberately pre-provisioning. Binding/revoking an exception
  -- used by a series needs reservation revalidation, not this staging function.
  IF EXISTS(SELECT 1 FROM public.operational_calendar_series WHERE tenant_id=p_tenant AND enrollment_id=p_enrollment)
    THEN RAISE EXCEPTION 'Provisioned exception requires reservation review'; END IF;
  next_revision:=p_revision+1;
  IF p_action='revoke' THEN
    IF old.approval IS NULL OR p_slot IS NOT NULL THEN RAISE EXCEPTION 'Existing review and null slot required'; END IF;
    next_approval:=old.approval||jsonb_build_object('revoked',true,'revision',next_revision,'approved_by_membership_id',p_actor);
  ELSE
    IF p_slot IS NULL OR jsonb_typeof(p_slot) IS DISTINCT FROM 'object' OR octet_length(p_slot::text)>10000 THEN RAISE EXCEPTION 'Invalid reviewed slot'; END IF;
    IF (SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(p_slot) k) IS DISTINCT FROM
      ARRAY['duration_minutes','effective_from','lesson_time','location_id','reason','room_id','service_id','source_client_id','source_staff_id','source_subscription_id','student_id','teacher_person_id','through_date','timezone','weekday']::text[]
      OR EXISTS(SELECT 1 FROM jsonb_each(p_slot) x WHERE jsonb_typeof(x.value) IS DISTINCT FROM CASE WHEN x.key IN ('duration_minutes','weekday') THEN 'number' ELSE 'string' END)
      THEN RAISE EXCEPTION 'Invalid reviewed slot fields'; END IF;
    IF EXISTS(SELECT 1 FROM jsonb_each_text(p_slot) x WHERE x.key NOT IN ('duration_minutes','weekday') AND (x.value<>trim(x.value) OR length(x.value)=0))
      OR EXISTS(SELECT 1 FROM unnest(ARRAY['service_id','location_id','room_id','source_client_id','source_staff_id','source_subscription_id']) k WHERE length(p_slot->>k)>200)
      OR length(p_slot->>'reason')>2000 OR length(p_slot->>'timezone')>100
      OR p_slot->>'weekday' !~ '^[0-6]$' OR p_slot->>'duration_minutes' !~ '^[0-9]{1,3}$'
      OR (p_slot->>'duration_minutes')::int NOT BETWEEN 1 AND 720
      OR p_slot->>'lesson_time' !~ '^([01][0-9]|2[0-3]):[0-5][0-9]:00$'
      OR p_slot->>'effective_from' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
      OR p_slot->>'through_date' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
      THEN RAISE EXCEPTION 'Invalid reviewed slot values'; END IF;
    first_date:=(p_slot->>'effective_from')::date; last_date:=(p_slot->>'through_date')::date;
    IF last_date<first_date OR last_date>first_date+366
      OR extract(epoch FROM (p_slot->>'lesson_time')::time)/60+(p_slot->>'duration_minutes')::int>=1440
      OR NOT EXISTS(SELECT 1 FROM pg_catalog.pg_timezone_names WHERE name=p_slot->>'timezone')
      OR p_slot->>'timezone' IS DISTINCT FROM saved#>>'{setup,school,0,values,timezone}'
      THEN RAISE EXCEPTION 'Bounded same-day school slot required'; END IF;
    SELECT * INTO e FROM public.enrollments WHERE tenant_id=p_tenant AND id=p_enrollment;
    IF e.id IS NULL OR e.status IS DISTINCT FROM 'active' OR e.custom_fields->>'status' IS DISTINCT FROM 'active'
      OR to_jsonb(e)->>'service_type' IS DISTINCT FROM 'private'
      OR coalesce(e.custom_fields->>'lesson_format','private')<>'private'
      OR coalesce(e.custom_fields->>'format','private')<>'private'
      OR lower(concat_ws(' ',to_jsonb(e)->>'plan_name',e.custom_fields->>'plan_name',to_jsonb(e)->>'session_name',e.custom_fields->>'session_name',e.custom_fields->>'service_type',e.custom_fields->>'instrument')) ~ '(rehears|room rental|room booking|studio rental|studio booking|booking|band|group|semi.private)'
      THEN RAISE EXCEPTION 'Active existing private source enrollment required'; END IF;
    SELECT * INTO pupil FROM public.students WHERE tenant_id=p_tenant AND id=e.student_id AND id=(p_slot->>'student_id')::uuid;
    SELECT * INTO client FROM public.people WHERE tenant_id=p_tenant AND id=pupil.person_id;
    SELECT * INTO teacher FROM public.people WHERE tenant_id=p_tenant AND id=(p_slot->>'teacher_person_id')::uuid;
    IF pupil.id IS NULL OR client.id IS NULL OR teacher.id IS NULL
      OR to_jsonb(e)->>'instructor_person_id' IS DISTINCT FROM teacher.id::text
      OR client.custom_fields->>'external_id' IS DISTINCT FROM p_slot->>'source_client_id'
      OR teacher.custom_fields->>'external_id' IS DISTINCT FROM p_slot->>'source_staff_id'
      OR e.custom_fields->>'subscription_id' IS DISTINCT FROM p_slot->>'source_subscription_id'
      OR e.custom_fields->>'source_client_id' IS DISTINCT FROM p_slot->>'source_client_id'
      OR e.custom_fields->>'source_staff_id' IS DISTINCT FROM p_slot->>'source_staff_id'
      OR lower(coalesce(teacher.custom_fields->>'staff_status','active')) IN ('sunset','inactive','ended','archived')
      OR (SELECT count(*) FROM public.instructors WHERE tenant_id=p_tenant AND person_id=teacher.id)<>1
      OR (SELECT count(*) FROM public.enrollments WHERE tenant_id=p_tenant AND custom_fields->>'subscription_id'=p_slot->>'source_subscription_id')<>1
      OR (SELECT count(*) FROM public.people WHERE tenant_id=p_tenant AND custom_fields->>'external_id'=p_slot->>'source_client_id')<>1
      OR (SELECT count(*) FROM public.people WHERE tenant_id=p_tenant AND custom_fields->>'external_id'=p_slot->>'source_staff_id')<>1
      THEN RAISE EXCEPTION 'Exact source identities require review'; END IF;
    next_approval:=p_slot||jsonb_build_object('version',1,'tenant_id',p_tenant,'enrollment_id',p_enrollment,
      'revision',next_revision,'approved_by_membership_id',p_actor,'revoked',false);
  END IF;
  INSERT INTO public.operational_pupil_exception_reviews VALUES(p_tenant,p_enrollment,next_revision,p_school_revision,next_approval)
    ON CONFLICT(tenant_id,enrollment_id) DO UPDATE SET revision=excluded.revision,school_revision=excluded.school_revision,approval=excluded.approval;
  INSERT INTO public.operational_pupil_exception_history(tenant_id,enrollment_id,revision,actor_membership_id,auth_source,before_image,after_image)
    VALUES(p_tenant,p_enrollment,next_revision,p_actor,p_auth_source,to_jsonb(old),
      jsonb_build_object('approval',next_approval,'school_revision',p_school_revision));
  RETURN jsonb_build_object('approval',next_approval,'school_revision',p_school_revision);
END;
$$;
REVOKE ALL ON FUNCTION public.review_existing_pupil_exception(uuid,uuid,text,bigint,uuid,bigint,text,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.review_existing_pupil_exception(uuid,uuid,text,bigint,uuid,bigint,text,jsonb) TO service_role;
COMMIT;