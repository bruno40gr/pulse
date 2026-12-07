BEGIN;

-- UNAPPLIED. Owner-entered dates are explicit native freeze instructions, never
-- inferred Opus semantics. Imported lifecycle prerequisites remain mandatory.
CREATE TABLE IF NOT EXISTS public.operational_subscription_freezes (
  tenant_id uuid NOT NULL,
  enrollment_id uuid NOT NULL,
  operation_id uuid PRIMARY KEY,
  starts_on date NOT NULL,
  returns_on date NOT NULL CHECK(returns_on>starts_on AND returns_on<=starts_on+366),
  reason text NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 2000),
  actor_membership_id uuid NOT NULL REFERENCES public.tenant_memberships(id),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  result jsonb NOT NULL,
  FOREIGN KEY(tenant_id,enrollment_id) REFERENCES public.operational_enrollment_lifecycles(tenant_id,enrollment_id)
);
ALTER TABLE public.operational_subscription_freezes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.operational_subscription_freezes FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.subscription_freeze_gateway(p_tenant uuid,p_actor uuid,p_auth_source text,p_mode text,p_enrollment uuid,p_proposal jsonb DEFAULT NULL,p_fingerprint text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE school jsonb; l public.operational_enrollment_lifecycles; proposal jsonb;
  existing public.operational_subscription_freezes; state jsonb; result jsonb; fingerprint text;
  start_date date; return_date date; operation uuid; new_holds tsmultirange;
BEGIN
  IF current_setting('transaction_isolation')<>'read committed' OR p_mode NOT IN ('read','preview','apply') OR p_auth_source IS DISTINCT FROM 'supabase'
    THEN RAISE EXCEPTION 'Invalid freeze operation'; END IF;
  school:=public.operational_onboarding_gateway(p_tenant,p_actor,p_auth_source,'read');
  LOCK TABLE public.operational_resource_bindings IN SHARE MODE;
  LOCK TABLE public.operational_enrollment_lifecycles IN SHARE ROW EXCLUSIVE MODE;
  SELECT * INTO l FROM public.operational_enrollment_lifecycles WHERE tenant_id=p_tenant AND enrollment_id=p_enrollment;
  IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM public.operational_calendar_series cs JOIN public.operational_calendar_recurrences r ON r.series_id=cs.id
    WHERE cs.tenant_id=p_tenant AND cs.enrollment_id=p_enrollment AND cs.cancel_from IS NULL)
    THEN RAISE EXCEPTION 'Reviewed ongoing enrollment lifecycle required'; END IF;
  IF jsonb_array_length(school#>'{setup,policies}') IS DISTINCT FROM 1
    OR school#>>'{setup,policies,0,values,pauseSlot}' IS DISTINCT FROM 'Hold the slot'
    OR school#>>'{setup,policies,0,values,freezeFee}' IS DISTINCT FROM 'No fee'
    THEN RAISE EXCEPTION 'Reviewed hold-slot and no-freeze-fee policy required'; END IF;
  state:=jsonb_build_object('enrollment_id',p_enrollment,'revision',l.revision,'school_revision',school->'revision','timezone',l.timezone,
    'today',(clock_timestamp() AT TIME ZONE l.timezone)::date,'slot_policy','Hold the slot','fee_policy','No fee',
    'freezes',coalesce((SELECT jsonb_agg(jsonb_build_object('operation_id',f.operation_id,'starts_on',f.starts_on,'returns_on',f.returns_on,'reason',f.reason) ORDER BY f.starts_on,f.operation_id)
      FROM public.operational_subscription_freezes f WHERE f.tenant_id=p_tenant AND f.enrollment_id=p_enrollment),'[]'::jsonb));
  IF p_mode='read' THEN RETURN state; END IF;
  IF jsonb_typeof(p_proposal) IS DISTINCT FROM 'object' OR octet_length(p_proposal::text)>8000
    OR (SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(p_proposal) k) IS DISTINCT FROM ARRAY['enrollment_id','operation_id','reason','returns_on','revision','school_revision','starts_on']::text[]
    OR p_proposal->>'enrollment_id' IS DISTINCT FROM p_enrollment::text
    OR coalesce(p_proposal->>'operation_id','') !~ '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$'
    OR coalesce(p_proposal->>'starts_on','') !~ '^\d{4}-\d{2}-\d{2}$' OR coalesce(p_proposal->>'returns_on','') !~ '^\d{4}-\d{2}-\d{2}$'
    OR jsonb_typeof(p_proposal->'revision') IS DISTINCT FROM 'number' OR coalesce(p_proposal->>'revision','') !~ '^[0-9]{1,15}$'
    OR jsonb_typeof(p_proposal->'school_revision') IS DISTINCT FROM 'number' OR coalesce(p_proposal->>'school_revision','') !~ '^[0-9]{1,15}$'
    OR jsonb_typeof(p_proposal->'reason') IS DISTINCT FROM 'string' OR length(trim(p_proposal->>'reason')) NOT BETWEEN 1 AND 2000
    THEN RAISE EXCEPTION 'Invalid freeze proposal'; END IF;
  operation:=(p_proposal->>'operation_id')::uuid;
  SELECT * INTO existing FROM public.operational_subscription_freezes WHERE operation_id=operation;
  IF FOUND THEN
    IF existing.tenant_id<>p_tenant OR existing.enrollment_id<>p_enrollment OR existing.actor_membership_id<>p_actor
      OR existing.result->'proposal' IS DISTINCT FROM p_proposal THEN RAISE EXCEPTION 'Freeze operation identity changed'; END IF;
    IF p_mode='apply' THEN RETURN existing.result; END IF;
    RAISE EXCEPTION 'Freeze already saved; reload';
  END IF;
  IF (p_proposal->>'revision')::bigint<>l.revision OR (p_proposal->>'school_revision')::bigint<>(school->>'revision')::bigint
    THEN RAISE EXCEPTION 'Stale freeze revision'; END IF;
  start_date:=(p_proposal->>'starts_on')::date; return_date:=(p_proposal->>'returns_on')::date;
  IF start_date<=(clock_timestamp() AT TIME ZONE l.timezone)::date OR start_date<l.starts_on
    OR return_date<=start_date OR return_date>start_date+366 OR (l.ends_on IS NOT NULL AND return_date>l.ends_on)
    THEN RAISE EXCEPTION 'Future freeze dates within enrollment lifecycle required'; END IF;
  PERFORM public.operational_calendar_unique_instant(start_date::timestamp,l.timezone);
  PERFORM public.operational_calendar_unique_instant(return_date::timestamp,l.timezone);
  IF l.holds && tsmultirange(tsrange(start_date::timestamp,return_date::timestamp,'[)'))
    THEN RAISE EXCEPTION 'Freeze overlaps an existing hold'; END IF;
  new_holds:=l.holds+tsmultirange(tsrange(start_date::timestamp,return_date::timestamp,'[)'));
  -- Subtransaction preview exercises the exact writer and all conflict/audit
  -- constraints, then rolls back both lifecycle changes and the freeze receipt.
  BEGIN
    result:=public.reconcile_calendar_enrollment_lifecycle(p_tenant,p_actor,p_enrollment,l.revision,l.source_sha256,l.ends_on,new_holds);
    fingerprint:=encode(sha256(convert_to(jsonb_build_object('domain','subscription-freeze-v1','tenant',p_tenant,'actor',p_actor,
      'school',school,'lifecycle',to_jsonb(l),'proposal',p_proposal,'released',result->'released','added',result->'added',
      -- New recurrence occurrences receive random IDs in the rolled-back
      -- preview. Bind their semantic image, not random IDs or creation times.
      'schedules',(SELECT jsonb_agg(jsonb_build_object('id',cs.id,'cancel_from',cs.cancel_from,
        'segments',(SELECT jsonb_agg(to_jsonb(seg) ORDER BY seg.effective_from) FROM public.operational_calendar_segments seg WHERE seg.series_id=cs.id),
        'occurrences',(SELECT jsonb_agg(to_jsonb(o)-'id'-'created_at'-'updated_at' ORDER BY o.original_date) FROM public.operational_calendar_occurrences o WHERE o.series_id=cs.id)) ORDER BY cs.id)
        FROM public.operational_calendar_series cs WHERE cs.tenant_id=p_tenant AND cs.enrollment_id=p_enrollment))::text,'UTF8')),'hex');
    IF p_mode='apply' AND fingerprint IS DISTINCT FROM p_fingerprint THEN RAISE EXCEPTION 'Freeze preview changed; review again'; END IF;
    result:=jsonb_build_object('proposal',p_proposal,'revision',result->'revision','released',result->'released','added',result->'added','fingerprint',fingerprint,'timezone',l.timezone);
    INSERT INTO public.operational_subscription_freezes(tenant_id,enrollment_id,operation_id,starts_on,returns_on,reason,actor_membership_id,result)
      VALUES(p_tenant,p_enrollment,operation,start_date,return_date,p_proposal->>'reason',p_actor,result);
    IF p_mode='preview' THEN RAISE EXCEPTION USING ERRCODE='PZ025',MESSAGE='freeze preview rollback'; END IF;
  EXCEPTION WHEN SQLSTATE 'PZ025' THEN NULL;
  END;
  RETURN result;
END;
$$;
REVOKE ALL ON FUNCTION public.subscription_freeze_gateway(uuid,uuid,text,text,uuid,jsonb,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.subscription_freeze_gateway(uuid,uuid,text,text,uuid,jsonb,text) TO service_role;
COMMIT;