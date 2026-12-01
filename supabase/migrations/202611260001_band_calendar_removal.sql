BEGIN;

-- Local, unapplied prerequisite. Membership and enrollment removal share one
-- transaction; the service supplies targets resolved by currentBandEnrollments.
CREATE FUNCTION public.remove_band_member_with_calendar(
  p_tenant uuid, p_actor uuid, p_auth_source text, p_person uuid, p_band text,
  p_action text, p_fingerprint text DEFAULT NULL, p_enrollments uuid[] DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE snapshot jsonb; fingerprint text; targets uuid[]; reviews jsonb; ended integer;
BEGIN
  IF current_setting('transaction_isolation') <> 'read committed' THEN
    RAISE EXCEPTION 'Band removal requires read committed isolation'; END IF;
  LOCK TABLE public.operational_calendar_series, public.operational_calendar_segments,
    public.operational_calendar_occurrences, public.operational_calendar_changes IN SHARE ROW EXCLUSIVE MODE;
  LOCK TABLE public.tenant_memberships, public.roles, public.enrollments,
    public.students, public.people, public.instructors IN SHARE ROW EXCLUSIVE MODE;
  LOCK TABLE public.band_memberships IN SHARE ROW EXCLUSIVE MODE;
  IF p_auth_source IS NULL OR p_auth_source NOT IN ('supabase','legacy') OR NOT EXISTS (
    SELECT 1 FROM public.tenant_memberships m JOIN public.roles r ON r.id=m.role_id AND r.tenant_id=m.tenant_id
    WHERE m.id=p_actor AND m.tenant_id=p_tenant AND r.key='owner'
      AND ((p_auth_source='supabase' AND m.status='active') OR
        (p_auth_source='legacy' AND m.legacy_access_enabled IS TRUE AND m.status IN ('unclaimed','invited','active')))
  ) THEN RAISE EXCEPTION 'Band removal owner authorization required'; END IF;
  IF p_band IS NULL OR length(trim(p_band)) NOT BETWEEN 1 AND 200 OR p_band <> trim(p_band)
    OR NOT EXISTS (SELECT 1 FROM public.people WHERE id=p_person AND tenant_id=p_tenant)
    OR (SELECT count(*) FROM public.students WHERE person_id=p_person AND tenant_id=p_tenant)>1
  THEN RAISE EXCEPTION 'Band removal source requires review'; END IF;
  SELECT jsonb_build_object(
    'students',coalesce((SELECT jsonb_agg(to_jsonb(st) ORDER BY st.id) FROM public.students st WHERE st.person_id=p_person AND st.tenant_id=p_tenant),'[]'::jsonb),
    'memberships',coalesce((SELECT jsonb_agg(to_jsonb(m) ORDER BY m::text) FROM public.band_memberships m WHERE m.person_id=p_person AND m.tenant_id=p_tenant AND m.band_name=p_band),'[]'::jsonb),
    'enrollments',coalesce((SELECT jsonb_agg(to_jsonb(e) ORDER BY e.id) FROM public.enrollments e JOIN public.students st ON st.id=e.student_id AND st.tenant_id=e.tenant_id WHERE st.person_id=p_person AND st.tenant_id=p_tenant),'[]'::jsonb)) INTO snapshot;
  fingerprint := encode(sha256(convert_to(snapshot::text,'UTF8')),'hex');
  IF p_action='inspect' THEN RETURN jsonb_build_object('fingerprint',fingerprint,'enrollments',snapshot->'enrollments'); END IF;
  IF p_action IS DISTINCT FROM 'remove' THEN RAISE EXCEPTION 'Explicit band removal action required'; END IF;
  IF p_fingerprint IS DISTINCT FROM fingerprint THEN RAISE EXCEPTION 'Band removal changed; review again'; END IF;
  IF p_enrollments IS NULL OR cardinality(p_enrollments)>100 OR
    EXISTS (SELECT 1 FROM unnest(p_enrollments) target WHERE target IS NULL OR NOT EXISTS (
      SELECT 1 FROM public.enrollments e JOIN public.students st ON st.id=e.student_id AND st.tenant_id=e.tenant_id
      WHERE e.id=target AND st.tenant_id=p_tenant AND st.person_id=p_person
        AND lower(trim(coalesce(e.status,'')))<>'ended' AND lower(trim(coalesce(e.custom_fields->>'status','')))<>'ended'))
    OR cardinality(p_enrollments)<>(SELECT count(DISTINCT target) FROM unnest(p_enrollments) target)
  THEN RAISE EXCEPTION 'Band removal targets require review'; END IF;
  targets := p_enrollments;
  SELECT coalesce(jsonb_agg(jsonb_build_object('id',s.id,'timezone',s.timezone) ORDER BY s.id),'[]'::jsonb) INTO reviews
    FROM public.operational_calendar_series s WHERE s.tenant_id=p_tenant AND s.enrollment_id=ANY(targets)
      AND (s.cancel_from IS NULL OR EXISTS (SELECT 1 FROM public.operational_calendar_occurrences o
        WHERE o.series_id=s.id AND o.status='confirmed' AND o.wall_start>=s.cancel_from));
  IF jsonb_array_length(reviews)>0 THEN RETURN jsonb_build_object('calendar_review_required',true,'series',reviews); END IF;
  IF cardinality(targets)=0 AND jsonb_array_length(snapshot->'memberships')=0 THEN
    RETURN jsonb_build_object('not_found',true); END IF;
  UPDATE public.enrollments SET status='ended',custom_fields=coalesce(custom_fields,'{}'::jsonb) ||
    jsonb_build_object('status','ended','ended_source','removed from band','ended_at',clock_timestamp())
    WHERE tenant_id=p_tenant AND id=ANY(targets);
  GET DIAGNOSTICS ended=ROW_COUNT;
  DELETE FROM public.band_memberships WHERE tenant_id=p_tenant AND person_id=p_person AND band_name=p_band;
  RETURN jsonb_build_object('removed',true,'endedEnrollments',ended,'calendar_checked',true);
END;
$$;
REVOKE ALL ON FUNCTION public.remove_band_member_with_calendar(uuid,uuid,text,uuid,text,text,text,uuid[]) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.remove_band_member_with_calendar(uuid,uuid,text,uuid,text,text,text,uuid[]) TO service_role;

CREATE FUNCTION public.require_ended_enrollment_calendar_review() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
  IF (lower(trim(coalesce(NEW.status,'')))='ended' OR lower(trim(coalesce(NEW.custom_fields->>'status','')))='ended')
    AND EXISTS (SELECT 1 FROM public.operational_calendar_series s WHERE s.enrollment_id=NEW.id AND
      (s.cancel_from IS NULL OR EXISTS (SELECT 1 FROM public.operational_calendar_occurrences o
        WHERE o.series_id=s.id AND o.status='confirmed' AND o.wall_start>=s.cancel_from)))
  THEN RAISE EXCEPTION 'Calendar cancellation review required before ending enrollment'; END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER ended_enrollment_calendar_review BEFORE UPDATE ON public.enrollments
  FOR EACH ROW EXECUTE FUNCTION public.require_ended_enrollment_calendar_review();
REVOKE ALL ON FUNCTION public.require_ended_enrollment_calendar_review() FROM PUBLIC,anon,authenticated,service_role;

-- The legacy endpoint deletes membership first. Protect that order too if the
-- server flag is disabled after migrations have been applied. Conservatively
-- require review of unresolved band-linked schedules for this person. Ambiguous
-- reconciled Band identity blocks deletion, never cancellation of private lessons.
CREATE FUNCTION public.require_removed_member_calendar_review() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.students st
    JOIN public.operational_calendar_series s ON s.student_id=st.id AND s.tenant_id=st.tenant_id
    JOIN public.enrollments e ON e.id=s.enrollment_id AND e.tenant_id=s.tenant_id
    WHERE st.person_id=OLD.person_id AND st.tenant_id=OLD.tenant_id AND
      (e.service_type='band' OR e.custom_fields ? 'band_name' OR lower(trim(e.instrument))='band') AND
      (s.cancel_from IS NULL OR EXISTS (SELECT 1 FROM public.operational_calendar_occurrences o
        WHERE o.series_id=s.id AND o.status='confirmed' AND o.wall_start>=s.cancel_from)))
  THEN RAISE EXCEPTION 'Calendar cancellation review required before removing membership'; END IF;
  RETURN OLD;
END;
$$;
CREATE TRIGGER removed_member_calendar_review BEFORE DELETE ON public.band_memberships
  FOR EACH ROW EXECUTE FUNCTION public.require_removed_member_calendar_review();
REVOKE ALL ON FUNCTION public.require_removed_member_calendar_review() FROM PUBLIC,anon,authenticated,service_role;
COMMIT;