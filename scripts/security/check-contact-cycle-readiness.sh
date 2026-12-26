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
alter table students add column person_id int;
create table people(tenant_id uuid,id int,custom_fields jsonb);
create table instructors(tenant_id uuid,person_id int);
alter table academy_workspaces add column revision bigint default 1;
update academy_workspaces set state=jsonb_set(state,'{setup,school}','[{"values":{"timezone":"UTC"}}]');
create table operational_calendar_series(tenant_id uuid,id int,enrollment_id int,student_id int,
  timezone text,starts_on date,through_date date,cancel_from date);
create table operational_calendar_series_students(tenant_id uuid,series_id int,enrollment_id int,
  student_id int,joined_on date,left_on date);
create table operational_calendar_occurrences(tenant_id uuid,series_id int,id int,wall_start timestamp,
  duration_minutes int,status text,original_date date default '2027-01-10');
insert into students select tenant_id,i,i,i from academy_workspaces cross join generate_series(5,10) i;
insert into enrollments select tenant_id,id,id,'active',case when id=5 then 'semi-private' else 'group' end,
  'Test','{}' from students where id>=5;
insert into operational_calendar_series select tenant_id,i,i,1,'UTC','2026-12-01','2027-03-01',null
  from academy_workspaces cross join generate_series(1,3) i;
insert into operational_calendar_occurrences select tenant_id,id,id,'2027-01-10',60,'confirmed' from operational_calendar_series;
insert into operational_calendar_series_students select tenant_id,3,i,case when i=3 then 1 when i=8 then 9 else i end,
  case when i=6 then date '2027-01-05' else date '2026-12-01' end,
  case when i=7 then date '2027-01-01' end from academy_workspaces cross join generate_series(3,9) i
  where i not in (4,9) or (i=9 and tenant_id::text like '%2');
-- An old direct anchor must not override a departed roster membership.
insert into operational_calendar_series_students select tenant_id,2,2,1,'2026-12-01','2026-12-31' from academy_workspaces;
alter table students add column client_status text;
alter table enrollments add column lesson_day text,add column lesson_time text;
alter table people add column first_name text,add column last_name text;
update students set person_id=9 where id=9;
insert into students select tenant_id,11,9,11,null from academy_workspaces;
insert into people select tenant_id,i,null,'Test','Student' from academy_workspaces cross join generate_series(9,11) i;
update enrollments set custom_fields=coalesce(custom_fields,'{}') ||
  '{"ended_at":"2026-12-31","source_end_date":"2027-04-30"}'::jsonb where id=5;
create temporary view agreements as
SQL
sed "s/null::uuid/'00000000-0000-0000-0000-000000000001'::uuid/;s/null::date as month/'2027-01-01'::date as month/;s/false as include_ids/true as include_ids/" scripts/security/contact-agreement-audit.sql
cat <<'SQL'
do $$
declare a jsonb;
begin
  select jsonb_object_agg(r->>'enrollment',r) into a from agreements,jsonb_array_elements(snapshot->'rows') r;
  assert (a#>>'{5,endsOn}') is not distinct from '2026-12-31';
  assert (select count(*) from jsonb_object_keys(a))=9;
  assert a#>>'{5,scheduled}'='1' and a#>>'{5,fullMonth}'='true';
  assert a#>>'{6,fullMonth}'='false' and a#>>'{6,scheduled}'='1';
  assert a#>>'{7,series}'='0' and a#>>'{2,series}'='0';
  assert a#>>'{9,series}'='0' and a#>>'{8,series}'='0';
  assert a#>>'{1,durationMismatch}'='false' and a#>>'{5,durationMismatch}'='true';
  assert not (a->'5' ? 'lessons') and not (a->'5' ? 'scheduleGap');
  assert a#>>'{9,scheduleGap,sameNameOnAccount}'='true' and a#>>'{9,scheduleGap,rosterLink}'='false';
  assert a#>>'{8,scheduleGap,identityConflict}'='true' and a#>>'{7,scheduleGap,rosterLink}'='true';
  assert a#>>'{2,scheduleGap,directLink}'='true' and a#>>'{2,scheduleGap,hasSlot}'='false';
end $$;
create temporary view scenario as
SQL
sed "s/null::uuid/'00000000-0000-0000-0000-000000000001'::uuid/;s/null::date as month/'2027-01-01'::date as month/;s/false as include_ids/true as include_ids/" scripts/security/contact-schedule-scenario.sql
cat <<'SQL'
do $$
declare a jsonb;
begin
  assert (select snapshot->>'purpose'='schedule-scenario' from scenario);
  select jsonb_object_agg(r->>'enrollment',r) into a from scenario,jsonb_array_elements(snapshot->'rows') r;
  assert (a#>>'{5,endsOn}') is not distinct from '2026-12-31';
  assert (select count(*) from jsonb_object_keys(a))=9;
  assert a#>'{5,lessons}'='[["2027-01-10",60]]'::jsonb and a#>>'{5,complete}'='true';
  assert a#>'{7,lessons}'='[]'::jsonb and a#>'{9,lessons}'='[]'::jsonb;
  assert not (a->'5' ? 'makeupReview');
end $$;
create table makeup_credits(tenant_id uuid,student_id int,enrollment_id int,status text,
  source_occurrence_id int,booked_occurrence_id int);
create temporary view forecast as
SQL
sed "s/null::uuid/'00000000-0000-0000-0000-000000000001'::uuid/;s/null::date as month/'2027-01-01'::date as month/;s/false as include_ids/true as include_ids/" scripts/security/contact-school-cycle.sql
cat <<'SQL'
do $$
declare rows_by_id jsonb;
begin
  select jsonb_object_agg(r->>'enrollment',r) into rows_by_id from forecast,jsonb_array_elements(snapshot->'rows') r;
  assert (rows_by_id#>>'{5,endsOn}') is not distinct from '2026-12-31';
  assert rows_by_id is not null;
  assert (select array_agg(k::int order by k::int)=array[1,3,5] from jsonb_each(rows_by_id) f(k,v) where v->>'complete'='true');
  assert rows_by_id#>'{3,lessons}'='[["2027-01-10",60]]'::jsonb;
  assert rows_by_id#>'{5,lessons}'=rows_by_id#>'{3,lessons}';
  assert rows_by_id#>'{2,lessons}'='[]'::jsonb and rows_by_id#>'{7,lessons}'='[]'::jsonb;
  assert rows_by_id#>>'{5,boundaryMove}'='false';
  insert into makeup_credits values ('00000000-0000-0000-0000-000000000001',5,5,'booked',20,3),
    ('00000000-0000-0000-0000-000000000002',1,3,'used',20,3);
  select jsonb_object_agg(r->>'enrollment',r) into rows_by_id from forecast,jsonb_array_elements(snapshot->'rows') r;
  assert rows_by_id#>>'{5,excludedMakeups}'='1' and rows_by_id#>'{5,lessons}'='[]'::jsonb;
  assert rows_by_id#>>'{5,makeupReview}'='false' and rows_by_id#>'{3,lessons}'='[["2027-01-10",60]]'::jsonb;
  insert into makeup_credits values ('00000000-0000-0000-0000-000000000001',5,5,'used',21,3);
  select jsonb_object_agg(r->>'enrollment',r) into rows_by_id from forecast,jsonb_array_elements(snapshot->'rows') r;
  assert rows_by_id#>>'{5,makeupReview}'='true';
  delete from makeup_credits;
  update operational_calendar_occurrences set wall_start='2027-02-01' where series_id=3;
  update operational_calendar_occurrences set original_date='2026-12-31' where series_id=1;
  select jsonb_object_agg(r->>'enrollment',r) into rows_by_id from forecast,jsonb_array_elements(snapshot->'rows') r;
  assert rows_by_id#>>'{1,boundaryMove}'='true';
  assert rows_by_id#>>'{5,boundaryMove}'='true' and rows_by_id#>'{5,lessons}'='[]'::jsonb;
  assert rows_by_id#>>'{7,boundaryMove}'='false';
end $$;
SQL
} | docker exec -i "$db" psql -XqAt -v ON_ERROR_STOP=1 -U postgres
