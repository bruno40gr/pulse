begin;

-- The receipt timestamp remains the audit time. The business date may be earlier.
alter table public.contact_cash_receipts
  add column method text not null default 'Cash' check (method in ('Cash','Cheque','Bank transfer')),
  add column paid_on date,
  add column payer text,
  add column reference text,
  add column request_snapshot jsonb;

-- Only the existing account-authorized gateway can invoke this helper.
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
begin
  if p_action->>'kind' = 'create' then
    perform pg_advisory_xact_lock(hashtextextended(p_tenant::text || p_account::text, 0));
    select invoice_detail into existing from public.contact_charges
      where tenant_id=p_tenant and account_id=p_account and id=target;
    if found and existing is distinct from p_action->'detail' then
      raise exception 'conflicting invoice retry' using errcode='P0001';
    end if;
  end if;
  if p_action->>'kind'='record' then
    perform public.record_contact_payment(p_tenant,p_account,p_actor,p_action);
    result := public.contact_billing(p_tenant,p_account,p_actor,null);
  else
    result := public.contact_billing(p_tenant,p_account,p_actor,p_action);
  end if;
  if p_action->>'kind' = 'create' and p_action ? 'detail' then
    update public.contact_charges set invoice_detail=p_action->'detail'
      where tenant_id=p_tenant and account_id=p_account and id=target and invoice_detail is null;
  end if;
  return result || jsonb_build_object('detailed',true,'manualPayments',true,
    'charges',coalesce((select jsonb_agg(case when c.invoice_detail is null then entry else
      entry || jsonb_build_object('detail',c.invoice_detail) end order by pos)
      from jsonb_array_elements(result->'charges') with ordinality as lines(entry,pos)
      join public.contact_charges c on c.tenant_id=p_tenant and c.account_id=p_account and c.id=(entry->>'id')::uuid),'[]'::jsonb),
    'transactions',coalesce((select jsonb_agg(jsonb_build_object('id',a.receipt_id,'charge',a.charge_id,
      'date',coalesce(r.paid_on,(r.received_at at time zone 'America/Los_Angeles')::date),
      'method',r.method,'payer',r.payer,'reference',r.reference,'cents',a.cents)
      order by coalesce(r.paid_on,(r.received_at at time zone 'America/Los_Angeles')::date) desc,r.received_at desc,a.charge_id)
      from public.contact_cash_allocations a join public.contact_cash_receipts r
      on (r.tenant_id,r.account_id,r.id)=(a.tenant_id,a.account_id,a.receipt_id)
      where a.tenant_id=p_tenant and a.account_id=p_account),'[]'::jsonb));
end $$;
revoke all on function public.contact_invoice_workspace(uuid,uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.contact_invoice_workspace(uuid,uuid,uuid,jsonb) to service_role;
commit;
