BEGIN;
-- Local/unapplied. Invitations are issued by an owner and accepted by the family.
-- Staff can never record another person's acceptance.
CREATE TABLE public.terms_versions (
  tenant_id uuid NOT NULL REFERENCES public.tenants(id),
  version text NOT NULL,
  body_md text NOT NULL,
  published_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  published_by uuid NOT NULL REFERENCES public.tenant_memberships(id),
  PRIMARY KEY (tenant_id, version),
  CONSTRAINT terms_versions_version CHECK (version ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$'),
  CONSTRAINT terms_versions_body CHECK (length(body_md) BETWEEN 20 AND 200000)
);

CREATE TABLE public.account_invitations (
  tenant_id uuid NOT NULL REFERENCES public.tenants(id),
  id uuid PRIMARY KEY,
  account_id uuid NOT NULL,
  person_id uuid NOT NULL,
  email text NOT NULL,
  token_hash text NOT NULL UNIQUE,
  terms_version text NOT NULL,
  issued_by uuid NOT NULL REFERENCES public.tenant_memberships(id),
  issued_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  expires_at timestamptz NOT NULL,
  accepted_at timestamptz,
  accepted_terms_sha256 text,
  accepted_user_agent text,
  revoked_at timestamptz,
  CONSTRAINT account_invitations_token CHECK (token_hash ~ '^[a-f0-9]{64}$'),
  CONSTRAINT account_invitations_email CHECK (length(email) BETWEEN 3 AND 254 AND email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'),
  CONSTRAINT account_invitations_expiry CHECK (expires_at > issued_at AND expires_at <= issued_at + interval '30 days'),
  CONSTRAINT account_invitations_acceptance CHECK (accepted_at IS NULL OR (accepted_terms_sha256 ~ '^[a-f0-9]{64}$' AND length(accepted_user_agent) BETWEEN 1 AND 400)),
  CONSTRAINT account_invitations_lifecycle CHECK (revoked_at IS NULL OR accepted_at IS NULL),
  FOREIGN KEY (tenant_id, terms_version) REFERENCES public.terms_versions(tenant_id, version)
);
CREATE INDEX account_invitations_person ON public.account_invitations(tenant_id, person_id, account_id);

ALTER TABLE public.terms_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.account_invitations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.terms_versions, public.account_invitations FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.publish_terms_version(p_tenant uuid,p_actor uuid,p_auth_source text,p_version text,p_body text)
RETURNS jsonb LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN
  PERFORM public.operational_onboarding_owner(p_tenant,p_actor,p_auth_source);
  IF p_version IS NULL OR p_version !~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$' THEN RAISE EXCEPTION 'Invalid terms version'; END IF;
  IF p_body IS NULL OR length(p_body) NOT BETWEEN 20 AND 200000 THEN RAISE EXCEPTION 'Terms text is required'; END IF;
  INSERT INTO public.terms_versions(tenant_id,version,body_md,published_by) VALUES(p_tenant,p_version,p_body,p_actor);
  RETURN jsonb_build_object('version',p_version,'sha256',encode(sha256(convert_to(p_body,'UTF8')),'hex'));
EXCEPTION WHEN unique_violation THEN
  -- Published terms are immutable; a change needs a new version.
  RAISE EXCEPTION 'Terms version already published';
END;
$$;

CREATE FUNCTION public.create_account_invitation(p_tenant uuid,p_actor uuid,p_auth_source text,p_id uuid,p_account uuid,p_person uuid,p_email text,p_token_hash text,p_terms_version text,p_hours integer DEFAULT 168)
RETURNS jsonb LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
DECLARE holder public.account_holders; expires timestamptz;
BEGIN
  PERFORM public.operational_onboarding_owner(p_tenant,p_actor,p_auth_source);
  IF p_id IS NULL OR p_account IS NULL OR p_person IS NULL THEN RAISE EXCEPTION 'Invitation identity required'; END IF;
  IF p_token_hash IS NULL OR p_token_hash !~ '^[a-f0-9]{64}$' THEN RAISE EXCEPTION 'Invalid invitation token'; END IF;
  IF p_email IS NULL OR length(p_email) NOT BETWEEN 3 AND 254 OR p_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' THEN RAISE EXCEPTION 'Valid invitation email required'; END IF;
  IF p_hours IS NULL OR p_hours NOT BETWEEN 1 AND 720 THEN RAISE EXCEPTION 'Invitation lifetime must be 1 to 720 hours'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.accounts WHERE tenant_id=p_tenant AND id=p_account) THEN RAISE EXCEPTION 'Account unavailable'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.people WHERE tenant_id=p_tenant AND id=p_person) THEN RAISE EXCEPTION 'Person unavailable'; END IF;
  -- Staff are never enrolled as families; check before account membership so the
  -- reason is the real one.
  IF EXISTS(SELECT 1 FROM public.instructors WHERE tenant_id=p_tenant AND person_id=p_person) THEN RAISE EXCEPTION 'Staff cannot be invited as an account holder'; END IF;
  -- Only the account's own holder or one of its students may be invited.
  IF NOT EXISTS(SELECT 1 FROM public.account_holders WHERE tenant_id=p_tenant AND account_id=p_account AND person_id=p_person)
    AND NOT EXISTS(SELECT 1 FROM public.students WHERE tenant_id=p_tenant AND account_id=p_account AND person_id=p_person) THEN
    RAISE EXCEPTION 'Person is not part of this account';
  END IF;
  IF NOT EXISTS(SELECT 1 FROM public.terms_versions WHERE tenant_id=p_tenant AND version=p_terms_version) THEN RAISE EXCEPTION 'Published terms version required'; END IF;
  -- One live invitation per person and account; earlier ones are withdrawn, not deleted.
  UPDATE public.account_invitations SET revoked_at=clock_timestamp()
    WHERE tenant_id=p_tenant AND person_id=p_person AND account_id=p_account AND accepted_at IS NULL AND revoked_at IS NULL;
  expires:=clock_timestamp()+make_interval(hours=>p_hours);
  INSERT INTO public.account_invitations(tenant_id,id,account_id,person_id,email,token_hash,terms_version,issued_by,expires_at)
    VALUES(p_tenant,p_id,p_account,p_person,p_email,p_token_hash,p_terms_version,p_actor,expires);
  RETURN jsonb_build_object('id',p_id,'expires_at',expires,'terms_version',p_terms_version);
END;
$$;

CREATE FUNCTION public.read_account_invitation(p_token_hash text)
RETURNS jsonb LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
DECLARE invitation public.account_invitations; body text; account_name text; person_name text;
BEGIN
  IF p_token_hash IS NULL OR p_token_hash !~ '^[a-f0-9]{64}$' THEN RAISE EXCEPTION 'Invitation is not valid'; END IF;
  SELECT * INTO invitation FROM public.account_invitations WHERE token_hash=p_token_hash;
  IF NOT FOUND THEN RAISE EXCEPTION 'Invitation is not valid'; END IF;
  IF invitation.revoked_at IS NOT NULL THEN RAISE EXCEPTION 'Invitation was withdrawn'; END IF;
  IF invitation.accepted_at IS NOT NULL THEN RAISE EXCEPTION 'Invitation already accepted'; END IF;
  IF invitation.expires_at<=clock_timestamp() THEN RAISE EXCEPTION 'Invitation expired'; END IF;
  -- Read the acceptance text from the exact published version, not the current draft.
  SELECT body_md INTO body FROM public.terms_versions WHERE tenant_id=invitation.tenant_id AND version=invitation.terms_version;
  SELECT name INTO account_name FROM public.accounts WHERE tenant_id=invitation.tenant_id AND id=invitation.account_id;
  SELECT trim(concat_ws(' ',first_name,last_name)) INTO person_name FROM public.people WHERE tenant_id=invitation.tenant_id AND id=invitation.person_id;
  RETURN jsonb_build_object('email',invitation.email,'expires_at',invitation.expires_at,'terms_version',invitation.terms_version,'terms_body',body,'terms_sha256',encode(sha256(convert_to(body,'UTF8')),'hex'),'account_name',account_name,'person_name',person_name);
END;
$$;

CREATE FUNCTION public.accept_account_invitation(p_token_hash text,p_user_agent text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE invitation public.account_invitations; body text; digest text; accepted timestamptz; updated integer:=0;
BEGIN
  IF p_token_hash IS NULL OR p_token_hash !~ '^[a-f0-9]{64}$' THEN RAISE EXCEPTION 'Invitation is not valid'; END IF;
  IF p_user_agent IS NULL OR length(trim(p_user_agent)) NOT BETWEEN 1 AND 400 THEN RAISE EXCEPTION 'A browser signature is required to accept'; END IF;
  SELECT * INTO invitation FROM public.account_invitations WHERE token_hash=p_token_hash FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Invitation is not valid'; END IF;
  IF invitation.revoked_at IS NOT NULL THEN RAISE EXCEPTION 'Invitation was withdrawn'; END IF;
  IF invitation.accepted_at IS NOT NULL THEN RAISE EXCEPTION 'Invitation already accepted'; END IF;
  IF invitation.expires_at<=clock_timestamp() THEN RAISE EXCEPTION 'Invitation expired'; END IF;
  SELECT body_md INTO body FROM public.terms_versions WHERE tenant_id=invitation.tenant_id AND version=invitation.terms_version;
  IF body IS NULL THEN RAISE EXCEPTION 'Published terms are unavailable'; END IF;
  digest:=encode(sha256(convert_to(body,'UTF8')),'hex');
  UPDATE public.account_invitations SET accepted_at=clock_timestamp(),accepted_terms_sha256=digest,accepted_user_agent=trim(p_user_agent)
    WHERE tenant_id=invitation.tenant_id AND id=invitation.id RETURNING accepted_at INTO accepted;
  -- Durable registration state travels with the person's live native enrollments.
  UPDATE public.enrollments e SET custom_fields=e.custom_fields||jsonb_build_object('registration_status','accepted','terms_version',invitation.terms_version,'terms_accepted_at',accepted)
    WHERE e.tenant_id=invitation.tenant_id AND e.custom_fields->>'registration_status'='required'
      AND e.student_id IN (SELECT id FROM public.students WHERE tenant_id=invitation.tenant_id
        AND (account_id=invitation.account_id OR person_id=invitation.person_id));
  GET DIAGNOSTICS updated = ROW_COUNT;
  RETURN jsonb_build_object('tenant_id',invitation.tenant_id,'account_id',invitation.account_id,'person_id',invitation.person_id,
    'terms_version',invitation.terms_version,'accepted_at',accepted,'enrollments_updated',updated);
END;
$$;

REVOKE ALL ON FUNCTION public.publish_terms_version(uuid,uuid,text,text,text),
  public.create_account_invitation(uuid,uuid,text,uuid,uuid,uuid,text,text,text,integer),
  public.read_account_invitation(text),
  public.accept_account_invitation(text,text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.publish_terms_version(uuid,uuid,text,text,text),
  public.create_account_invitation(uuid,uuid,text,uuid,uuid,uuid,text,text,text,integer),
  public.read_account_invitation(text),
  public.accept_account_invitation(text,text) TO service_role;
COMMIT;
