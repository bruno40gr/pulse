#!/usr/bin/env bash
# No environment files, external DB or host mounts. Synthetic identity tables.
set -euo pipefail
cd "$(dirname "$0")/../.."
db="period-review-$$"
docker run --rm --network none -d --name "$db" -e POSTGRES_HOST_AUTH_METHOD=trust postgres:17-alpine >/dev/null
trap 'docker stop -t 1 "$db" >/dev/null' EXIT
sql() { docker exec -i "$db" psql -XqAt -v ON_ERROR_STOP=1 -U postgres; }
for i in {1..100}; do
  if docker exec "$db" pg_isready -h 127.0.0.1 -U postgres >/dev/null; then break; fi
  sleep .1
done
sql <<'SQL'
create role anon;
create role authenticated;
create role service_role;
create table accounts(id uuid primary key, tenant_id uuid, name text);
create table people(id uuid primary key,tenant_id uuid,first_name text,last_name text);
create table students(id uuid primary key, tenant_id uuid, account_id uuid, person_id uuid references people, unique(tenant_id,account_id,id));
create table enrollments(id uuid primary key,tenant_id uuid,student_id uuid,status text,service_type text,plan_name text,custom_fields jsonb);
create table native_enrollment_identities(enrollment_id uuid primary key references enrollments,tenant_id uuid,account_id uuid,student_id uuid);
SQL
sql < supabase/migrations/202612150001_contact_billing.sql
sql < supabase/migrations/202612160001_contact_invoice_workspace.sql
sql < supabase/migrations/202612240001_contact_billing_periods.sql
sql < supabase/migrations/202612240002_contact_tuition_invoices.sql
sql < supabase/migrations/202612240003_contact_history_review.sql
sql < supabase/migrations/202612240004_contact_reconciliation_preview.sql
sql < supabase/migrations/202612240005_contact_tuition_outlook.sql
sql < scripts/security/contact-periods.sql
sql < supabase/migrations/202612240006_contact_billing_assignments.sql
sql < supabase/migrations/202612240007_contact_cycle_drafts.sql
sql < supabase/migrations/202612240008_private_makeup_booking.sql
{
  sed '/^do \$\$$/,$d' scripts/security/contact-billing-assignments.sql
  sed -n '/^CREATE FUNCTION public.operational_calendar_unique_instant/,/^REVOKE ALL/{ /^REVOKE ALL/!p; }' supabase/migrations/202611240004_operational_calendar_gateway.sql
  sed -n '/^CREATE OR REPLACE FUNCTION public.school_makeup_policy/,/^\$fn\$;/p' supabase/migrations/202612030700_makeup_credits.sql
  sed -n '/^CREATE OR REPLACE FUNCTION public.validate_recurring_calendar_reservations/,/^\$\$;/p' supabase/migrations/202612070022_rolling_calendar_recurrence.sql
  # Run the tuition portion against the complete contact schema. Staff RPCs
  # are covered by rehearse-scheduling-financial-consequences.sh.
  sed '/^BEGIN;$/d; /^-- Financial review/,$d' supabase/migrations/202612310007_preserve_lesson_billing_date.sql
  cat scripts/security/private-makeup.sql
  echo 'alter table people add column email text; create schema auth; create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz,last_sign_in_at timestamptz); create table membership_login_links(auth_user_id uuid);'
  cat <<'FAMILY'
alter table students alter column id set default gen_random_uuid(),add column is_minor boolean,
  add column client_status text,add column message_routing text,add column family_revision bigint default 0;
create table student_accounts(student_id uuid,account_id uuid,relationship text,is_primary boolean,communication_enabled boolean,primary key(student_id,account_id));
create table contact_family_operations(tenant_id uuid,operation_id uuid,actor_id uuid,change jsonb,result jsonb,created_at timestamptz,primary key(tenant_id,operation_id));
FAMILY
  sed -e '/^begin;$/d' -e '/^commit;$/d' supabase/migrations/202612041300_one_relationship_list.sql
  echo 'alter table contact_charges add column invoice_recipient jsonb;'
  echo 'alter table people add column phone text, add column date_of_birth date, add column student_notes_history jsonb, add column updated_at timestamptz;'
  sed -e '/^begin;$/d' -e '/^commit;$/d' supabase/pending/parent-portal.sql
  sed -e '/^begin;$/d' -e '/^commit;$/d' supabase/pending/parent-lessons.sql
  sed -e '/^begin;$/d' -e '/^commit;$/d' supabase/pending/parent-access.sql
  sed -e '/^begin;$/d' -e '/^commit;$/d' supabase/pending/parent-note-feed.sql
  sed -e '/^begin;$/d' -e '/^commit;$/d' supabase/migrations/202612240009_private_makeup_gateway.sql
  sed -e '/^begin;$/d' -e '/^commit;$/d' supabase/migrations/202612240010_private_makeup_times.sql
  sed -e '/^begin;$/d' -e '/^commit;$/d' supabase/pending/private-attendance-credits.sql
  sed -e '/^begin;$/d' -e '/^commit;$/d' supabase/pending/parent-makeups.sql
  echo "alter table contact_cash_receipts add column method text, add column payer_person_id uuid, add column paid_on date;"
  echo "create table booking_invoices(tenant_id uuid,account_id uuid,invoice_id uuid,booking_id text);"
  echo "create table service_invoice_payers(tenant_id uuid,account_id uuid,person_id uuid,verified_at timestamptz,revoked_at timestamptz);"
  echo "create table contact_manual_returns(tenant_id uuid,account_id uuid,id uuid,receipt_id uuid,charge_id uuid,cents integer,returned_on date,recorded_at timestamptz);"
  sed -e '/^begin;$/d' -e '/^commit;$/d' supabase/pending/parent-billing.sql
  sed -e '/^BEGIN;$/d' -e '/^COMMIT;$/d' supabase/migrations/202612310003_duty_context_and_parent_lesson_change_requests.sql
  sed -e '/^BEGIN;$/d' -e '/^COMMIT;$/d' supabase/migrations/202612310005_parent_review_confirmation.sql
  if [[ ${PORTAL_ONLY:-0} != 1 ]]; then
    sed -e '/^BEGIN;$/d' -e '/^COMMIT;$/d' supabase/migrations/202612310004_scheduling_financial_consequences.sql
  fi
  cat scripts/security/parent-access.sql
  echo 'create table tenants(id uuid primary key);'
  cat scripts/security/draft-cron-stub.sql
  sed -e '/^begin;$/d' -e '/^commit;$/d' supabase/pending/headliner-makeup-expiry.sql
  cat scripts/security/private-attendance-credits.sql
  sed -n '/^do \$\$$/,$p' scripts/security/contact-billing-assignments.sql | sed '/^rollback;$/d'
  node scripts/security/contact-assignment-fixture.cjs
  cat scripts/security/contact-assignment-roundtrip.sql
  echo 'rollback;'
} | sql
sql < scripts/security/contact-tuition-outlook.sql
sql < scripts/security/contact-tuition-invoices.sql

# Hold a coverage claim while a different invoice tries to claim overlapping days.
sql <<'SQL' &
begin;
insert into contact_tuition_coverage select period,t,a,inv,'2028-03-10','2028-03-20',gen_random_uuid() from fixture;
select pg_advisory_xact_lock(81424);
-- Hold the first transaction until the second is actually waiting for it.
do $$
begin
  for attempt in 1..600 loop
    if exists(select from pg_locks where not granted and pg_backend_pid() = any(pg_blocking_pids(pid))) then
      return;
    end if;
    perform pg_sleep(0.05);
  end loop;
  raise exception 'Overlapping transaction never waited for the first invoice';
end $$;
commit;
SQL
first=$!
for i in {1..50}; do
  if [[ $(sql <<<"select count(*) from pg_locks where locktype='advisory' and objid=81424") == 1 ]]; then break; fi
  sleep .05
done
[[ $i -lt 50 ]]
sql <<'SQL'
do $$
begin
  insert into contact_tuition_coverage select period,t,a,other,'2028-03-15','2028-03-22',gen_random_uuid() from fixture;
  raise exception 'Concurrent overlapping invoice accepted';
exception when exclusion_violation then null;
end $$;
SQL
wait "$first"
[[ $(sql <<<"select count(*) from contact_tuition_coverage") == 3 ]]
echo 'Billing period and concurrent coverage checks passed'
