BEGIN;

-- Drafts retain the existing editor's complete configuration. They do not reserve
-- rooms, enroll participants, publish pages, create invoices or collect payments.
CREATE TABLE public.operational_event_drafts (
  tenant_id uuid NOT NULL REFERENCES public.tenants(id),
  id uuid NOT NULL,
  revision bigint NOT NULL CHECK (revision >= 1),
  state jsonb NOT NULL CHECK (jsonb_typeof(state)='object' AND octet_length(state::text)<=8000000),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid NOT NULL REFERENCES public.tenant_memberships(id),
  PRIMARY KEY (tenant_id,id),
  CHECK (state->>'id'=id::text AND state->'published'='false'::jsonb)
);
CREATE TABLE public.operational_event_draft_changes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  draft_id uuid NOT NULL,
  revision bigint NOT NULL,
  actor_membership_id uuid NOT NULL REFERENCES public.tenant_memberships(id),
  auth_source text NOT NULL CHECK (auth_source IN ('supabase','legacy')),
  changed_at timestamptz NOT NULL DEFAULT now(),
  before_image jsonb,
  after_image jsonb NOT NULL,
  FOREIGN KEY (tenant_id,draft_id) REFERENCES public.operational_event_drafts(tenant_id,id)
);
ALTER TABLE public.operational_event_drafts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.operational_event_draft_changes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.operational_event_drafts,public.operational_event_draft_changes FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.manage_operational_event_draft(p_tenant uuid,p_actor uuid,p_auth_source text,
  p_id uuid DEFAULT NULL,p_state jsonb DEFAULT NULL,p_revision bigint DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE previous public.operational_event_drafts; saved public.operational_event_drafts;
BEGIN
  PERFORM public.operational_enrollment_member(p_tenant,p_actor,p_auth_source);
  IF NOT EXISTS (SELECT 1 FROM public.tenant_memberships m JOIN public.roles r ON r.id=m.role_id AND r.tenant_id=m.tenant_id
    WHERE m.tenant_id=p_tenant AND m.id=p_actor AND (r.key='owner' OR EXISTS (
      SELECT 1 FROM public.role_permissions rp JOIN public.permissions p ON p.id=rp.permission_id
      WHERE rp.role_id=r.id AND p.key='scheduling.manage')))
  THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='Scheduling permission required'; END IF;
  IF p_state IS NULL THEN
    IF p_id IS NULL THEN
      RETURN jsonb_build_object('drafts',coalesce((SELECT jsonb_agg(jsonb_build_object(
        'id',d.id,'name',d.state->>'name','revision',d.revision,'updated_at',d.updated_at,'workflow',d.state->'workflow') ORDER BY d.updated_at DESC,d.id)
        FROM public.operational_event_drafts d WHERE d.tenant_id=p_tenant),'[]'::jsonb));
    END IF;
    SELECT * INTO saved FROM public.operational_event_drafts WHERE tenant_id=p_tenant AND id=p_id;
    IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='P0002',MESSAGE='Draft unavailable'; END IF;
    RETURN to_jsonb(saved)-'tenant_id'-'updated_by';
  END IF;
  IF p_id IS NULL OR p_revision IS NULL OR p_revision<0 OR jsonb_typeof(p_state)<>'object'
    OR p_state->>'id' IS DISTINCT FROM p_id::text OR p_state->'published' IS DISTINCT FROM 'false'::jsonb
    OR octet_length(p_state::text)>8000000
  THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Invalid event draft'; END IF;
  -- Serialize first saves too; no last-writer-wins creation race.
  PERFORM pg_advisory_xact_lock(hashtextextended(p_tenant::text||':'||p_id::text,0));
  SELECT * INTO previous FROM public.operational_event_drafts WHERE tenant_id=p_tenant AND id=p_id FOR UPDATE;
  IF coalesce(previous.revision,0)<>p_revision THEN
    RAISE EXCEPTION USING ERRCODE='P0003',MESSAGE='Draft changed; reopen before saving';
  END IF;
  INSERT INTO public.operational_event_drafts(tenant_id,id,revision,state,updated_by)
    VALUES(p_tenant,p_id,p_revision+1,p_state,p_actor)
    ON CONFLICT (tenant_id,id) DO UPDATE SET revision=EXCLUDED.revision,state=EXCLUDED.state,updated_by=p_actor,updated_at=now()
    RETURNING * INTO saved;
  INSERT INTO public.operational_event_draft_changes(tenant_id,draft_id,revision,actor_membership_id,auth_source,before_image,after_image)
    VALUES(p_tenant,p_id,saved.revision,p_actor,p_auth_source,previous.state,saved.state);
  RETURN to_jsonb(saved)-'tenant_id'-'updated_by';
END;
$$;
REVOKE ALL ON FUNCTION public.manage_operational_event_draft(uuid,uuid,text,uuid,jsonb,bigint) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.manage_operational_event_draft(uuid,uuid,text,uuid,jsonb,bigint) TO service_role;

COMMIT;