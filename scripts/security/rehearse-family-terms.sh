#!/usr/bin/env bash
# Self-contained PostgreSQL rehearsal. No production inputs, network or mounted volumes.
set -euo pipefail
cd "$(dirname "$0")/../.."
db="terms-review-$$"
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
alter role service_role bypassrls;
alter table people add email text;
create table tenants(id uuid primary key);
create table tenant_memberships(id uuid primary key,tenant_id uuid,person_id uuid,status text);
create table instructors(tenant_id uuid,person_id uuid);
create table account_holders(tenant_id uuid,account_id uuid,person_id uuid);
create function public.operational_onboarding_owner(uuid,uuid,text) returns void language plpgsql as $$begin
 if not exists(select from public.tenant_memberships where id=$2 and tenant_id=$1 and $3='supabase') then raise exception 'no'; end if;
end$$;
SQL
sql <supabase/migrations/202611260006_account_holder_invitations.sql
sql <supabase/migrations/202612010002_account_invitation_service_access.sql
sql <supabase/pending/family-terms-review.sql
sql <scripts/security/family-terms-rehearsal.sql
