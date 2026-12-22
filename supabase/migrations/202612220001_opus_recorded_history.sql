-- Empty snapshot store only. Owner FK remains authoritative; actor never grants access.
begin;
lock table public.opus_billing_snapshots, public.opus_billing_transactions in access exclusive mode;
do $$ begin
  if exists(table public.opus_billing_snapshots) then raise exception 'Expected empty billing store'; end if;
end $$;
alter table public.opus_billing_invoices add column closed_at timestamptz;
alter table public.opus_billing_transactions
  add column actor_id text not null check (btrim(actor_id)<>''),
  drop constraint opus_billing_transactions_status_check,
  drop constraint opus_billing_transactions_check1,
  add constraint reviewed_transaction check (
    (status in ('Failed','Successful') and cents>0 and original_id is null and ((status='Failed' and evidence='failed_attempt') or
    (status='Successful' and evidence=case method when 'Credit Card' then 'matched_successful_card'
      when 'Check' then 'matched_recorded_check' else 'matched_recorded_cash' end))) or
    (method='Cash' and (status='Successful' or (status='Refunded' and evidence='cash_original')) and surcharge_cents is null and
      ((cents<0 and evidence='cash_reversal') or (cents>0 and evidence='cash_original' and original_id is null)))
    or (method='Credit Card' and (
      (evidence='card_original' and cents>0 and status in ('Refunded','Partially Refunded') and original_id is null)
      or (evidence='card_reversal' and cents<0 and status='Successful' and original_id is not null))));
create or replace function public.read_opus_billing(p_tenant uuid, p_account uuid, p_as_of date)
returns jsonb language sql stable security definer set search_path = '' as $$
  with invoices as (
    select i.* from public.opus_billing_invoices i
    where (i.tenant_id,i.account_id,i.as_of)=(p_tenant,p_account,p_as_of)
  ), payments as (
    select t.* from public.opus_billing_transactions t
    where (t.tenant_id,t.account_id,t.as_of)=(p_tenant,p_account,p_as_of)
  )
  select jsonb_build_object('tenant',s.tenant_id,'account',s.account_id,'asOf',s.as_of,
    'name',a.name,'expectedBalance',s.balance_cents,'invoiceCount',s.invoice_count,'transactionCount',s.transaction_count,
    'students',coalesce((select jsonb_agg(jsonb_build_object('id',st.id,'name',concat_ws(' ',p.first_name,p.last_name)) order by st.id)
      from public.students st join public.people p on p.id=st.person_id and p.tenant_id=p_tenant
      where st.account_id=p_account and st.tenant_id=p_tenant and st.id in (select student_id from invoices)),'[]'::jsonb),
    'invoices',(select jsonb_agg(jsonb_build_object('id',invoice_id,'reference',reference,'student',student_id,
      'payerId',payer_id,'status',status,'due',due,'totalCents',total_cents,'recordedPaidCents',paid_cents,
      'remainingCents',remaining_cents,'closedAt',closed_at) order by due desc,invoice_id) from invoices),
    'transactions',coalesce((select jsonb_agg(jsonb_build_object('id',transaction_id,'charge',invoice_id,
      'payerId',case when actor_id=payer_id then actor_id end,'differentActor',actor_id<>payer_id,
      'originalId',original_id,'settlementVerified',false,'source','opus1','sourceStatus',status,'date',posted_at,'postedDate',posted_at,
      'fundedDate',funded_at,'method',method,'cents',cents,'surchargeCents',surcharge_cents,
      'receiptEligible',evidence='matched_successful_card','evidence',evidence,
      'cashHistory',case evidence when 'cash_reversal' then jsonb_strip_nulls(jsonb_build_object(
        'kind','reversal','originalId',original_id,'cashReturnVerified',false))
        when 'cash_original' then jsonb_build_object('kind','original','reversalId',
          (select r.transaction_id from payments r where r.original_id=tx.transaction_id)) end)
      order by posted_at desc,transaction_id) from payments tx),'[]'::jsonb))
  from public.opus_billing_snapshots s join public.accounts a on a.id=s.account_id and a.tenant_id=s.tenant_id
  where (s.tenant_id,s.account_id,s.as_of)=(p_tenant,p_account,p_as_of) and s.reviewed
    and s.invoice_count=(select count(*) from invoices) and s.transaction_count=(select count(*) from payments)
    and s.balance_cents=(select sum(remaining_cents) from invoices)
    and not exists (select 1 from public.opus_billing_holds h where h.tenant_id=p_tenant and h.as_of=p_as_of and
      ((h.source_kind='invoice' and h.source_id in (select invoice_id from invoices)) or
       (h.source_kind='transaction' and h.source_id in (select transaction_id from payments))))
    and not exists (select 1 from payments where (posted_at at time zone 'America/Los_Angeles')::date > p_as_of
      or (funded_at at time zone 'America/Los_Angeles')::date > p_as_of)
    and not exists (select from payments t join invoices i using(invoice_id)
      where t.payer_id<>i.payer_id or (t.evidence like 'card_%' and i.status not in ('Closed','Voided'))
        or (t.evidence like 'cash_%' and (i.status<>'Voided' or i.total_cents is distinct from abs(t.cents::bigint))))
    and not exists (select from payments r left join payments o on o.transaction_id=r.original_id
      where r.original_id is not null and (o.evidence is distinct from replace(r.evidence,'reversal','original')
        or o.invoice_id<>r.invoice_id or o.actor_id<>r.actor_id or o.method<>r.method or o.posted_at>r.posted_at
        or case when o.status='Partially Refunded' then o.cents::bigint+r.cents<=0 else o.cents::bigint+r.cents<>0 end))
    and not exists (select from payments o where o.evidence in ('card_original','cash_original')
      and not exists(select from payments r where r.original_id=o.transaction_id))
    and not exists (select from invoices i where (i.status='Closed' and i.paid_cents<>coalesce(i.total_cents,0))
      or i.paid_cents<>coalesce((select sum(t.cents) from payments t where t.invoice_id=i.invoice_id
        and t.status<>'Failed' and t.evidence not in ('cash_original','cash_reversal')),0))
$$;
revoke all on function public.read_opus_billing(uuid,uuid,date) from public,anon,authenticated;
grant execute on function public.read_opus_billing(uuid,uuid,date) to service_role;
commit;