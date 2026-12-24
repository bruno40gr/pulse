#!/usr/bin/env bash
# Exercise the operator query against two synthetic schools, without networking.
set -euo pipefail
cd "$(dirname "$0")/../.."
db="cycle-readiness-$$"
docker run --rm --network none -d --name "$db" -e POSTGRES_HOST_AUTH_METHOD=trust postgres:17-alpine >/dev/null
trap 'docker stop -t 1 "$db" >/dev/null' EXIT
for i in {1..100}; do
  if docker exec "$db" pg_isready -h 127.0.0.1 -U postgres >/dev/null; then break; fi
  sleep .1
done
{
cat <<'SQL'
create table students(tenant_id uuid,id int,account_id int);
create table enrollments(tenant_id uuid,id int,student_id int,status text,service_type text,instrument text,custom_fields jsonb);
create table native_enrollment_identities(tenant_id uuid,account_id int,student_id int,enrollment_id int);
create table contact_billing_terms(like native_enrollment_identities);
create table academy_workspaces(tenant_id uuid,state jsonb);
insert into students values ('00000000-0000-0000-0000-000000000001',1,1),('00000000-0000-0000-0000-000000000002',1,1);
insert into academy_workspaces select tenant_id,
'{"setup":{"services":[{"id":"p","values":{"name":"Piano","planIds":"[]","formats":"[\"private\"]","durations":"30, 60"}}],"plans":[{"id":"m","values":{"kind":"Subscription","cadence":"Monthly"}}]}}'::jsonb from students;
insert into enrollments select tenant_id,i,1,case when i=4 then 'ended' else 'active' end,
case when i=3 then 'group' else 'private' end,'Piano',case when i=2 then '{}' else '{"duration":"60"}' end::jsonb
from students cross join generate_series(1,4) i;
insert into native_enrollment_identities select tenant_id,1,1,1 from students where tenant_id::text like '%2';
create temporary table audit as
SQL
sed "s/null::uuid/'00000000-0000-0000-0000-000000000001'::uuid/" scripts/security/contact-cycle-readiness.sql
cat <<'SQL'
do $$
begin
  assert (select sum(active)=3 and sum(missing_native_link)=3 and sum(missing_terms)=3 from audit);
  assert (select count(*)=1 from audit where finding='Single school plan, no service link' and active=1);
  assert (select count(*)=1 from audit where finding='Missing lesson duration' and active=1);
  assert (select count(*)=1 from audit where service_type='group' and active=1);
end $$;
SQL
} | docker exec -i "$db" psql -XqAt -v ON_ERROR_STOP=1 -U postgres
