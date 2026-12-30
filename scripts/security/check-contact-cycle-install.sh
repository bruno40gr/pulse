#!/usr/bin/env bash
# Self-contained PostgreSQL rehearsal. No production inputs, network or mounted volumes.
set -euo pipefail
cd "$(dirname "$0")/../.."
db="cycle-install-$$"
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
sql <<'SQL'
create table tenants(id uuid primary key);
create table roles(id uuid,tenant_id uuid,key text);
create table tenant_memberships(id uuid,tenant_id uuid,role_id uuid,status text,legacy_access_enabled boolean);
alter table enrollments add column instrument text;
alter table people add column custom_fields jsonb;
create table instructors(tenant_id uuid,person_id uuid);
create table academy_workspaces(tenant_id uuid primary key,revision bigint,state jsonb);
create table operational_calendar_series(id uuid primary key,tenant_id uuid,student_id uuid,enrollment_id uuid,
  timezone text,starts_on date,through_date date,cancel_from timestamp);
create table operational_calendar_series_students(series_id uuid,tenant_id uuid,enrollment_id uuid,student_id uuid,
  joined_on date not null,left_on date,primary key(series_id,enrollment_id));
create table operational_calendar_occurrences(id uuid primary key default gen_random_uuid(),tenant_id uuid,
  series_id uuid references operational_calendar_series,wall_start timestamp,duration_minutes integer,status text,original_date date);
SQL
sed -n '/^CREATE OR REPLACE FUNCTION public.operational_onboarding_owner(/,/^\$function\$;/p' supabase/migrations/202612070002_native_enrollment_schema.sql | sql
bundle() { node scripts/security/build-contact-cycle-install.cjs; }
if failure=$(bundle | sed '/^commit;$/i select 1/0;' | sql 2>&1); then exit 1; fi
[[ $failure == *"division by zero"* ]] || { echo "$failure"; exit 1; }
bundle | sql
if failure=$(bundle | sql 2>&1); then exit 1; fi
[[ $failure == *"Cycle prerequisites failed"* ]] || { echo "$failure"; exit 1; }
sql < scripts/security/manual-authority-fixture.sql
# Install the actual payer schema, verification commands and unlink trigger.
sql < supabase/migrations/202612260001_booking_invoices.sql
sql < supabase/migrations/202612260005_service_payer_verification.sql
sql < supabase/pending/contact-manual-payments.sql
sql < supabase/pending/parent-invoice-recipients.sql
sql < supabase/pending/tuition-corrections.sql
{
  echo 'begin; set local plpgsql.check_asserts=on;'
  node scripts/security/contact-assignment-fixture.cjs
  cat <<'SQL'
insert into tenants select (doc#>>'{summary,tenant}')::uuid from reviewed_batch;
insert into roles select id,id,'owner' from tenants;
insert into tenant_memberships select id,id,id,'active',false from tenants;
SQL
  sed "/insert into accounts values/a\    perform seed_payer(t,a,t,'Fixture');" scripts/security/contact-assignment-roundtrip.sql
  cat scripts/security/tuition-corrections.sql
  cat scripts/security/tuition-issue-race.sql
  echo 'commit;'
} | sql
# Set the issue time only in this disposable fixture, as in the roundtrip.
sql <<'SQL' &
begin;
update contact_charges set issued_at='2027-01-01 08:00+00',issued_by=t
  from competing_drafts where id=first_id;
select pg_advisory_xact_lock(81425);
select pg_sleep(2);
commit;
SQL
first=$!
for i in {1..50}; do
  if [[ $(sql <<<"select count(*) from pg_locks where locktype='advisory' and objid=81425") == 1 ]]; then break; fi
  sleep .05
done
[[ $i -lt 50 ]]
sql <<'SQL'
do $$
begin
  update contact_charges set issued_at='2027-01-01 08:00+00',issued_by=t
    from competing_drafts where id=second_id;
  assert false,'Duplicate issue succeeded';
exception when sqlstate 'PT409' then assert sqlerrm='Tuition already invoiced';
end $$;
SQL
wait "$first"
sql <<'SQL'
do $$
begin
  assert (select count(*)=1 from competing_drafts join contact_tuition_coverage on period_id=period and invoice_id=first_id);
  assert (select issued_at is null from contact_charges join competing_drafts on id=second_id);
  assert (select contact_invoice_workspace(t,a,t,null)->'charges' @> jsonb_build_array(
    jsonb_build_object('id',second_id,'tuitionConflicts',jsonb_build_array(
      jsonb_build_object('invoice',first_id,'line',0,'draft',false)))) from competing_drafts);
end $$;
SQL
echo 'Cycle installation, rollback, agreement, correction and concurrent issue checks passed.'
