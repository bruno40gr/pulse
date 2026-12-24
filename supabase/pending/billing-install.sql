-- Odeon production (jbrntsxmibfldocsuslt). Run the entire file once.
-- Six Billing migrations from 01ab71ac, with one transaction and checks.
-- This creates database objects. No invoice import, charge or payment.
-- Alternative to applying the individual files. Do not run both.
begin;
set local lock_timeout = '3s';
set local statement_timeout = '45s';
do $preflight$
declare failures text;
begin
-- Before ALL SIX Billing migrations, starting with 202612150001_contact_billing.
-- One SELECT. Inspects PostgreSQL metadata only. No customer rows or secrets.
-- Run in the Odeon SQL Editor. Return the results grid only.
-- A clear result checks prerequisites, not migration execution or balances.
with required_columns(rel,fields,kind) as (values
 ('students','id tenant_id account_id','uuid'),
 ('native_enrollment_identities','tenant_id account_id student_id enrollment_id','uuid'),
 ('enrollments','id tenant_id student_id','uuid'),
 ('enrollments','status service_type plan_name','text'),
 ('enrollments','custom_fields','jsonb'),
 ('accounts','id tenant_id','uuid'),
 ('accounts','name','text'),
 ('students','person_id','uuid'),
 ('people','id tenant_id','uuid'),
 ('people','first_name last_name','text')
), required_keys(rel,cols) as (values
 ('students',array['account_id','id','tenant_id']),
 ('accounts',array['id']),
 ('students',array['id']),
 ('native_enrollment_identities',array['enrollment_id'])
), checks(label,ok) as (
 select 'PostgreSQL 14 or newer', current_setting('server_version_num')::int>=140000
 union all select 'btree_gist available',exists(select from pg_available_extensions where name='btree_gist')
 union all select 'Role '||r,to_regrole(r) is not null from unnest(array['anon','authenticated','service_role']) r
 union all select rel||'.'||f||' expected '||kind,exists(
   select from pg_attribute where attrelid=to_regclass('public.'||rel)
     and attname=f and not attisdropped and atttypid=to_regtype(kind))
 from required_columns cross join lateral unnest(string_to_array(fields,' ')) f
 union all select rel||' unique key ('||array_to_string(cols,', ')||')',exists(
   select from pg_index i where indrelid=to_regclass('public.'||rel)
     and indisvalid and indisunique and indimmediate and indpred is null and indexprs is null
     and array(select a.attname::text from unnest(i.indkey) with ordinality k(num,pos)
       join pg_attribute a on a.attrelid=i.indrelid and a.attnum=k.num
       where k.pos<=i.indnkeyatts order by a.attname::text collate "C")=cols)
 from required_keys
 union all select 'Unused relation name '||n,to_regclass('public.'||n) is null
 from unnest(array['contact_charges','contact_cash_receipts','contact_cash_allocations','contact_cash_charge',
 'billing_native_scope','contact_billing_terms','contact_billing_periods',
 'contact_tuition_coverage','contact_tuition_invoice','contact_tuition_totals','contact_tuition_lines']) n
 union all select 'Unused function name '||n,not exists(select from pg_proc
   where pronamespace='public'::regnamespace and proname=n)
 from unnest(array['contact_billing','contact_invoice_workspace',
 'guard_billing_period','guard_tuition_coverage','claim_contact_tuition',
 'protect_contact_billing_history','review_contact_period','issue_contact_tuition',
 'create_contact_tuition','review_contact_migration','preview_contact_reconciliation']) n
)

select string_agg(label, ', ') into failures from checks where ok is not true;
if failures is not null then raise exception 'Billing prerequisites failed: %', failures; end if;
end $preflight$;

-- 202612150001_contact_billing.sql
-- USD minor units. Account ownership uses students.account_id, never display links.

create table public.contact_charges (
  tenant_id uuid not null,
  account_id uuid not null references public.accounts(id) on delete restrict,
  id uuid not null,
  student_id uuid references public.students(id) on delete restrict,
  description text not null check (length(btrim(description)) between 1 and 120),
  cents integer not null check (cents between 1 and 999999999),
  credit integer not null check (credit >= 0 and credit < cents),
  due date not null,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  issued_at timestamptz,
  issued_by uuid,
  primary key (tenant_id, account_id, id)
);
alter table public.contact_charges enable row level security;
revoke all on public.contact_charges from public, anon, authenticated, service_role;

-- A cash receipt can cover several invoices. Never accept card details.
create table public.contact_cash_receipts (
  tenant_id uuid not null,
  account_id uuid not null,
  id uuid not null,
  actor uuid not null,
  received_at timestamptz not null default now(),
  cents integer not null check (cents between 1 and 999999999),
  scope_student uuid,
  primary key (tenant_id,account_id,id)
);
create table public.contact_cash_allocations (
  tenant_id uuid not null,
  account_id uuid not null,
  receipt_id uuid not null,
  charge_id uuid not null,
  cents integer not null check (cents > 0),
  primary key (tenant_id,account_id,receipt_id,charge_id),
  foreign key (tenant_id,account_id,receipt_id) references public.contact_cash_receipts,
  foreign key (tenant_id,account_id,charge_id) references public.contact_charges
);
alter table public.contact_cash_receipts enable row level security;
alter table public.contact_cash_allocations enable row level security;
revoke all on public.contact_cash_receipts, public.contact_cash_allocations from public,anon,authenticated,service_role;
create index contact_cash_charge on public.contact_cash_allocations(tenant_id,account_id,charge_id);

create function public.contact_billing(p_tenant uuid, p_account uuid, p_actor uuid, p_action jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  receipt public.contact_cash_receipts;
  balance record;
  unallocated integer;
  applied integer;
  account_name text;
  item public.contact_charges;
  target uuid := (p_action->>'id')::uuid;
  learner uuid := (p_action->>'student')::uuid;
begin
  select name into account_name from public.accounts where tenant_id=p_tenant and id=p_account;
  if not found then raise exception 'unknown account' using errcode='P0002'; end if;
  if p_action is not null then
    if p_actor is null then raise exception 'missing actor'; end if;
    perform pg_advisory_xact_lock(hashtextextended(p_tenant::text || p_account::text, 0));
    select * into item from public.contact_charges where tenant_id=p_tenant and account_id=p_account and id=target;
    if p_action->>'kind'='create' then
      if learner is not null then
        perform 1 from public.students where tenant_id=p_tenant and account_id=p_account and id=learner for share;
        if not found then raise exception 'wrong student' using errcode='P0002'; end if;
      end if;
      if item.id is null then
        insert into public.contact_charges(tenant_id,account_id,id,student_id,description,cents,credit,due,created_by,issued_at,issued_by)
        values(p_tenant,p_account,target,learner,p_action->>'description',(p_action->>'cents')::integer,
          (p_action->>'credit')::integer,(p_action->>'due')::date,p_actor,
          case when p_action->>'draft'='false' then now() end, case when p_action->>'draft'='false' then p_actor end);
      elsif (item.student_id,item.description,item.cents,item.credit,item.due,item.created_by,item.issued_at is null)
        is distinct from (learner,p_action->>'description',(p_action->>'cents')::integer,(p_action->>'credit')::integer,
          (p_action->>'due')::date,p_actor,(p_action->>'draft')::boolean) then
        raise exception 'conflicting retry' using errcode='P0001';
      end if;
    elsif p_action->>'kind'='issue' and item.id is not null then
      if item.student_id is not null then
        perform 1 from public.students where tenant_id=p_tenant and account_id=p_account and id=item.student_id for share;
        if not found then raise exception 'student moved' using errcode='P0002'; end if;
      end if;
      update public.contact_charges set issued_at=now(),issued_by=p_actor
        where tenant_id=p_tenant and account_id=p_account and id=target and issued_at is null;
    elsif p_action->>'kind'='cash' then
      unallocated := (p_action->>'cents')::integer;
      select * into receipt from public.contact_cash_receipts
        where tenant_id=p_tenant and account_id=p_account and id=target;
      if found then
        if (receipt.actor,receipt.cents,receipt.scope_student) is distinct from (p_actor,unallocated,learner) then
          raise exception 'conflicting retry' using errcode='P0001';
        end if;
      else
        insert into public.contact_cash_receipts(tenant_id,account_id,id,actor,cents,scope_student)
          values(p_tenant,p_account,target,p_actor,unallocated,learner);
        -- Reject stale confirmations. A concurrent payment must not spill onto another bill.
        if (p_action->>'expected')::bigint is distinct from (
          select coalesce(sum(c.cents-c.credit-coalesce((select sum(a.cents) from public.contact_cash_allocations a
            where a.tenant_id=p_tenant and a.account_id=p_account and a.charge_id=c.id),0)),0)
          from public.contact_charges c where c.tenant_id=p_tenant and c.account_id=p_account and c.issued_at is not null
            and (learner is null or c.student_id=learner)
        ) then raise exception 'balance changed' using errcode='P0001'; end if;
        for balance in select c.id,c.cents-c.credit-coalesce(sum(a.cents),0) as owed
          from public.contact_charges c left join public.contact_cash_allocations a
            on a.tenant_id=c.tenant_id and a.account_id=c.account_id and a.charge_id=c.id
          where c.tenant_id=p_tenant and c.account_id=p_account and c.issued_at is not null
            and (learner is null or c.student_id=learner)
          group by c.tenant_id,c.account_id,c.id order by c.due,c.issued_at,c.id
        loop
          exit when unallocated=0;
          applied := least(balance.owed,unallocated);
          if applied>0 then
            insert into public.contact_cash_allocations values(p_tenant,p_account,target,balance.id,applied);
            unallocated := unallocated-applied;
          end if;
        end loop;
        if unallocated<>0 then raise exception 'exceeds balance' using errcode='P0001'; end if;
      end if;
    else raise exception 'invalid action' using errcode='P0002';
    end if;
  end if;
  return jsonb_build_object('name',account_name,
    'students',coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'name',concat_ws(' ',p.first_name,p.last_name)) order by p.first_name,s.id)
      from public.students s join public.people p on p.id=s.person_id and p.tenant_id=p_tenant
      where s.tenant_id=p_tenant and s.account_id=p_account),'[]'::jsonb),
    'charges',coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'student',c.student_id,'description',c.description,
      'cents',c.cents,'credit',c.credit,'due',c.due,'draft',c.issued_at is null,'paid',coalesce((select sum(a.cents) from public.contact_cash_allocations a
        where a.tenant_id=c.tenant_id and a.account_id=c.account_id and a.charge_id=c.id),0)) order by c.created_at desc)
      from public.contact_charges c where c.tenant_id=p_tenant and c.account_id=p_account),'[]'::jsonb));
end $$;
revoke all on function public.contact_billing(uuid,uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.contact_billing(uuid,uuid,uuid,jsonb) to service_role;

-- 202612160001_contact_invoice_workspace.sql
alter table public.contact_charges add column invoice_detail jsonb;

-- Keep the original account lock, validation, cash allocation and retry rules.
create function public.contact_invoice_workspace(p_tenant uuid, p_account uuid, p_actor uuid, p_action jsonb)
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
  result := public.contact_billing(p_tenant,p_account,p_actor,p_action);
  if p_action->>'kind' = 'create' and p_action ? 'detail' then
    update public.contact_charges set invoice_detail=p_action->'detail'
      where tenant_id=p_tenant and account_id=p_account and id=target and invoice_detail is null;
  end if;
  return result || jsonb_build_object('detailed',true,
    'charges',coalesce((select jsonb_agg(case when c.invoice_detail is null then entry else
      entry || jsonb_build_object('detail',c.invoice_detail) end order by pos)
      from jsonb_array_elements(result->'charges') with ordinality as lines(entry,pos)
      join public.contact_charges c on c.tenant_id=p_tenant and c.account_id=p_account and c.id=(entry->>'id')::uuid),'[]'::jsonb),
    'transactions',coalesce((select jsonb_agg(jsonb_build_object('id',a.receipt_id,'charge',a.charge_id,
      'date',r.received_at,'cents',a.cents) order by r.received_at desc,a.charge_id)
      from public.contact_cash_allocations a join public.contact_cash_receipts r
      on (r.tenant_id,r.account_id,r.id)=(a.tenant_id,a.account_id,a.receipt_id)
      where a.tenant_id=p_tenant and a.account_id=p_account),'[]'::jsonb));
end $$;
revoke all on function public.contact_invoice_workspace(uuid,uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.contact_invoice_workspace(uuid,uuid,uuid,jsonb) to service_role;

-- 202612240001_contact_billing_periods.sql
-- Prepared only. No backfill or application write grants. Dates are local
-- calendar dates and every end is exclusive. Only verified native subscriptions.

create extension if not exists btree_gist;

create unique index billing_native_scope on public.native_enrollment_identities
  (tenant_id, account_id, student_id, enrollment_id);

-- One terms snapshot per native subscription. A successor starts exactly
-- where its predecessor ends. Closing a term cannot truncate recorded periods.
create table public.contact_billing_terms (
  tenant_id uuid not null,
  account_id uuid not null,
  student_id uuid not null,
  enrollment_id uuid primary key,
  previous_enrollment_id uuid unique,
  starts_on date not null,
  ends_before date,
  cycle_anchor date not null,
  cadence text not null check (cadence in ('Monthly','Weekly','Every two weeks')),
  plan_id text not null check (btrim(plan_id) <> ''),
  setup_revision bigint not null check (setup_revision >= 0),
  rate_cents integer not null check (rate_cents between 0 and 999999999),
  basis text not null,
  first_period text not null,
  check ((basis='Fixed amount' and first_period in ('Full amount','Prorate by calendar days','Prorate by scheduled lessons'))
      or (basis='Per scheduled lesson' and first_period in ('Full amount','Remaining scheduled lessons'))),
  verified_by uuid not null,
  evidence text not null check (btrim(evidence) <> ''),
  verified_at timestamptz not null default now(),
  check (isfinite(starts_on) and isfinite(cycle_anchor) and cycle_anchor <= starts_on),
  check (ends_before is null or (isfinite(ends_before) and ends_before > starts_on)),
  foreign key (tenant_id,account_id,student_id)
    references public.students(tenant_id,account_id,id),
  foreign key (tenant_id,account_id,student_id,enrollment_id)
    references public.native_enrollment_identities(tenant_id,account_id,student_id,enrollment_id),
  unique (tenant_id,account_id,student_id,enrollment_id,ends_before),
  foreign key (tenant_id,account_id,student_id,previous_enrollment_id,starts_on)
    references public.contact_billing_terms(tenant_id,account_id,student_id,enrollment_id,ends_before)
);

create table public.contact_billing_periods (
  id uuid primary key,
  enrollment_id uuid not null references public.contact_billing_terms,
  cycle_number integer not null check (cycle_number between 0 and 11999),
  service_start date not null,
  service_end date not null,
  issue_date date not null check (isfinite(issue_date)),
  verified_by uuid not null,
  evidence text not null check (btrim(evidence) <> ''),
  verified_at timestamptz not null default now(),
  check (isfinite(service_start) and isfinite(service_end) and service_start < service_end),
  unique (enrollment_id,cycle_number),
  exclude using gist (enrollment_id with =, daterange(service_start,service_end,'[)') with &&)
);

-- One invoice may cover several subscriptions or periods. Distinct fee and
-- product purchases stay outside tuition coverage. Settlement never frees it.
create table public.contact_tuition_coverage (
  period_id uuid not null references public.contact_billing_periods,
  tenant_id uuid not null,
  account_id uuid not null,
  invoice_id uuid not null,
  service_start date not null,
  service_end date not null,
  claim_id uuid primary key,
  foreign key (tenant_id,account_id,invoice_id) references public.contact_charges,
  check (service_start < service_end),
  exclude using gist (period_id with =, daterange(service_start,service_end,'[)') with &&)
);
create index contact_tuition_invoice on public.contact_tuition_coverage(tenant_id,account_id,invoice_id);

create function public.guard_billing_period() returns trigger
language plpgsql set search_path = '' as $$
declare
  terms public.contact_billing_terms;
  first_day date;
  next_day date;
  days integer;
begin
  if tg_table_name = 'contact_billing_terms' then
    if old.ends_before is not null or new.ends_before is null
       or (to_jsonb(old) - 'ends_before') <> (to_jsonb(new) - 'ends_before') then
      raise exception 'Only an open term may be closed';
    end if;
    if exists (select from public.contact_billing_periods
               where enrollment_id = old.enrollment_id and service_end > new.ends_before) then
      raise exception 'Resolve existing billing periods before changing terms';
    end if;
    return new;
  end if;

  select * into strict terms from public.contact_billing_terms
    where enrollment_id = new.enrollment_id for update;
  if terms.cadence = 'Monthly' then
    -- Always advance from the anchor. Jan 31 -> Feb 28 -> Mar 31.
    first_day := terms.cycle_anchor + make_interval(months => new.cycle_number);
    next_day := terms.cycle_anchor + make_interval(months => new.cycle_number + 1);
  else
    days := case terms.cadence when 'Weekly' then 7 else 14 end;
    first_day := terms.cycle_anchor + days * new.cycle_number;
    next_day := first_day + days;
  end if;
  if new.service_start <> greatest(first_day,terms.starts_on)
     or new.service_end <> least(next_day,terms.ends_before) then
    raise exception 'Service period disagrees with verified subscription terms';
  end if;
  return new;
end $$;
create trigger billing_term_close before update on public.contact_billing_terms
  for each row execute function public.guard_billing_period();
create trigger billing_period_check before insert on public.contact_billing_periods
  for each row execute function public.guard_billing_period();

create function public.guard_tuition_coverage() returns trigger
language plpgsql set search_path = '' as $$
begin
  perform 1 from public.contact_billing_periods p
    join public.contact_billing_terms t using (enrollment_id)
    join public.contact_charges c on c.tenant_id=t.tenant_id and c.account_id=t.account_id
    where p.id=new.period_id and c.id=new.invoice_id
      and c.tenant_id=new.tenant_id and c.account_id=new.account_id
      and (c.student_id is null or c.student_id=t.student_id)
      and c.issued_at is not null
      and new.service_start >= p.service_start and new.service_end <= p.service_end
    for share of c,p;
  if not found then raise exception 'Check issued invoice, student and service dates'; end if;
  return new;
end $$;
create trigger tuition_coverage_check before insert on public.contact_tuition_coverage
  for each row execute function public.guard_tuition_coverage();

alter table public.contact_billing_terms enable row level security;
alter table public.contact_billing_periods enable row level security;
alter table public.contact_tuition_coverage enable row level security;
revoke all on public.contact_billing_terms, public.contact_billing_periods,
  public.contact_tuition_coverage from public,anon,authenticated,service_role;
revoke all on function public.guard_billing_period(), public.guard_tuition_coverage()
  from public,anon,authenticated,service_role;

-- Private primitive for a future atomic invoice command. An exact retry
-- returns false. Any change to the claim or its scope must raise an error.
create function public.claim_contact_tuition(
  p_claim uuid, p_period uuid, p_tenant uuid, p_account uuid,
  p_invoice uuid, p_start date, p_end date
) returns boolean language plpgsql security invoker set search_path = '' as $$
begin
  insert into public.contact_tuition_coverage
    (claim_id,period_id,tenant_id,account_id,invoice_id,service_start,service_end)
    values (p_claim,p_period,p_tenant,p_account,p_invoice,p_start,p_end)
    on conflict (claim_id) do nothing;
  if found then return true; end if;
  if exists (select from public.contact_tuition_coverage
    where claim_id=p_claim and period_id=p_period and tenant_id=p_tenant
      and account_id=p_account and invoice_id=p_invoice
      and service_start=p_start and service_end=p_end) then return false; end if;
  raise exception 'Conflicting tuition coverage retry';
end $$;
revoke all on function public.claim_contact_tuition(uuid,uuid,uuid,uuid,uuid,date,date)
  from public,anon,authenticated,service_role;

create function public.protect_contact_billing_history() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'Billing history is immutable';
end $$;
revoke all on function public.protect_contact_billing_history()
  from public,anon,authenticated,service_role;
create trigger keep_billing_terms before delete on public.contact_billing_terms
  for each row execute function public.protect_contact_billing_history();
create trigger keep_billing_periods before update or delete on public.contact_billing_periods
  for each row execute function public.protect_contact_billing_history();
create trigger keep_tuition_coverage before update or delete on public.contact_tuition_coverage
  for each row execute function public.protect_contact_billing_history();

-- Internal review only. Missing evidence returns no candidate. An uncovered
-- interval describes this ledger only, never permission to bill legacy data.
create function public.review_contact_period(
  p_tenant uuid, p_account uuid, p_student uuid, p_enrollment uuid, p_day date
) returns table (
  period_id uuid, plan_id text, setup_revision bigint, cadence text, cycle_anchor date,
  rate_cents integer, basis text, first_period text,
  issue_date date, service_start date, service_end date, uncovered datemultirange,
  conflicting_invoices uuid[]
) language sql stable security invoker set search_path = '' as $$
  select p.id,t.plan_id,t.setup_revision,t.cadence,t.cycle_anchor,t.rate_cents,t.basis,t.first_period,p.issue_date,
         p.service_start,p.service_end,
         datemultirange(daterange(p.service_start,p.service_end,'[)')) -
           coalesce((select range_agg(daterange(c.service_start,c.service_end,'[)'))
                     from public.contact_tuition_coverage c where c.period_id=p.id),
                    '{}'::datemultirange),
         array(select distinct c.invoice_id from public.contact_tuition_coverage c
               join public.contact_billing_periods later on later.id=c.period_id
               where later.enrollment_id=t.enrollment_id and c.service_end>p_day
               order by c.invoice_id)
    from public.contact_billing_terms t
    join public.contact_billing_periods p using (enrollment_id)
    join public.enrollments e on e.id=t.enrollment_id and e.tenant_id=t.tenant_id
      and e.student_id=t.student_id and e.status='active' and e.service_type='private'
      and e.plan_name='Ongoing subscription' and e.custom_fields->>'origin'='native_enrollment_v1'
   where t.tenant_id=p_tenant and t.account_id=p_account and t.student_id=p_student
     and t.enrollment_id=p_enrollment and p_day>=p.service_start and p_day<p.service_end
$$;
revoke all on function public.review_contact_period(uuid,uuid,uuid,uuid,date)
  from public,anon,authenticated,service_role;

-- 202612240002_contact_tuition_invoices.sql
-- Prepared only. No backfill, grants to issue tuition, or changes to enrollment.


-- A rate alone cannot price a partial period or prove scheduled lesson counts.
-- Only reconciled periods with an independently verified total can be invoiced.
create table public.contact_tuition_totals (
  period_id uuid primary key references public.contact_billing_periods,
  cents integer not null check (cents between 1 and 999999999),
  evidence text not null check (btrim(evidence) <> ''),
  verified_by uuid not null,
  verified_at timestamptz not null default now()
);
create table public.contact_tuition_lines (
  tenant_id uuid not null,
  account_id uuid not null,
  invoice_id uuid not null,
  position integer not null check (position between 1 and 30),
  period_id uuid not null references public.contact_tuition_totals,
  claim_id uuid not null unique default gen_random_uuid(),
  primary key (tenant_id,account_id,invoice_id,position),
  unique (tenant_id,account_id,invoice_id,period_id),
  foreign key (tenant_id,account_id,invoice_id) references public.contact_charges
);
alter table public.contact_tuition_totals enable row level security;
alter table public.contact_tuition_lines enable row level security;
revoke all on public.contact_tuition_totals,public.contact_tuition_lines
  from public,anon,authenticated,service_role;
create trigger keep_tuition_totals before update or delete on public.contact_tuition_totals
  for each row execute function public.protect_contact_billing_history();
create trigger keep_tuition_lines before update or delete on public.contact_tuition_lines
  for each row execute function public.protect_contact_billing_history();

-- Both invoice commands update issued_at. Claim only on the draft -> issued
-- transition, in the same transaction, including when issued immediately.
create function public.issue_contact_tuition() returns trigger
language plpgsql set search_path = '' as $$
declare
  item record;
  total bigint := 0;
begin
  for item in
    select l.claim_id,l.period_id,p.service_start,p.service_end,v.cents,t.student_id
    from public.contact_tuition_lines l
    join public.contact_tuition_totals v using (period_id)
    join public.contact_billing_periods p on p.id=l.period_id
    join public.contact_billing_terms t using (enrollment_id)
    where (l.tenant_id,l.account_id,l.invoice_id)=(new.tenant_id,new.account_id,new.id)
    order by l.period_id
  loop
    if new.student_id is distinct from item.student_id then
      raise exception 'Tuition student changed';
    end if;
    total := total + item.cents;
    perform public.claim_contact_tuition(item.claim_id,item.period_id,new.tenant_id,
      new.account_id,new.id,item.service_start,item.service_end);
  end loop;
  if total > 0 and (new.cents<>total or new.credit<>0) then
    raise exception 'Tuition total changed';
  end if;
  return new;
exception when exclusion_violation then
  raise exception 'Tuition already invoiced' using errcode='PT409';
end $$;
revoke all on function public.issue_contact_tuition() from public,anon,authenticated,service_role;
create trigger issue_contact_tuition after update of issued_at on public.contact_charges
  for each row when (old.issued_at is null and new.issued_at is not null)
  execute function public.issue_contact_tuition();

-- Private backend command. Never infer tuition from a manually typed description.
-- One student per invoice, many periods or subscriptions. Dates and prices come
-- from verified records, never from submitted invoice lines.
create function public.create_contact_tuition(
  p_tenant uuid,p_account uuid,p_actor uuid,p_student uuid,p_invoice uuid,
  p_periods uuid[],p_due date,p_draft boolean
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  saved public.contact_charges;
  lines jsonb;
  total bigint;
  result jsonb;
begin
  if p_actor is null or p_invoice is null or p_due is null or not isfinite(p_due)
     or p_draft is null or p_periods is null or cardinality(p_periods) not between 1 and 30
     or cardinality(p_periods)<>(select count(distinct id) from unnest(p_periods) id) then
    raise exception 'Check tuition invoice inputs';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_tenant::text || p_account::text,0));
  select * into saved from public.contact_charges
    where tenant_id=p_tenant and account_id=p_account and id=p_invoice;
  if found then
    if (saved.student_id,saved.created_by,saved.due,saved.issued_at is null)
       is distinct from (p_student,p_actor,p_due,p_draft)
       or p_periods is distinct from (select array_agg(period_id order by position)
         from public.contact_tuition_lines where tenant_id=p_tenant and account_id=p_account and invoice_id=p_invoice)
    then raise exception 'Conflicting tuition invoice retry'; end if;
    return public.contact_invoice_workspace(p_tenant,p_account,p_actor,null);
  end if;

  select jsonb_agg(jsonb_build_object('quantity',1,'rate',v.cents,'description',
           'Tuition · ' || to_char(p.service_start,'YYYY-MM-DD') || ' through ' ||
           to_char(p.service_end-1,'YYYY-MM-DD')) order by request.pos),sum(v.cents)
    into lines,total
    from unnest(p_periods) with ordinality request(id,pos)
    join public.contact_billing_periods p on p.id=request.id
    join public.contact_billing_terms t using (enrollment_id)
    join public.contact_tuition_totals v on v.period_id=p.id
    where t.tenant_id=p_tenant and t.account_id=p_account and t.student_id=p_student
      and p.issue_date<=p_due;
  if jsonb_array_length(lines) is distinct from cardinality(p_periods) or total>999999999 then
    raise exception 'Check verified tuition periods, account and due date';
  end if;
  result := public.contact_invoice_workspace(p_tenant,p_account,p_actor,jsonb_build_object(
    'kind','create','id',p_invoice,'student',p_student,'draft',true,'due',p_due,
    'cents',total,'credit',0,'description',lines->0->>'description',
    'detail',jsonb_build_object('lines',lines,'fields','[]'::jsonb,'message','')));
  insert into public.contact_tuition_lines(tenant_id,account_id,invoice_id,position,period_id)
    select p_tenant,p_account,p_invoice,pos,id from unnest(p_periods) with ordinality request(id,pos);
  if not p_draft then
    result := public.contact_invoice_workspace(p_tenant,p_account,p_actor,
      jsonb_build_object('kind','issue','id',p_invoice));
  end if;
  return result;
end $$;
revoke all on function public.create_contact_tuition(uuid,uuid,uuid,uuid,uuid,uuid[],date,boolean)
  from public,anon,authenticated,service_role;

-- Read the last day of the old terms, including future periods already
-- recorded. The result describes evidence only and never authorizes a change.
create function public.review_contact_migration(
  p_tenant uuid,p_account uuid,p_student uuid,p_enrollment uuid,p_effective date
) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('effectiveFrom',p_effective,'serviceStart',r.service_start,
    'serviceEndExclusive',r.service_end,'issueDate',r.issue_date,'anchor',r.cycle_anchor,
    'currentPlan',r.plan_id,'currentRateCents',r.rate_cents,'currentBasis',r.basis,
    'currentCadence',r.cadence,'currentRevision',r.setup_revision,
    'blockingInvoices',array(select distinct c.invoice_id from public.contact_tuition_coverage c
      join public.contact_billing_periods p on p.id=c.period_id
      where p.enrollment_id=p_enrollment and c.service_end>p_effective order by c.invoice_id),
    'periodReviewRequired',exists(select from public.contact_billing_periods p
      where p.enrollment_id=p_enrollment and p.service_end>p_effective))
  from public.review_contact_period(p_tenant,p_account,p_student,p_enrollment,p_effective-1) r
  join public.contact_billing_terms t on t.enrollment_id=p_enrollment
  where t.ends_before is null and isfinite(p_effective)
$$;
revoke all on function public.review_contact_migration(uuid,uuid,uuid,uuid,date)
  from public,anon,authenticated;
grant execute on function public.review_contact_migration(uuid,uuid,uuid,uuid,date) to service_role;

-- 202612240003_contact_history_review.sql
-- Prepared only. Verify historical continuity independently of the period
-- containing the proposed transition. No dates or amounts are backfilled.

create or replace function public.review_contact_migration(
  p_tenant uuid,p_account uuid,p_student uuid,p_enrollment uuid,p_effective date
) returns jsonb language sql stable security definer set search_path = '' as $$
  with scope as (
    select e.id
    from public.enrollments e
    join public.students s on s.id=e.student_id and s.tenant_id=e.tenant_id
    where e.tenant_id=p_tenant and s.account_id=p_account and e.student_id=p_student
      and e.id=p_enrollment and e.status='active' and e.service_type='private'
      and e.plan_name='Ongoing subscription' and e.custom_fields->>'origin'='native_enrollment_v1'
      and isfinite(p_effective)
  ), periods as (
    select p.id,p.service_start,p.service_end,p.issue_date,
      daterange(p.service_start,p.service_end,'[)') as span
    from public.contact_billing_periods p join scope on scope.id=p.enrollment_id
  ), historical as (
    select p.*, v.period_id is null as missing_total,
      daterange(p.service_start,least(p.service_end,p_effective),'[)') as elapsed
    from periods p left join public.contact_tuition_totals v on v.period_id=p.id
    where p.service_start<p_effective
  )
  select case when t.enrollment_id is null then
    jsonb_build_object('effectiveFrom',p_effective,'missingTerms',true)
  else jsonb_build_object(
    'effectiveFrom',p_effective,'serviceStart',r.service_start,
    'serviceEndExclusive',r.service_end,'issueDate',r.issue_date,'anchor',t.cycle_anchor,
    'currentPlan',t.plan_id,'currentRateCents',t.rate_cents,'currentBasis',t.basis,
    'currentCadence',t.cadence,'currentRevision',t.setup_revision,
    'blockingInvoices',array(select distinct c.invoice_id from public.contact_tuition_coverage c
      join periods p on p.id=c.period_id where c.service_end>p_effective order by c.invoice_id),
    'periodReviewRequired',exists(select from periods where service_end>p_effective),
    'firstGap',(select jsonb_build_object('start',lower(gap),'last',upper(gap)-1)
      from unnest(datemultirange(daterange(t.starts_on,p_effective,'[)')) -
        coalesce((select range_agg(elapsed) from historical),'{}'::datemultirange)) gap
      order by lower(gap) limit 1),
    'missingTotals',(select count(*) from historical where missing_total),
    'incompleteCoverage',(select count(*) from historical h
      where not (h.elapsed <@ coalesce((select range_agg(daterange(c.service_start,c.service_end,'[)'))
        from public.contact_tuition_coverage c where c.period_id=h.id),'{}'::datemultirange))),
    'unlinkedInvoices',(select count(*) from public.contact_charges c
      where c.tenant_id=p_tenant and c.account_id=p_account and c.issued_at is not null
      and (c.student_id=p_student or c.student_id is null)
      and not exists(select from public.contact_tuition_coverage a
        where (a.tenant_id,a.account_id,a.invoice_id)=(c.tenant_id,c.account_id,c.id)))
  ) end
  from scope left join public.contact_billing_terms t on t.enrollment_id=scope.id
  left join periods r on r.span @> (p_effective-1)
  where t.enrollment_id is null or (t.ends_before is null and t.starts_on<p_effective
    and t.tenant_id=p_tenant and t.account_id=p_account and t.student_id=p_student)
$$;
revoke all on function public.review_contact_migration(uuid,uuid,uuid,uuid,date) from public,anon,authenticated;
grant execute on function public.review_contact_migration(uuid,uuid,uuid,uuid,date) to service_role;

-- 202612240004_contact_reconciliation_preview.sql
-- One hypothetical link between an existing invoice and a complete missing
-- cycle. The document dates are supplied for comparison only.

create function public.preview_contact_reconciliation(
  p_tenant uuid,p_account uuid,p_student uuid,p_enrollment uuid,p_effective date,
  p_invoice uuid,p_start date,p_last date,p_issued date
) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  review jsonb;
  bill public.contact_charges;
  anchor_day date;
  cycle integer;
  days integer;
  expected_start date;
  expected_end date;
  gap_last date;
begin
  if p_start is null or p_last is null or p_issued is null or p_effective is null
    or not (isfinite(p_start) and isfinite(p_last) and isfinite(p_issued) and isfinite(p_effective))
    or p_start>p_last or p_last>=p_effective then return null; end if;

  review := public.review_contact_migration(p_tenant,p_account,p_student,p_enrollment,p_effective);
  if review is null or review ? 'missingTerms' then return null; end if;
  select * into bill from public.contact_charges
    where tenant_id=p_tenant and account_id=p_account and student_id=p_student
      and id=p_invoice and issued_at is not null;
  if not found then return null; end if;
  if exists(select from public.contact_tuition_coverage
            where tenant_id=p_tenant and account_id=p_account and invoice_id=p_invoice)
     or exists(select from public.contact_tuition_lines
               where tenant_id=p_tenant and account_id=p_account and invoice_id=p_invoice)
  then return jsonb_build_object('status','linked'); end if;
  gap_last := (review#>>'{firstGap,last}')::date;
  if p_start is distinct from (review#>>'{firstGap,start}')::date or p_last>gap_last then
    return jsonb_build_object('status','outsideGap');
  end if;
  if p_issued>bill.due or p_issued>current_date then
    return jsonb_build_object('status','issueDate');
  end if;
  if review->>'currentBasis'<>'Fixed amount' or bill.credit<>0 or
     (bill.invoice_detail is not null and
       (jsonb_array_length(bill.invoice_detail->'lines') is distinct from 1 or
        bill.invoice_detail#>>'{lines,0,quantity}' is distinct from '1')) then
    return jsonb_build_object('status','itemized');
  end if;
  if bill.cents is distinct from (review->>'currentRateCents')::integer then
    return jsonb_build_object('status','price');
  end if;

  -- Advance from the original anchor so a February clamp cannot drift into March.
  anchor_day := (review->>'anchor')::date;
  if review->>'currentCadence'='Monthly' then
    cycle := (extract(year from p_start)-extract(year from anchor_day))*12
      + extract(month from p_start)-extract(month from anchor_day);
    expected_start := anchor_day+make_interval(months=>cycle);
    expected_end := anchor_day+make_interval(months=>cycle+1);
  else
    days := case review->>'currentCadence' when 'Weekly' then 7 when 'Every two weeks' then 14 end;
    cycle := (p_start-anchor_day)/days;
    expected_start := anchor_day+days*cycle;
    expected_end := expected_start+days;
  end if;
  if cycle not between 0 and 11999 or p_start is distinct from expected_start or
     p_last is distinct from expected_end-1 then
    return jsonb_build_object('status','cycle');
  end if;
  return jsonb_build_object('status','preview','invoice',bill.id,'cents',bill.cents,
    'start',p_start,'last',p_last,'issued',p_issued,
    'remainingStart',case when p_last<gap_last then p_last+1 end,'gapLast',gap_last);
end $$;
revoke all on function public.preview_contact_reconciliation(uuid,uuid,uuid,uuid,date,uuid,date,date,date)
  from public,anon,authenticated;
grant execute on function public.preview_contact_reconciliation(uuid,uuid,uuid,uuid,date,uuid,date,date,date)
  to service_role;

-- Reject partial installs or unexpected grants before commit.
do $verify$
declare
  obj text;
  fn oid;
  expected boolean;
begin
  foreach obj in array array['contact_charges', 'contact_cash_receipts', 'contact_cash_allocations', 'contact_billing_terms', 'contact_billing_periods', 'contact_tuition_coverage', 'contact_tuition_totals', 'contact_tuition_lines'] loop
    if not exists (select from pg_class where oid=to_regclass('public.'||obj) and relrowsecurity)
       or exists (select from unnest(array['anon','authenticated','service_role']) r
         where has_table_privilege(r,'public.'||obj,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER'))
    then raise exception 'Check table protection for %',obj; end if;
  end loop;
  foreach obj in array array['contact_billing', 'contact_invoice_workspace', 'guard_billing_period', 'guard_tuition_coverage', 'claim_contact_tuition', 'protect_contact_billing_history', 'review_contact_period', 'issue_contact_tuition', 'create_contact_tuition', 'review_contact_migration', 'preview_contact_reconciliation'] loop
    select oid into strict fn from pg_proc where pronamespace='public'::regnamespace and proname=obj;
    expected := obj in ('contact_billing','contact_invoice_workspace','review_contact_migration','preview_contact_reconciliation');
    if has_function_privilege('anon',fn,'EXECUTE') or has_function_privilege('authenticated',fn,'EXECUTE')
       or has_function_privilege('service_role',fn,'EXECUTE') is distinct from expected
    then raise exception 'Check function permissions for %',obj; end if;
  end loop;
end $verify$;
commit;
select 'Billing installed' as result, 6 as migrations, 8 as protected_tables, 11 as functions_checked;
