#!/usr/bin/env bash
# No environment files, external DB or host mounts. Synthetic identity tables.
set -euo pipefail
cd "$(dirname "$0")/../.."
db="private-cancellation-$$"
docker run --rm --network none -d --name "$db" -e POSTGRES_HOST_AUTH_METHOD=trust postgres:17-alpine >/dev/null
trap 'docker stop -t 1 "$db" >/dev/null' EXIT
for i in {1..100}; do
  if docker exec "$db" pg_isready -h 127.0.0.1 -U postgres >/dev/null; then break; fi
  sleep .1
done
for mode in missing invoker; do
  docker exec "$db" createdb -U postgres "$mode"
  run_sql() { docker exec -i "$db" psql -XqAt -v ON_ERROR_STOP=1 -U postgres -d "$mode"; }
  if [ "$mode" = missing ]; then
    echo 'create role service_role; create role anon; create role authenticated;' | run_sql
  fi
  run_sql <<'SQL'
create table tenants(id uuid primary key);
create table students(id uuid primary key);
create table enrollments(id uuid primary key,tenant_id uuid,student_id uuid,service_type text);
create table academy_workspaces(tenant_id uuid,state jsonb);
create table operational_calendar_series(id uuid,tenant_id uuid,student_id uuid,enrollment_id uuid,timezone text);
create table operational_calendar_occurrences(id uuid,tenant_id uuid,series_id uuid,status text,wall_start timestamp,teacher_person_id uuid,duration_minutes int,location text,room text,source_evidence jsonb,original_date date);
create table operational_calendar_series_students(tenant_id uuid,series_id uuid,student_id uuid,enrollment_id uuid,joined_on date,left_on date);
create table roles(id uuid,tenant_id uuid,key text);
create table tenant_memberships(id uuid,tenant_id uuid,role_id uuid,status text,legacy_access_enabled boolean);
-- Use the real gateway authorization. Only the underlying correction writer is a fixture.
create function apply_operational_calendar_correction(uuid,uuid,text,uuid,bigint,text,text,jsonb,text)
returns jsonb language plpgsql as $$
begin
 if $9 is distinct from 'approved' or $5<>1 or $7<>'occurrence' then raise exception 'stale'; end if;
 update operational_calendar_occurrences set status=$8->>'status',wall_start=($8->>'wall_start')::timestamp
 where tenant_id=$1 and series_id=$4 and id=($8->>'occurrence_id')::uuid;
 return '{"revision":2}';
end $$;
SQL
  sed -n '5,62p' supabase/migrations/202611240004_operational_calendar_gateway.sql | run_sql
  run_sql <supabase/migrations/202612030700_makeup_credits.sql
  if [ "$mode" = invoker ]; then run_sql <supabase/migrations/202612030800_cancel_with_credit.sql; fi
  run_sql <supabase/pending/private-cancellation-credit.sql
  run_sql <scripts/security/private-cancellation.sql
  echo "$mode passed"
done
