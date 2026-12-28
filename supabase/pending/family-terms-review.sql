-- Onboarding › ODE-118. Install alongside the private invitation sender.
begin;
alter table public.account_invitations add column delivery_id uuid unique,
  add column delivery_failed boolean not null default false;

-- Only the actual holder's recorded mailbox can receive an invitation.
create function public.family_terms_holder(p_tenant uuid,p_account uuid,p_person uuid,p_email text)
returns boolean language sql stable set search_path='' as $$
  select exists (
    select from public.account_holders h join public.people p on (p.tenant_id,p.id)=(h.tenant_id,h.person_id)
    where (h.tenant_id,h.account_id,h.person_id)=(p_tenant,p_account,p_person)
      and lower(trim(p.email))=lower(trim(p_email))
      and not exists (select from public.tenant_memberships m join public.people staff
        on (staff.tenant_id,staff.id)=(m.tenant_id,m.person_id)
        where m.tenant_id=p_tenant and m.status='active' and lower(trim(staff.email))=lower(trim(p_email)))
  )
$$;
create function public.create_family_terms_invitation(p_tenant uuid,p_actor uuid,p_auth_source text,p_id uuid,
  p_account uuid,p_person uuid,p_email text,p_token_hash text,p_terms_version text,p_hours integer)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
  perform public.operational_onboarding_owner(p_tenant,p_actor,p_auth_source);
  perform 1 from public.accounts where tenant_id=p_tenant and id=p_account for update;
  if not public.family_terms_holder(p_tenant,p_account,p_person,p_email)
    or exists(select from public.account_invitations i where (i.tenant_id,i.account_id,i.person_id)=(p_tenant,p_account,p_person)
      and i.revoked_at is null and ((i.accepted_at is not null and i.terms_version=p_terms_version)
       or (i.accepted_at is null and i.expires_at>now() and not i.delivery_failed
          and (i.delivery_id is not null or i.issued_at>now()-interval '5 minutes'))))
    then raise exception 'Check holder or outstanding invitation'; end if;
  return public.create_account_invitation(p_tenant,p_actor,p_auth_source,p_id,p_account,p_person,p_email,p_token_hash,p_terms_version,p_hours);
end $$;

-- A staff-visible legacy link, failed delivery or changed holder cannot sign.
create function public.accept_family_terms(p_token_hash text,p_user_agent text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare i public.account_invitations;
begin
  select * into i from public.account_invitations where token_hash=p_token_hash for update;
  if not found or i.delivery_id is null or i.delivery_failed
    or not public.family_terms_holder(i.tenant_id,i.account_id,i.person_id,i.email)
    then raise exception 'Invitation is not valid'; end if;
  return public.accept_account_invitation(p_token_hash,p_user_agent);
end $$;

create function public.family_terms_review(p_tenant uuid,p_actor uuid,p_auth_source text,p_version text,p_page int)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v public.terms_versions; holders jsonb;
begin
  perform public.operational_onboarding_owner(p_tenant,p_actor,p_auth_source);
  select * into v from public.terms_versions where tenant_id=p_tenant and (p_version is null or version=p_version)
    order by published_at desc,version limit 1;
  if not found then return '{}'::jsonb; end if;
  select jsonb_agg(row_data) into holders from (
    select a.id account_id,a.name account,p.id person_id,concat_ws(' ',p.first_name,p.last_name) holder,
      p.email,i.id invitation,i.expires_at,i.revoked_at,i.delivery_id is not null sent,i.delivery_failed,
      case when i.revoked_at is null and i.accepted_at<=clock_timestamp()
        and i.accepted_terms_sha256=encode(sha256(convert_to(v.body_md,'UTF8')),'hex') then i.accepted_at end accepted_at
    from public.account_holders h join public.accounts a on (a.tenant_id,a.id)=(h.tenant_id,h.account_id)
    join public.people p on (p.tenant_id,p.id)=(h.tenant_id,h.person_id)
    left join lateral (select * from public.account_invitations r
      where (r.tenant_id,r.account_id,r.person_id,r.terms_version)=(h.tenant_id,h.account_id,h.person_id,v.version)
      order by (r.accepted_at is not null and r.revoked_at is null and r.accepted_at<=clock_timestamp()
        and r.accepted_terms_sha256=encode(sha256(convert_to(v.body_md,'UTF8')),'hex')) desc nulls last,r.issued_at desc limit 1) i on true
    where h.tenant_id=p_tenant order by a.name,a.id,p.id limit 101 offset (p_page*100)
  ) row_data;
  return jsonb_build_object('version',v.version,'body',v.body_md,'rows',coalesce(holders,'[]'),
    'versions',(select jsonb_agg(version order by published_at desc,version) from public.terms_versions where tenant_id=p_tenant));
end $$;
revoke all on function public.family_terms_holder(uuid,uuid,uuid,text),
 public.family_terms_review(uuid,uuid,text,text,int),public.accept_family_terms(text,text),
 public.create_family_terms_invitation(uuid,uuid,text,uuid,uuid,uuid,text,text,text,int) from public,anon,authenticated;
grant execute on function public.family_terms_review(uuid,uuid,text,text,int),public.accept_family_terms(text,text),
 public.create_family_terms_invitation(uuid,uuid,text,uuid,uuid,uuid,text,text,text,int) to service_role;
commit;
