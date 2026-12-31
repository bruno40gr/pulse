#!/usr/bin/env bash
# Self-contained PostgreSQL 17 rehearsal for Scheduling › ODE-34 financial consequences.
# Zero production inputs, zero network access (--network none), zero mounted volumes.
set -euo pipefail
cd "$(dirname "$0")/../.."

db="ode34-consequences-$$"
docker run --rm --network none -d --name "$db" -e POSTGRES_HOST_AUTH_METHOD=trust postgres:17-alpine >/dev/null
trap 'docker stop -t 1 "$db" >/dev/null' EXIT

sql() { docker exec -i "$db" psql -XqAt -v ON_ERROR_STOP=1 -U postgres; }

for i in {1..100}; do
  if docker exec "$db" pg_isready -h 127.0.0.1 -U postgres >/dev/null 2>&1; then break; fi
  sleep .1
done

sql <<'SQL'
create role anon;
create role authenticated;
create role service_role;
alter role service_role bypassrls;

create table public.tenants (id uuid primary key, slug text, name text);
create table public.roles (id uuid primary key, tenant_id uuid not null, key text not null);
create table public.tenant_memberships (
  id uuid primary key,
  tenant_id uuid not null,
  role_id uuid not null references public.roles(id),
  status text not null,
  legacy_access_enabled boolean not null default false
);
create table public.accounts (id uuid primary key, tenant_id uuid not null, name text);
create table public.students (
  person_id uuid not null,
  id uuid primary key,
  tenant_id uuid not null,
  account_id uuid not null references public.accounts(id),
  unique (tenant_id, account_id, id)
);
create table public.enrollments (
  id uuid primary key,
  tenant_id uuid not null,
  student_id uuid not null references public.students(id),
  service_type text not null default 'private',
  unique (tenant_id, student_id, id)
);
create table public.academy_workspaces (
  tenant_id uuid primary key,
  revision bigint not null default 1,
  state jsonb not null default '{}'::jsonb
);
create table public.operational_calendar_series (
  id uuid primary key,
  tenant_id uuid not null,
  student_id uuid,
  enrollment_id uuid,
  timezone text not null default 'America/Los_Angeles',
  revision bigint not null default 1
);
create table public.operational_calendar_segments (
  series_id uuid,effective_from date,weekday int,lesson_time time,duration_minutes int,
  teacher_person_id uuid,location text,room text,primary key(series_id,effective_from)
);
create table public.operational_calendar_series_students(tenant_id uuid,series_id uuid,student_id uuid,enrollment_id uuid,joined_on date,left_on date);
create table public.contact_billing_terms(tenant_id uuid,account_id uuid,student_id uuid,enrollment_id uuid,starts_on date,ends_before date,basis text,plan_id text,rate_cents int,verified_at timestamptz default now());
create table public.contact_billing_periods(id uuid,enrollment_id uuid,service_start date,service_end date,verified_at timestamptz default now());
create table public.contact_tuition_lines(tenant_id uuid,account_id uuid,invoice_id uuid,period_id uuid);
create table public.booking_invoices(tenant_id uuid,account_id uuid,invoice_id uuid,booking_id text);
create table public.service_invoice_payers(tenant_id uuid,account_id uuid,person_id uuid,verified_at timestamptz,revoked_at timestamptz);
create function public.operational_calendar_corrector(uuid,uuid,text) returns void language plpgsql as $$
begin
  if not exists(select from public.tenant_memberships where tenant_id=$1 and id=$2 and status='active') then raise insufficient_privilege; end if;
end $$;
create table public.operational_calendar_occurrences (
  id uuid primary key,
  tenant_id uuid not null,
  series_id uuid not null references public.operational_calendar_series(id),
  original_date date not null,
  wall_start timestamp not null,
  duration_minutes int not null,
  status text not null default 'confirmed',
  is_exception boolean not null default false,
  teacher_person_id uuid, location text,room text,
  source_evidence jsonb not null default '{}'::jsonb
);
create table public.operational_calendar_changes (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  series_id uuid not null
);
create table public.contact_manual_returns (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  account_id uuid not null,
  charge_id uuid not null,
  cents int not null
);
SQL

# Install real contact billing + makeup credit migrations
sql <supabase/migrations/202612150001_contact_billing.sql
sql <supabase/migrations/202612030700_makeup_credits.sql

# Also install guard_credited_lesson trigger to verify ODE-34 reversal plays cleanly with ODE-35!
sql <<'SQL'
alter table public.contact_charges add column invoice_recipient jsonb;
create function public.validate_recurring_calendar_reservations(uuid,uuid) returns void language plpgsql as $$
begin
  if exists(select from public.operational_calendar_occurrences a join public.operational_calendar_occurrences b
    on a.tenant_id=b.tenant_id and a.id<>b.id and a.series_id=b.series_id
    where a.tenant_id=$1 and a.series_id=$2 and a.status='confirmed' and b.status='confirmed'
      and tsrange(a.wall_start,a.wall_start+make_interval(mins=>a.duration_minutes)) &&
          tsrange(b.wall_start,b.wall_start+make_interval(mins=>b.duration_minutes))) then raise exception 'Calendar resource overlap'; end if;
end $$;
create function public.guard_credited_lesson() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if exists(select from public.makeup_credits where tenant_id=new.tenant_id and source_occurrence_id=new.id)
    then raise exception 'Review existing makeup'; end if;
  return new;
end $$;
create trigger guard_credited_lesson before insert or update of status on public.operational_calendar_occurrences
  for each row when (new.status is distinct from 'cancelled')
  execute function public.guard_credited_lesson();
SQL

# Install ODE-34 migration under test
sql <supabase/migrations/202612310004_scheduling_financial_consequences.sql

# Run end-to-end fictional scenarios
sql <scripts/security/scheduling-financial-consequences.sql
echo "ODE-34 PostgreSQL 17 rehearsal passed all fictional end-to-end scenarios."
