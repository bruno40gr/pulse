begin;

-- The receipt timestamp remains the audit time. The business date may be earlier.
alter table public.contact_cash_receipts
  add column method text not null default 'Cash' check (method in ('Cash','Cheque','Bank transfer')),
  add column paid_on date,
  add column payer text,
  add column reference text,
  add column request_snapshot jsonb;

-- Apply with the account invitation and verified service payer tables installed.
-- Preserve the actual acceptance used at issue, including direct (non-draft) creation.
alter table public.contact_charges add column family_acceptance uuid, add column invoice_recipient jsonb;
create function public.require_invoice_acceptance() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if new.issued_at is null or (tg_op='UPDATE' and old.issued_at is not null) then return new; end if;
  select i.id into new.family_acceptance
  from public.account_invitations i
  join public.account_holders h using(tenant_id,account_id,person_id)
  join public.terms_versions v on v.tenant_id=i.tenant_id and v.version=i.terms_version
  where i.tenant_id=new.tenant_id and i.account_id=new.account_id
    and i.revoked_at is null and i.accepted_at<=least(new.issued_at,clock_timestamp())
    and i.accepted_terms_sha256=encode(sha256(convert_to(v.body_md,'UTF8')),'hex')
  order by i.accepted_at desc,i.id limit 1 for share of i,h,v;
  if not found then raise exception 'Family terms required' using errcode='PT412'; end if;
  return new;
end $$;
revoke all on function public.require_invoice_acceptance() from public,anon,authenticated,service_role;
create trigger invoice_acceptance before insert or update of issued_at on public.contact_charges
  for each row execute function public.require_invoice_acceptance();

-- Receipt attribution is independent of the bill-to contact. Never infer authority
-- from a name, previous receipt or card. Recheck under lock on every new receipt.
alter table public.contact_cash_receipts add column payer_person_id uuid;
create function public.verify_receipt_payer() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  select p.id,btrim(concat_ws(' ',p.first_name,p.last_name))
    into new.payer_person_id,new.payer
    from public.service_invoice_payers v
    join public.account_holders h using(tenant_id,account_id,person_id)
    join public.people p on p.tenant_id=v.tenant_id and p.id=v.person_id
    where v.tenant_id=new.tenant_id and v.account_id=new.account_id
      and v.person_id::text=new.request_snapshot->>'payerId'
      and v.verified_at<=now() and v.revoked_at is null
    for share of h,v,p;
  if not found or new.payer='' or new.payer is distinct from new.request_snapshot->>'payer' then
    raise exception 'Verified payer required' using errcode='PT403';
  end if;
  return new;
end $$;
revoke all on function public.verify_receipt_payer() from public,anon,authenticated,service_role;
create trigger receipt_payer before insert on public.contact_cash_receipts
  for each row execute function public.verify_receipt_payer();

-- Only the existing account-authorized gateway can invoke this helper.
-- Record only confirmed manual returns. This never dispatches money or creates
-- new debt. Match the original allocation even if a payer has since left.
create table public.contact_manual_returns (
  tenant_id uuid not null, account_id uuid not null, id uuid not null,
  receipt_id uuid not null, charge_id uuid not null, actor uuid not null,
  cents integer not null check (cents>0), returned_on date not null,
  reason text not null check (length(btrim(reason)) between 1 and 300),
  recorded_at timestamptz not null default now(),
  primary key(tenant_id,account_id,id),
  foreign key(tenant_id,account_id,receipt_id,charge_id)
    references public.contact_cash_allocations
);
alter table public.contact_manual_returns enable row level security;
revoke all on public.contact_manual_returns from public,anon,authenticated,service_role;

create function public.record_manual_return(p_tenant uuid,p_account uuid,p_actor uuid,p_action jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare
  previous public.contact_manual_returns;
  target uuid:=(p_action->>'id')::uuid;
  original uuid:=(p_action->>'receipt')::uuid;
  invoice uuid:=(p_action->>'invoice')::uuid;
  amount integer:=(p_action->>'cents')::integer;
  returned date:=(p_action->>'date')::date;
  explanation text:=btrim(p_action->>'reason');
  available integer;
begin
  perform public.operational_onboarding_owner(p_tenant,p_actor,'supabase');
  perform pg_advisory_xact_lock(hashtextextended(p_tenant::text || p_account::text, 0));
  select * into previous from public.contact_manual_returns
    where tenant_id=p_tenant and account_id=p_account and id=target;
  if found then
    if (previous.actor,previous.receipt_id,previous.charge_id,previous.cents,previous.returned_on,previous.reason)
      is distinct from (p_actor,original,invoice,amount,returned,explanation) then
      raise exception 'conflicting return retry' using errcode='P0001';
    end if;
    return;
  end if;
  select a.cents into available from public.contact_cash_allocations a
    join public.contact_cash_receipts r on (r.tenant_id,r.account_id,r.id)=(a.tenant_id,a.account_id,a.receipt_id)
    where a.tenant_id=p_tenant and a.account_id=p_account and a.receipt_id=original and a.charge_id=invoice
      and r.payer_person_id is not null and returned between r.paid_on and (now() at time zone 'America/Los_Angeles')::date
    for update of a;
  if not found or target is null or amount is null or amount<=0 or coalesce(length(explanation),0) not between 1 and 300
    or exists(select from public.contact_cash_receipts where tenant_id=p_tenant and account_id=p_account and id=target)
    or amount > available - (select coalesce(sum(cents),0) from public.contact_manual_returns
       where tenant_id=p_tenant and account_id=p_account and receipt_id=original and charge_id=invoice) then
    raise exception 'return exceeds available allocation or is invalid' using errcode='P0001';
  end if;
  insert into public.contact_manual_returns(tenant_id,account_id,id,receipt_id,charge_id,actor,cents,returned_on,reason)
    values(p_tenant,p_account,target,original,invoice,p_actor,amount,returned,explanation);
end $$;
revoke all on function public.record_manual_return(uuid,uuid,uuid,jsonb) from public,anon,authenticated,service_role;

create function public.record_contact_payment(p_tenant uuid, p_account uuid, p_actor uuid, p_action jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  receipt public.contact_cash_receipts;
  target uuid := (p_action->>'id')::uuid;
  learner uuid := (p_action->>'student')::uuid;
  invoice uuid := (p_action->>'invoice')::uuid;
  amount integer := (p_action->>'cents')::integer;
  paid_on_date date := (p_action->>'date')::date;
  outstanding bigint := 0;
  unallocated integer := amount;
  applied integer;
  balance record;
  actual jsonb := '[]'::jsonb;
begin
  perform public.operational_onboarding_owner(p_tenant,p_actor,'supabase');
  if target is null or amount is null or amount > 999999999
     or coalesce(p_action->>'method','') not in ('Cash','Cheque','Bank transfer')
     or length(p_action->>'payer') > 120 or length(p_action->>'reference') > 100
     or (p_action->>'method'='Cash' and coalesce(p_action->>'reference','')<>'')
     or not isfinite(paid_on_date) or paid_on_date < date '2000-01-01' or amount <= 0 or paid_on_date is null
     or paid_on_date > (now() at time zone 'America/Los_Angeles')::date
     or nullif(btrim(p_action->>'payer'),'') is null then
    raise exception 'invalid payment' using errcode='P0002';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_tenant::text || p_account::text, 0));
  if exists(select from public.contact_manual_returns where tenant_id=p_tenant and account_id=p_account and id=target) then
    raise exception 'conflicting receipt retry' using errcode='P0001';
  end if;
  select * into receipt from public.contact_cash_receipts
    where tenant_id=p_tenant and account_id=p_account and id=target;
  if found then
    if receipt.actor is distinct from p_actor or receipt.request_snapshot is distinct from p_action then
      raise exception 'conflicting receipt retry' using errcode='P0001';
    end if;
    return;
  end if;
  perform 1 from public.accounts where tenant_id=p_tenant and id=p_account for share;
  if not found then raise exception 'unknown account' using errcode='P0002'; end if;
  if learner is not null then
    perform 1 from public.students where tenant_id=p_tenant and account_id=p_account and id=learner for share;
    if not found then raise exception 'student moved' using errcode='P0002'; end if;
  end if;
  insert into public.contact_cash_receipts(tenant_id,account_id,id,actor,cents,scope_student,method,paid_on,payer,reference,request_snapshot)
    values(p_tenant,p_account,target,p_actor,amount,learner,p_action->>'method',paid_on_date,p_action->>'payer',
      nullif(p_action->>'reference',''),p_action);
  -- Recompute every line under the same lock as issuing invoices and legacy cash receipts.
  for balance in
    select c.id,c.cents-c.credit-coalesce(sum(a.cents),0) as owed
    from public.contact_charges c left join public.contact_cash_allocations a
      on (a.tenant_id,a.account_id,a.charge_id)=(c.tenant_id,c.account_id,c.id)
    where c.tenant_id=p_tenant and c.account_id=p_account and c.issued_at is not null
      and (learner is null or c.student_id=learner) and (invoice is null or c.id=invoice)
    group by c.tenant_id,c.account_id,c.id order by c.due,c.id
  loop
    outstanding := outstanding+balance.owed;
    applied := least(unallocated,balance.owed);
    if applied > 0 then
      actual := actual || jsonb_build_array(jsonb_build_object('charge',balance.id,'cents',applied));
      insert into public.contact_cash_allocations values(p_tenant,p_account,target,balance.id,applied);
      unallocated := unallocated-applied;
    end if;
  end loop;
  if unallocated <> 0 or outstanding is distinct from (p_action->>'expected')::bigint
    or actual is distinct from p_action->'allocations' then
    raise exception 'payment allocation changed' using errcode='P0001';
  end if;
end $$;
revoke all on function public.record_contact_payment(uuid,uuid,uuid,jsonb) from public,anon,authenticated,service_role;

create or replace function public.contact_invoice_workspace(p_tenant uuid, p_account uuid, p_actor uuid, p_action jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  result jsonb;
  existing jsonb;
  target uuid := (p_action->>'id')::uuid;
  prior public.contact_charges;
  selected uuid;
  recipient jsonb;
begin
  if p_action is not null then
    perform public.operational_onboarding_owner(p_tenant,p_actor,'supabase');
  end if;
  if p_action->>'kind' in ('create','issue') then
    perform pg_advisory_xact_lock(hashtextextended(p_tenant::text || p_account::text, 0));
    select * into prior from public.contact_charges
      where tenant_id=p_tenant and account_id=p_account and id=target for update;
    selected:=(p_action->>'payerId')::uuid;
    if prior.id is not null and (prior.issued_at is not null or p_action->>'kind'='create') and
        (prior.invoice_recipient->>'id') is distinct from selected::text then
      raise exception 'Conflicting invoice recipient' using errcode='P0001';
    end if;
    if prior.invoice_recipient is not null then
      if selected is not null and selected::text is distinct from prior.invoice_recipient->>'id' then
        raise exception 'Conflicting invoice recipient' using errcode='P0001';
      end if;
      selected:=(prior.invoice_recipient->>'id')::uuid;
    end if;
    if selected is not null then
      if prior.invoice_detail#>>'{serviceRecipient,id}' is not null or p_action#>>'{detail,serviceRecipient,id}' is not null
        then raise exception 'Conflicting invoice recipient' using errcode='P0001'; end if;
      select jsonb_build_object('id',v.person_id,'name',btrim(concat_ws(' ',p.first_name,p.last_name)))
        into recipient from public.service_invoice_payers v
        join public.account_holders h using(tenant_id,account_id,person_id)
        join public.people p on p.tenant_id=v.tenant_id and p.id=v.person_id
        where v.tenant_id=p_tenant and v.account_id=p_account and v.person_id=selected
          and v.revoked_at is null and v.verified_at<=now() for share of v,h,p;
      if not found or recipient->>'name'='' then raise exception 'Verified recipient required' using errcode='PT403'; end if;
    end if;
  end if;
  if p_action->>'kind' = 'create' then
    perform pg_advisory_xact_lock(hashtextextended(p_tenant::text || p_account::text, 0));
    select invoice_detail into existing from public.contact_charges
      where tenant_id=p_tenant and account_id=p_account and id=target;
    if found and existing is distinct from p_action->'detail' then
      raise exception 'conflicting invoice retry' using errcode='P0001';
    end if;
  end if;
  if p_action->>'kind'='return' then
    perform public.record_manual_return(p_tenant,p_account,p_actor,p_action);
    result := public.contact_billing(p_tenant,p_account,p_actor,null);
  elsif p_action->>'kind'='record' then
    perform public.record_contact_payment(p_tenant,p_account,p_actor,p_action);
    result := public.contact_billing(p_tenant,p_account,p_actor,null);
  else
    result := public.contact_billing(p_tenant,p_account,p_actor,p_action);
  end if;
  if p_action->>'kind' = 'create' and p_action ? 'detail' then
    update public.contact_charges set invoice_detail=p_action->'detail'
      where tenant_id=p_tenant and account_id=p_account and id=target and invoice_detail is null;
  end if;
  if recipient is not null and prior.invoice_recipient is null then
    update public.contact_charges set invoice_recipient=recipient where tenant_id=p_tenant and account_id=p_account
      and id=target and invoice_recipient is null;
    if not found then raise exception 'Invoice recipient changed' using errcode='P0001'; end if;
  end if;
  return result || jsonb_build_object('detailed',true,'manualPayments',true,'canBillTo',true,
    'receiptPayers',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'name',btrim(concat_ws(' ',p.first_name,p.last_name)))
      order by p.last_name,p.first_name,p.id)
      from public.service_invoice_payers v
      join public.account_holders h using(tenant_id,account_id,person_id)
      join public.people p on p.tenant_id=v.tenant_id and p.id=v.person_id
      where v.tenant_id=p_tenant and v.account_id=p_account and v.verified_at<=now() and v.revoked_at is null
        and btrim(concat_ws(' ',p.first_name,p.last_name))<>''),'[]'::jsonb),
    'charges',coalesce((select jsonb_agg(entry ||
      case when c.invoice_detail is null then '{}'::jsonb else jsonb_build_object('detail',c.invoice_detail) end ||
      case when c.invoice_recipient is null then '{}'::jsonb else jsonb_build_object(
        'payerId',c.invoice_recipient->>'id','recipient',c.invoice_recipient->>'name') end order by pos)
      from jsonb_array_elements(result->'charges') with ordinality as lines(entry,pos)
      join public.contact_charges c on c.tenant_id=p_tenant and c.account_id=p_account and c.id=(entry->>'id')::uuid),'[]'::jsonb),
    'transactions',coalesce((select jsonb_agg(jsonb_build_object('id',a.entry_id,'charge',a.charge_id,
      'date',a.business_date,'method',r.method,'payer',r.payer,'payerId',r.payer_person_id,'cents',a.cents)
      || case when a.cents>0 then jsonb_build_object('reference',r.reference) else
        jsonb_build_object('originalId',r.id,'recordedReturn',case when a.cumulative=a.allocated then 'full' else 'partial' end,
          'reference',a.reason,'receiptEligible',false) end
      order by a.business_date desc,a.logged desc,a.entry_id,a.charge_id)
      from (
        select x.receipt_id,x.charge_id,x.receipt_id entry_id,x.cents,coalesce(r0.paid_on,(r0.received_at at time zone 'America/Los_Angeles')::date) business_date,r0.received_at logged,
          null::bigint cumulative,x.cents allocated,null::text reason
        from public.contact_cash_allocations x join public.contact_cash_receipts r0
          on (r0.tenant_id,r0.account_id,r0.id)=(x.tenant_id,x.account_id,x.receipt_id)
        where x.tenant_id=p_tenant and x.account_id=p_account
        union all
        select f.receipt_id,f.charge_id,f.id,-f.cents,f.returned_on,f.recorded_at,
          sum(f.cents) over(partition by f.receipt_id,f.charge_id order by f.returned_on,f.recorded_at,f.id),x.cents,f.reason
        from public.contact_manual_returns f join public.contact_cash_allocations x using(tenant_id,account_id,receipt_id,charge_id)
        where f.tenant_id=p_tenant and f.account_id=p_account
      ) a join public.contact_cash_receipts r on r.tenant_id=p_tenant and r.account_id=p_account and r.id=a.receipt_id),'[]'::jsonb));
end $$;
revoke all on function public.contact_invoice_workspace(uuid,uuid,uuid,jsonb) from public,anon,authenticated;
-- Only the owner-checked workspace may dispatch to the legacy mutator.
revoke all on function public.contact_billing(uuid,uuid,uuid,jsonb) from service_role;
grant execute on function public.contact_invoice_workspace(uuid,uuid,uuid,jsonb) to service_role;
-- Older installations cannot accept a write through the new route.
create function public.write_verified_invoice(p_tenant uuid,p_account uuid,p_actor uuid,p_action jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
  perform public.operational_onboarding_owner(p_tenant,p_actor,'supabase');
  if coalesce(p_action->>'kind','') not in ('create','issue','record','return') then
    raise exception 'Unknown billing action' using errcode='P0002';
  end if;
  return public.contact_invoice_workspace(p_tenant,p_account,p_actor,p_action);
end $$;
revoke all on function public.write_verified_invoice(uuid,uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.write_verified_invoice(uuid,uuid,uuid,jsonb) to service_role;
-- A server running older billing SQL must never silently drop a selected recipient.
create function public.write_addressed_invoice(p_tenant uuid,p_account uuid,p_actor uuid,p_action jsonb)
returns jsonb language sql security definer set search_path='' as $$
  select public.write_verified_invoice(p_tenant,p_account,p_actor,p_action)
$$;
revoke all on function public.write_addressed_invoice(uuid,uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.write_addressed_invoice(uuid,uuid,uuid,jsonb) to service_role;
commit;
