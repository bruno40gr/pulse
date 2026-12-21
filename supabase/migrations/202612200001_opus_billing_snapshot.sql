-- Reviewed, dated USD snapshots only. No app write grants or native ledger entries.
begin;
create unique index opus_account_scope on public.accounts(tenant_id,id);
create unique index opus_student_scope on public.students(tenant_id,account_id,id);
create table public.opus_billing_snapshots (
  tenant_id uuid not null,
  account_id uuid not null,
  foreign key (tenant_id,account_id) references public.accounts(tenant_id,id),
  provenance text not null check (btrim(provenance) <> ''),
  as_of date not null,
  invoice_count integer not null check (invoice_count > 0),
  transaction_count integer not null check (transaction_count >= 0),
  balance_cents bigint not null check (balance_cents between 0 and 9007199254740991),
  reviewed boolean not null default false,
  primary key (tenant_id, account_id, as_of)
);
create table public.opus_billing_payers (
  tenant_id uuid not null, account_id uuid not null, as_of date not null,
  payer_id text not null check (btrim(payer_id) <> ''),
  mapping_evidence text not null check (btrim(mapping_evidence) <> ''),
  primary key (tenant_id,as_of,payer_id),
  unique (tenant_id,account_id,as_of,payer_id),
  foreign key (tenant_id,account_id,as_of) references public.opus_billing_snapshots
);
-- Unresolved evidence never enters the workspace or the native ledger.
create table public.opus_billing_holds (
  tenant_id uuid not null references public.tenants(id), as_of date not null,
  source_kind text not null check (source_kind in ('invoice','transaction')),
  source_id text not null check (btrim(source_id) <> ''), signed_cents integer,
  reason text not null check (btrim(reason) <> ''), provenance text not null check (btrim(provenance) <> ''),
  primary key (tenant_id,as_of,source_kind,source_id)
);
create table public.opus_billing_invoices (
  tenant_id uuid not null, account_id uuid not null, as_of date not null,
  invoice_id text not null check (btrim(invoice_id) <> ''),
  reference text not null check (btrim(reference) <> ''),
  payer_id text not null check (btrim(payer_id) <> ''),
  student_id uuid,
  foreign key (tenant_id,account_id,student_id) references public.students(tenant_id,account_id,id),
  foreign key (tenant_id,account_id,as_of,payer_id) references public.opus_billing_payers(tenant_id,account_id,as_of,payer_id),
  status text not null check (status in ('Open','Closed','Voided')),
  due date not null,
  total_cents integer check (total_cents >= 0),
  paid_cents integer not null check (paid_cents >= 0),
  remaining_cents integer not null check (remaining_cents >= 0),
  check (case when status='Open' then total_cents is not null and remaining_cents > 0
    and total_cents - paid_cents = remaining_cents
    else remaining_cents=0 and (total_cents is null or paid_cents <= total_cents) end),
  check (status <> 'Voided' or paid_cents=0),
  primary key (tenant_id, as_of, invoice_id),
  unique (tenant_id, account_id, as_of, invoice_id),
  foreign key (tenant_id, account_id, as_of) references public.opus_billing_snapshots
);
create table public.opus_billing_transactions (
  tenant_id uuid not null, account_id uuid not null, as_of date not null,
  transaction_id text not null check (btrim(transaction_id) <> ''),
  invoice_id text not null, payer_id text not null check (btrim(payer_id) <> ''),
  posted_at timestamptz not null, funded_at timestamptz,
  method text not null check (method in ('Credit Card','Cash','Check')),
  status text not null check (status in ('Successful','Failed')),
  cents integer not null check (cents <> 0),
  original_id text,
  foreign key (tenant_id,account_id,as_of,payer_id) references public.opus_billing_payers(tenant_id,account_id,as_of,payer_id),
  surcharge_cents integer check (surcharge_cents between 0 and cents),
  evidence text not null,
  check ((cents>0 and original_id is null and ((status='Failed' and evidence='failed_attempt') or
    (status='Successful' and evidence=case method when 'Credit Card' then 'matched_successful_card'
      when 'Check' then 'matched_recorded_check' else 'matched_recorded_cash' end))) or
    (method='Cash' and status='Successful' and surcharge_cents is null and
      ((cents<0 and evidence='cash_reversal') or (cents>0 and evidence='cash_original' and original_id is null)))),
  unique (tenant_id,as_of,original_id),
  foreign key (tenant_id,as_of,original_id) references public.opus_billing_transactions deferrable initially deferred,
  primary key (tenant_id, as_of, transaction_id),
  foreign key (tenant_id, account_id, as_of, invoice_id)
    references public.opus_billing_invoices(tenant_id, account_id, as_of, invoice_id)
);
create index opus_billing_transactions_account on public.opus_billing_transactions(tenant_id,account_id,as_of,invoice_id);
alter table public.opus_billing_snapshots enable row level security;
alter table public.opus_billing_payers enable row level security;
alter table public.opus_billing_holds enable row level security;
revoke all on public.opus_billing_payers, public.opus_billing_holds from public,anon,authenticated,service_role;
alter table public.opus_billing_invoices enable row level security;
alter table public.opus_billing_transactions enable row level security;
revoke all on public.opus_billing_snapshots, public.opus_billing_invoices, public.opus_billing_transactions
  from public, anon, authenticated, service_role;

create function public.read_opus_billing(p_tenant uuid, p_account uuid, p_as_of date)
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
      'remainingCents',remaining_cents) order by due desc,invoice_id) from invoices),
    'transactions',coalesce((select jsonb_agg(jsonb_build_object('id',transaction_id,'charge',invoice_id,
      'payerId',payer_id,'source','opus1','sourceStatus',status,'date',posted_at,'postedDate',posted_at,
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
    and not exists (select 1 from payments r left join payments o on o.transaction_id=r.original_id
      where r.original_id is not null and (o.evidence is distinct from 'cash_original' or o.invoice_id<>r.invoice_id
        or o.payer_id<>r.payer_id or o.cents::bigint + r.cents<>0 or o.posted_at>r.posted_at))
    and not exists (select 1 from invoices i where i.paid_cents <> coalesce((select sum(t.cents) from payments t
      where t.invoice_id=i.invoice_id and t.evidence in ('matched_successful_card','matched_recorded_check','matched_recorded_cash')),0))
$$;
revoke all on function public.read_opus_billing(uuid,uuid,date) from public,anon,authenticated;
grant execute on function public.read_opus_billing(uuid,uuid,date) to service_role;
commit;