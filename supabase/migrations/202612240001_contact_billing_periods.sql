-- Prepared only. No backfill or application write grants. Dates are local
-- calendar dates and every end is exclusive. Only verified native subscriptions.
begin;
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
commit;
