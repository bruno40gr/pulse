-- Contacts › ODE-120. Family access never assigns a staff membership or role.
begin;
set local lock_timeout='5s';
create table public.parent_portal_grants (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  account_id uuid not null,
  person_id uuid not null,
  email text not null,
  login_id uuid,
  claimed_at timestamptz,
  code_requested_at timestamptz,
  code_attempts integer not null default 0,
  approved_by uuid not null,
  approved_at timestamptz not null default now(),
  revoked_at timestamptz,
  revoked_by uuid
);
alter table public.parent_portal_grants enable row level security;
revoke all on public.parent_portal_grants from public,anon,authenticated,service_role;
create unique index parent_portal_active_holder on public.parent_portal_grants(tenant_id,account_id,person_id)
  where revoked_at is null;
create unique index parent_portal_active_email on public.parent_portal_grants(tenant_id,email) where revoked_at is null;

create function public.parent_portal_access_status(p_tenant uuid,p_member uuid,p_login uuid,p_account uuid)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
begin
  perform 1 from public.tenant_memberships m join public.roles r on r.id=m.role_id and r.tenant_id=m.tenant_id
    where m.tenant_id=p_tenant and m.id=p_member and m.auth_user_id=p_login and m.status='active'
      and r.key in ('owner','admin') for share of m,r;
  if not found then raise insufficient_privilege; end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
    'holder',h.person_id,'email',lower(btrim(p.email)),'grant',g.id,'claimed',g.claimed_at is not null,
    'eligible',coalesce(btrim(p.email) ~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$',false)
      and not exists(select from public.parent_portal_grants existing where existing.tenant_id=p_tenant
        and existing.email=lower(btrim(p.email)) and existing.revoked_at is null)))
    from public.account_holders h join public.people p on p.id=h.person_id and p.tenant_id=h.tenant_id
    left join public.parent_portal_grants g on g.tenant_id=h.tenant_id and g.account_id=h.account_id
      and g.person_id=h.person_id and g.revoked_at is null
    where h.tenant_id=p_tenant and h.account_id=p_account),'[]'::jsonb);
end $$;
revoke all on function public.parent_portal_access_status(uuid,uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.parent_portal_access_status(uuid,uuid,uuid,uuid) to service_role;

create function public.manage_parent_portal_access(
  p_tenant uuid,p_member uuid,p_login uuid,p_account uuid,p_holder uuid,p_action text,p_expected text
) returns uuid language plpgsql security definer set search_path=pg_catalog as $$
declare address text; grant_id uuid;
begin
  perform 1 from public.tenant_memberships m join public.roles r on r.id=m.role_id and r.tenant_id=m.tenant_id
    where m.tenant_id=p_tenant and m.id=p_member and m.auth_user_id=p_login and m.status='active'
      and r.key in ('owner','admin') for share of m,r;
  if not found then raise insufficient_privilege; end if;
  if p_action='revoke' then
    update public.parent_portal_grants set revoked_at=now(),revoked_by=p_member
      where tenant_id=p_tenant and account_id=p_account and person_id=p_holder and revoked_at is null and id::text=p_expected
      returning id into grant_id;
    if not found then raise exception 'Access changed' using errcode='PT409'; end if;
    return grant_id;
  end if;
  if p_action is distinct from 'approve' then raise invalid_parameter_value; end if;
  select lower(btrim(p.email)) into address from public.people p
    join public.account_holders h on h.tenant_id=p.tenant_id and h.person_id=p.id
    join public.accounts a on a.tenant_id=h.tenant_id and a.id=h.account_id
    where p.tenant_id=p_tenant and p.id=p_holder and h.account_id=p_account for share of p,h,a;
  if address is null or address !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
    then raise insufficient_privilege; end if;
  if address is distinct from p_expected or exists(select from auth.users u where lower(btrim(u.email))=address
    and (exists(select from public.tenant_memberships m where m.auth_user_id=u.id)
      or exists(select from public.membership_login_links l where l.auth_user_id=u.id)))
    then raise exception 'Review holder email' using errcode='PT409'; end if;
  insert into public.parent_portal_grants(tenant_id,account_id,person_id,email,approved_by)
    values(p_tenant,p_account,p_holder,address,p_member)
    on conflict (tenant_id,account_id,person_id) where revoked_at is null do nothing
    returning id into grant_id;
  if grant_id is null then
    select id into strict grant_id from public.parent_portal_grants where tenant_id=p_tenant
      and account_id=p_account and person_id=p_holder and email=address and revoked_at is null;
  end if;
  return grant_id;
end $$;
revoke all on function public.manage_parent_portal_access(uuid,uuid,uuid,uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.manage_parent_portal_access(uuid,uuid,uuid,uuid,uuid,text,text) to service_role;

-- Re-adding an old link or reverting an email must never revive previous access.
create function public.end_parent_portal_access() returns trigger language plpgsql security definer set search_path=pg_catalog as $$
begin
  if tg_table_name='people' then
    update public.parent_portal_grants set revoked_at=now() where tenant_id=old.tenant_id
      and person_id=old.id and revoked_at is null;
  else
    update public.parent_portal_grants set revoked_at=now() where tenant_id=old.tenant_id
      and account_id=old.account_id and person_id=old.person_id and revoked_at is null;
  end if;
  return old;
end $$;
revoke all on function public.end_parent_portal_access() from public,anon,authenticated,service_role;
create trigger parent_holder_removed after delete on public.account_holders
  for each row execute function public.end_parent_portal_access();
create trigger parent_holder_changed after update of tenant_id,account_id,person_id on public.account_holders
  for each row when ((old.tenant_id,old.account_id,old.person_id) is distinct from (new.tenant_id,new.account_id,new.person_id))
  execute function public.end_parent_portal_access();
create trigger parent_email_changed after update of email on public.people
  for each row when (lower(btrim(old.email)) is distinct from lower(btrim(new.email)))
  execute function public.end_parent_portal_access();
create trigger parent_person_removed after delete on public.people
  for each row execute function public.end_parent_portal_access();

-- Atomically throttle requests before calling the email provider. No code
-- is stored here. Supabase Auth verifies the code and enforces single use.
create function public.parent_email_attempt(p_tenant uuid,p_email text,p_send boolean)
returns boolean language plpgsql security definer set search_path=pg_catalog as $$
begin
  if p_send is null then return false; end if;
  update public.parent_portal_grants g
    set code_requested_at=case when p_send then statement_timestamp() else g.code_requested_at end,
        code_attempts=case when p_send then 0 else g.code_attempts+1 end
    where g.tenant_id=p_tenant and g.email=p_email and g.revoked_at is null
      and case when p_send then g.code_requested_at is null or g.code_requested_at<=statement_timestamp()-interval '60 seconds'
        else g.code_requested_at>statement_timestamp()-interval '10 minutes' and g.code_attempts<5 end
      and exists(select from public.account_holders h join public.people p on p.tenant_id=h.tenant_id and p.id=h.person_id
        where h.tenant_id=g.tenant_id and h.person_id=g.person_id and h.account_id=g.account_id
          and lower(btrim(p.email))=g.email)
      and not exists(select from auth.users u where lower(btrim(u.email))=g.email and
        ((g.login_id is not null and u.id<>g.login_id)
         or exists(select from public.tenant_memberships m where m.auth_user_id=u.id)
         or exists(select from public.membership_login_links l where l.auth_user_id=u.id)));
  return found;
end $$;
revoke all on function public.parent_email_attempt(uuid,text,boolean) from public,anon,authenticated;
grant execute on function public.parent_email_attempt(uuid,text,boolean) to service_role;

-- Only a fresh, verified personal sign-in may bind an approved address.
-- A later user with the same address cannot inherit the original user's grant.
create function public.claim_parent_portal(p_tenant uuid,p_login uuid)
returns uuid language plpgsql security definer set search_path=pg_catalog as $$
declare g public.parent_portal_grants;
begin
  select grant_row.* into g from public.parent_portal_grants grant_row
    join auth.users u on u.id=p_login and u.email_confirmed_at is not null
      and lower(btrim(u.email))=grant_row.email and u.last_sign_in_at>=grant_row.approved_at
    join public.people p on p.tenant_id=grant_row.tenant_id and p.id=grant_row.person_id
      and lower(btrim(p.email))=grant_row.email
    join public.account_holders h on h.tenant_id=p.tenant_id and h.person_id=p.id and h.account_id=grant_row.account_id
    where grant_row.tenant_id=p_tenant and grant_row.revoked_at is null
      and (grant_row.login_id is null or grant_row.login_id=p_login)
      and not exists(select from public.tenant_memberships m where m.auth_user_id=p_login)
      and not exists(select from public.membership_login_links l where l.auth_user_id=p_login)
    for update of grant_row;
  if not found then raise insufficient_privilege; end if;
  if g.login_id is null then
    update public.parent_portal_grants set claimed_at=now(),login_id=p_login where id=g.id;
  end if;
  return g.id;
end $$;
revoke all on function public.claim_parent_portal(uuid,uuid) from public,anon,authenticated;
grant execute on function public.claim_parent_portal(uuid,uuid) to service_role;

create function public.parent_login_schedule(p_tenant uuid,p_login uuid)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog as $$
declare g public.parent_portal_grants;
begin
  select grant_row.* into g from public.parent_portal_grants grant_row
    join auth.users u on u.id=grant_row.login_id and u.email_confirmed_at is not null and lower(btrim(u.email))=grant_row.email
    join public.people p on p.tenant_id=grant_row.tenant_id and p.id=grant_row.person_id and lower(btrim(p.email))=grant_row.email
    where grant_row.tenant_id=p_tenant and grant_row.login_id=p_login and grant_row.revoked_at is null
      and not exists(select from public.tenant_memberships m where m.auth_user_id=p_login)
      and not exists(select from public.membership_login_links l where l.auth_user_id=p_login);
  if not found then raise insufficient_privilege; end if;
  return public.parent_schedule_for_holder(p_tenant,g.person_id,g.account_id);
end $$;
revoke all on function public.parent_login_schedule(uuid,uuid) from public,anon,authenticated;
grant execute on function public.parent_login_schedule(uuid,uuid) to service_role;
commit;
