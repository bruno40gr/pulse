#!/usr/bin/env bash
# No environment files, external DB or host mounts. Synthetic identity tables.
set -euo pipefail
cd "$(dirname "$0")/../.."
db="calendar-cancellation-$$"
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
    echo 'create role service_role bypassrls; create role anon; create role authenticated;' | run_sql
  fi
run_sql <<'SQL'
create table tenants(id uuid primary key);
create table people(id uuid primary key,tenant_id uuid,custom_fields jsonb);
create table students(id uuid primary key,tenant_id uuid,person_id uuid);
create table instructors(person_id uuid,tenant_id uuid);
create table enrollments(id uuid primary key,tenant_id uuid,student_id uuid,service_type text,status text,custom_fields jsonb);
create table roles(id uuid primary key,tenant_id uuid,key text);
create table tenant_memberships(id uuid primary key,tenant_id uuid,role_id uuid,status text,legacy_access_enabled boolean);
create table academy_workspaces(tenant_id uuid primary key,state jsonb,revision bigint);
SQL
for migration in supabase/migrations/20261124000{2,3,4}_operational_calendar*sql; do run_sql <"$migration"; done
sed -n '5,19p' supabase/migrations/202611300009_shared_session_roster.sql |run_sql
run_sql <supabase/migrations/202612030700_makeup_credits.sql
if [ "$mode" = invoker ]; then run_sql <supabase/migrations/202612030800_cancel_with_credit.sql; fi
run_sql <supabase/pending/private-cancellation-credit.sql
run_sql <<'SQL'
do $$
declare
 t uuid:=gen_random_uuid(); actor uuid:=gen_random_uuid(); st uuid:=gen_random_uuid();
 teacher uuid:=gen_random_uuid(); e uuid:=gen_random_uuid(); series uuid:=gen_random_uuid();
 o uuid:=gen_random_uuid(); p jsonb; fingerprint text; result jsonb;
 dt timestamp:=date_trunc('minute',(statement_timestamp()+interval '22 hours') at time zone 'UTC');
begin
 insert into tenants values(t);
 insert into roles values(t,t,'owner');
 insert into tenant_memberships values(actor,t,t,'active',false);
 insert into people values(st,t,'{"external_id":"s"}'),(teacher,t,'{}');
 insert into instructors values(teacher,t);
 insert into students values(st,t,st);
 insert into enrollments values(e,t,st,'private','active','{"subscription_id":"sub","source_client_id":"s","source_staff_id":"instructor","status":"active"}');
 insert into academy_workspaces values(t,'{"setup":{"policies":[{"values":{"notice":"48","expiry":"6"}}]}}',1);
 insert into operational_calendar_series values(series,t,e,st,'sub','s','instructor','{}',repeat('a',64),'Etc/UTC',dt::date-2,dt::date+4);
 insert into operational_calendar_occurrences values(o,t,series,dt::date,dt,30,teacher,'Main','Room');
 p:=jsonb_build_object('occurrence_id',o,'status','cancelled','wall_start',to_char(dt,'YYYY-MM-DD"T"HH24:MI:SS'),'duration_minutes',30,'teacher_person_id',teacher,'location','Main','room','Room');
 set local role service_role;
 fingerprint:=operational_calendar_gateway(t,actor,'supabase','preview',series,0,'Test','occurrence',p,null)->>'fingerprint';
 reset role;
 assert length(fingerprint)=64;
 assert (select status='confirmed' from operational_calendar_occurrences);
 assert not exists(select from operational_calendar_changes);
 update academy_workspaces set state='{"setup":{"policies":[{"values":{"notice":"20","expiry":"0"}}]}}',revision=2;
 set local role service_role;
 begin
  perform cancel_lesson_with_credit(t,actor,'supabase',series,0,'Test',p,fingerprint);
  assert false,'accepted outdated rules';
 exception when raise_exception then assert sqlerrm='Calendar preview changed; review again',sqlerrm;end;
 fingerprint:=operational_calendar_gateway(t,actor,'supabase','preview',series,0,'Test','occurrence',p,null)->>'fingerprint';
 reset role;
 update tenant_memberships set status='suspended';
 set local role service_role;
 begin
  perform cancel_lesson_with_credit(t,actor,'supabase',series,0,'Test',p,fingerprint);
  assert false,'accepted suspended member';
 exception when raise_exception then assert sqlerrm='Calendar owner authorization required',sqlerrm;end;
 reset role;
 update tenant_memberships set status='active';
 set local role service_role;
 result:=cancel_lesson_with_credit(t,actor,'supabase',series,0,'Test',p,fingerprint);
 begin
  perform cancel_lesson_with_credit(t,actor,'supabase',series,0,'Test',p,fingerprint);
  assert false,'second cancellation';
 exception when raise_exception then assert sqlerrm='Stale calendar revision',sqlerrm;end;
 reset role;
 assert result#>>'{makeup,owed}'='true';
 assert exists(select from makeup_credits where id=(result#>>'{makeup,credit_id}')::uuid and source_occurrence_id=o and student_id=st and expires_at is null);
 assert (select count(*)=1 from makeup_credits);
 assert (select count(*)=1 from operational_calendar_changes where actor_membership_id=actor and id=(result#>>'{result,change_id}')::uuid);
 assert (select status='cancelled' from operational_calendar_occurrences);
 assert (select revision=1 from operational_calendar_series);
 p:=jsonb_build_object('change_id',result#>>'{result,change_id}');
 set local role service_role;
 begin
   fingerprint:=operational_calendar_gateway(t,actor,'supabase','preview',series,1,'Undo','reversal',p,null)->>'fingerprint';
   perform operational_calendar_gateway(t,actor,'supabase','apply',series,1,'Undo','reversal',p,fingerprint);
   reset role;
   assert not (exists(select from operational_calendar_occurrences where id=o and status='confirmed')
       and exists(select from makeup_credits where source_occurrence_id=o and status='available')), 'reversal restored a lesson and left a spendable credit';
   assert false,'reversal was not refused';
 exception when raise_exception then assert sqlerrm='Review existing makeup',sqlerrm; end;
 reset role;
 assert (select count(*)=1 from operational_calendar_changes);
 -- A rebuild that preserves this cancellation is allowed. A permanent
 -- deletion without a restored source must fail at the constraint boundary.
 create temporary table saved_cancelled as select * from operational_calendar_occurrences;
 delete from operational_calendar_occurrences where id=o;
 insert into operational_calendar_occurrences select * from saved_cancelled;
 set constraints retain_credited_lesson immediate;
 begin
   delete from operational_calendar_occurrences where id=o;
   assert false,'lost source lesson';
 exception when raise_exception then assert sqlerrm='Review existing makeup',sqlerrm; end;

 assert (select status='cancelled' from operational_calendar_occurrences);
 assert (select count(*)=1 from makeup_credits);

end $$;
SQL
# Both connections use the same reviewed revision. A stale retry must
# return a refusal and leave exactly one new change and one new credit.
run_sql <<'SQL'
insert into operational_calendar_occurrences(tenant_id,series_id,original_date,wall_start,
 duration_minutes,teacher_person_id,location,room)
 select tenant_id,series_id,original_date+1,wall_start+interval '1 day',duration_minutes,
 teacher_person_id,location,room from operational_calendar_occurrences;
create view race_input as
 select o.tenant_id t,m.id actor,o.series_id series,jsonb_build_object(
  'occurrence_id',o.id,'status','cancelled','wall_start',to_char(o.wall_start,'YYYY-MM-DD"T"HH24:MI:SS'),
  'duration_minutes',o.duration_minutes,'teacher_person_id',o.teacher_person_id,'location',o.location,'room',o.room) patch
 from operational_calendar_occurrences o join tenant_memberships m using(tenant_id)
 where o.status='confirmed';
create table race_request as select *,operational_calendar_gateway(t,actor,'supabase','preview',series,1,
 'Concurrent','occurrence',patch,null)->>'fingerprint' approval from race_input;
grant select on race_request to service_role;
create function attempt() returns text language plpgsql as $$
declare outcome jsonb;
begin
 select cancel_lesson_with_credit(t,actor,'supabase',series,1,'Concurrent',patch,approval) into strict outcome from race_request;
 assert outcome#>>'{makeup,owed}'='true';
 perform pg_sleep(0.25);
 return 'saved';
exception when raise_exception then
 if sqlerrm <> 'Stale calendar revision' then raise; end if;
 return 'stale';
end $$;
SQL
race() { echo 'set role service_role; select attempt();' | run_sql; }
outcomes=$( { race & first=$!; race; wait "$first"; } | sort )
test "$outcomes" = $'saved\nstale'
run_sql <<'SQL'
do $$begin
 assert (select count(*)=2 from operational_calendar_changes);
 assert (select count(*)=2 from makeup_credits);
 assert (select count(distinct source_occurrence_id)=2 from makeup_credits);
 assert (select revision=2 from operational_calendar_series);
end$$;
SQL
echo "$mode: real preview, settings invalidation, membership revocation, cancellation, audit, credit, replay, reversal and concurrent retry passed"
# Exercise both upgrade paths with the actual calendar keys, credit constraints
# and attendance foreign keys. For full pupil and recurrence migration coverage,
# supply the trusted schema-only function file described in the release notes.
# The default test substitutes lower-level hours and admin duties.
run_sql < supabase/migrations/202612020010_teacher_day_persistence.sql
run_sql <<'SQL'
alter table people add column first_name text, add column last_name text;
alter table students add column account_id uuid;
update students set account_id=tenant_id;
alter table enrollments add column instrument text;
alter table tenant_memberships add column person_id uuid, add column auth_user_id uuid;
update tenant_memberships set person_id=id,auth_user_id=id;
create table account_holders(tenant_id uuid,account_id uuid,person_id uuid);
create table permissions(id uuid primary key default gen_random_uuid(),key text unique,description text);
create table role_permissions(role_id uuid,permission_id uuid);
SQL
if [[ -n ${CALENDAR_SCHEMA_FUNCTIONS:-} ]]; then
  {
    echo 'create table operational_resource_bindings(tenant_id uuid,location_id text,room_id text,calendar_location text,calendar_room text);'
    sed -n '5,51p' supabase/migrations/202612070009_operational_admin_assignments.sql
    cat "$CALENDAR_SCHEMA_FUNCTIONS"
    echo
    for migration in supabase/migrations/2026120700{10..22}_*.sql; do
      echo "\\echo Applying $migration"
      cat "$migration"
      echo
    done
  } | run_sql
  run_sql < scripts/security/private-calendar-settings.sql
else
  run_sql <<'SQL'
create function validate_recurring_calendar_hours(uuid,uuid) returns void language plpgsql as $$begin end$$;
create function validate_operational_admin(uuid) returns void language plpgsql as $$begin end$$;
SQL
sed '/^-- Preserve the complete/,$d' supabase/migrations/202612070014_calendar_correction_access.sql | sed '/^BEGIN;$/d' | run_sql
sed -n '/^CREATE TABLE IF NOT EXISTS public.operational_enrollment_lifecycles/,/^REVOKE ALL/p' supabase/migrations/202612070018_ongoing_calendar_initial_save.sql | run_sql
sed -n '/^CREATE OR REPLACE FUNCTION public.validate_recurring_calendar_reservations/,/^\$\$;/p' supabase/migrations/202612070022_rolling_calendar_recurrence.sql | run_sql
fi
for migration in supabase/migrations/2026122400{08,09,10}_private_makeup*.sql; do run_sql < "$migration"; done
run_sql < supabase/pending/private-attendance-credits.sql
if [[ -n ${CALENDAR_SCHEMA_FUNCTIONS:-} ]]; then run_sql < supabase/pending/private-makeup-hours.sql; fi
run_sql < scripts/security/combined-private-credits.sql
if [[ -n ${CALENDAR_SCHEMA_FUNCTIONS:-} ]]; then
  {
    echo 'begin; create temp view service_review as'
    cat supabase/pending/headliner-private-service-review.sql
    cat scripts/security/check-private-service-review.sql
    echo 'rollback;'
  } | run_sql
fi
done
