-- Prepared only. Existing holders are candidates, never automatic invoice recipients.
begin;
alter table public.service_invoice_payers add column revision uuid not null default gen_random_uuid();
create table public.service_invoice_payer_events (
  revision uuid primary key,
  tenant_id uuid not null,
  account_id uuid not null,
  person_id uuid not null,
  actor_id uuid,
  action text not null check(action in ('verify','revoke','unlink')),
  changed_at timestamptz not null default clock_timestamp(),
  check ((actor_id is null) = (action='unlink'))
);
alter table public.service_invoice_payer_events enable row level security;
revoke all on public.service_invoice_payer_events from public,anon,authenticated,service_role;

create function public.unlink_service_invoice_payer() returns trigger
language plpgsql security definer set search_path='' as $$
declare changed uuid;
begin
  if tg_op='UPDATE' and (old.tenant_id,old.account_id,old.person_id) is not distinct from
    (new.tenant_id,new.account_id,new.person_id) then return new; end if;
  update public.service_invoice_payers set revoked_at=clock_timestamp(),revision=gen_random_uuid()
    where tenant_id=old.tenant_id and account_id=old.account_id and person_id=old.person_id
      and revoked_at is null returning revision into changed;
  if found then
    insert into public.service_invoice_payer_events(revision,tenant_id,account_id,person_id,action)
      values(changed,old.tenant_id,old.account_id,old.person_id,'unlink');
  end if;
  return null;
end $$;
revoke all on function public.unlink_service_invoice_payer() from public,anon,authenticated,service_role;
create trigger unlink_service_invoice_payer after delete or update of tenant_id,account_id,person_id
  on public.account_holders for each row execute function public.unlink_service_invoice_payer();

create function public.manage_service_invoice_payers(
  p_tenant uuid,p_actor uuid,p_auth_source text,p_account uuid,p_op text,p_person uuid,p_expected uuid
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  current_row public.service_invoice_payers%rowtype;
  changed uuid:=gen_random_uuid();
  options jsonb;
begin
  if p_auth_source is distinct from 'supabase' or not exists (
    select 1 from public.tenant_memberships m join public.roles r on (m.tenant_id,m.role_id)=(r.tenant_id,r.id)
    where m.id=p_actor and m.tenant_id=p_tenant and m.status='active' and r.key='owner'
  ) then raise insufficient_privilege; end if;
  perform 1 from public.accounts where tenant_id=p_tenant and id=p_account for share;
  if not found then raise no_data_found; end if;
  if p_op='list' then
    select coalesce(jsonb_agg(jsonb_build_object('id',p.id,'name',btrim(concat_ws(' ',p.first_name,p.last_name)),
      'verified',s.person_id is not null and s.revoked_at is null and s.verified_at<=now(),
      'revision',s.revision) order by p.last_name,p.first_name,p.id),'[]'::jsonb)
    into options from public.people p
    left join public.service_invoice_payers s on s.tenant_id=p_tenant and s.account_id=p_account and s.person_id=p.id
    where p.tenant_id=p_tenant and exists (select 1 from public.account_holders h
      where h.tenant_id=p_tenant and h.account_id=p_account and h.person_id=p.id);
    return options;
  end if;
  if p_op is null or p_op not in ('verify','revoke') then raise invalid_parameter_value; end if;
  -- Lock the relationship first so unlink and first-time verification serialize.
  perform 1 from public.account_holders h join public.people p on p.tenant_id=h.tenant_id and p.id=h.person_id
    where h.tenant_id=p_tenant and h.account_id=p_account and h.person_id=p_person
      and (p_op='revoke' or btrim(concat_ws(' ',p.first_name,p.last_name))<>'') for update of h;
  if not found then raise no_data_found; end if;
  select * into current_row from public.service_invoice_payers
    where tenant_id=p_tenant and account_id=p_account and person_id=p_person for update;
  if current_row.revision is distinct from p_expected then
    raise exception 'stale recipient' using errcode='PT409';
  end if;
  if (current_row.person_id is not null and current_row.revoked_at is null)=(p_op='verify') then
    return jsonb_build_object('verified',p_op='verify','revision',current_row.revision);
  end if;
  if p_op='verify' then
    insert into public.service_invoice_payers(tenant_id,account_id,person_id,verified_at,verified_by,revision)
      values(p_tenant,p_account,p_person,now(),p_actor,changed)
    on conflict(tenant_id,account_id,person_id) do update set
      verified_at=excluded.verified_at,verified_by=p_actor,revoked_at=null,revision=changed;
  else
    update public.service_invoice_payers set revoked_at=clock_timestamp(),revision=changed
      where tenant_id=p_tenant and account_id=p_account and person_id=p_person;
  end if;
  insert into public.service_invoice_payer_events(revision,tenant_id,account_id,person_id,actor_id,action)
    values(changed,p_tenant,p_account,p_person,p_actor,p_op);
  return jsonb_build_object('verified',p_op='verify','revision',changed);
end $$;
revoke all on function public.manage_service_invoice_payers(uuid,uuid,text,uuid,text,uuid,uuid) from public,anon,authenticated;
grant execute on function public.manage_service_invoice_payers(uuid,uuid,text,uuid,text,uuid,uuid) to service_role;
commit;
