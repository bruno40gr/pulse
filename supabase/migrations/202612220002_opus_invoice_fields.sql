-- Optional, display-only evidence. No effect on ownership, balances, or receipt eligibility.
begin;
create table public.opus_invoice_fields (
  tenant_id uuid not null, account_id uuid not null, as_of date not null,
  invoice_id text not null, payer_id text not null, person_id uuid not null,
  student_ids uuid[] not null, client_ids text[] not null, description text,
  subscription_refs text[] not null,
  primary key (tenant_id,as_of,invoice_id),
  foreign key (tenant_id,account_id,as_of,invoice_id)
    references public.opus_billing_invoices(tenant_id,account_id,as_of,invoice_id),
  foreign key (tenant_id,account_id,as_of,payer_id)
    references public.opus_billing_payers(tenant_id,account_id,as_of,payer_id),
  check (cardinality(student_ids)=cardinality(client_ids) and cardinality(student_ids)<=3),
  check (cardinality(subscription_refs)<=3),
  check (description is null or (cardinality(student_ids)>0 and length(btrim(description)) between 1 and 256
    and description !~ '[[:cntrl:]]'))
);
alter table public.opus_invoice_fields enable row level security;
revoke all on public.opus_invoice_fields from public,anon,authenticated,service_role;
create or replace function public.read_opus_billing(p_tenant uuid, p_account uuid, p_as_of date)
returns jsonb language sql stable security definer set search_path = '' as $$
  with base as (
    select i.* from public.opus_billing_invoices i
    where (i.tenant_id,i.account_id,i.as_of)=(p_tenant,p_account,p_as_of)
  ), invoices as (
    select i.*, holder.recipient, names.students,
      case when names.students is not null then f.description end as description
    from base i
    left join public.opus_invoice_fields f using (tenant_id,account_id,as_of,invoice_id,payer_id)
    left join lateral (
      select nullif(btrim(concat_ws(' ',p.first_name,p.last_name)),'') recipient
      from public.people p where p.tenant_id=p_tenant and p.id=f.person_id and exists (
        select from public.account_holders h where h.tenant_id=p_tenant and h.account_id=p_account and h.person_id=p.id)
    ) holder on true
    left join lateral (
      select array_agg(btrim(concat_ws(' ',p.first_name,p.last_name)) order by x.ord) students
      from unnest(f.student_ids,f.client_ids) with ordinality x(student,client,ord)
      join public.students st on st.id=x.student and st.account_id=p_account and st.tenant_id=p_tenant
      join public.people p on p.id=st.person_id and p.tenant_id=p_tenant and p.custom_fields->>'external_id'=x.client
      where btrim(concat_ws(' ',p.first_name,p.last_name))<>'' and not exists (
        select from public.students other join public.people op on op.id=other.person_id and op.tenant_id=p_tenant
        where other.account_id=p_account and other.tenant_id=p_tenant and other.id<>st.id
          and op.custom_fields->>'external_id'=x.client)
      having count(distinct st.id)=cardinality(f.student_ids) and count(*)>0
    ) names on i.student_id is null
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
      'recipient',recipient,'studentNames',students,'description',description,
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
