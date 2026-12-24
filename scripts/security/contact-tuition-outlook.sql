-- Isolated PostgreSQL only, after the billing schema and before period fixtures.
begin;
set local plpgsql.check_asserts = on;
alter table enrollments add column instrument text;
create table academy_workspaces(tenant_id uuid, state jsonb);
create table operational_calendar_series(id uuid, tenant_id uuid, student_id uuid, enrollment_id uuid,
  timezone text, starts_on date, through_date date, cancel_from date);
create table operational_calendar_occurrences(id uuid, tenant_id uuid, series_id uuid,
  wall_start timestamp, duration_minutes int, status text);
create function operational_onboarding_owner(uuid,uuid,text) returns void language plpgsql as $$
begin
 if $2 is distinct from $1 or $3 is distinct from 'supabase' then raise insufficient_privilege; end if;
end $$;
do $$
declare
 t uuid := gen_random_uuid();
 a uuid := gen_random_uuid();
 s uuid := gen_random_uuid();
 e uuid := gen_random_uuid();
 r uuid := gen_random_uuid();
 m date := (date_trunc('month',now() at time zone 'UTC')+interval '1 month')::date;
 doc jsonb;
begin
 assert not has_function_privilege('anon','read_contact_tuition_outlook(uuid,uuid,uuid,text)','execute');
 assert not has_function_privilege('authenticated','read_contact_tuition_outlook(uuid,uuid,uuid,text)','execute');
 assert has_function_privilege('service_role','read_contact_tuition_outlook(uuid,uuid,uuid,text)','execute');
 insert into academy_workspaces values(t,'{"setup":{"school":[{"values":{"timezone":"UTC"}}],"plans":[],"services":[]}}');
 insert into students values(s,t,a,null);
 insert into enrollments values(e,t,s,'active','private','Monthly','{}','Piano'),
   (gen_random_uuid(),t,s,'ended','private','Monthly','{}','Ended');
 insert into operational_calendar_series values(r,t,s,e,'UTC',m,m+40,null);
 insert into operational_calendar_occurrences values
   (gen_random_uuid(),t,r,m,30,'confirmed'),(gen_random_uuid(),t,r,m+7,30,'cancelled'),
   (gen_random_uuid(),t,r,m-1,30,'confirmed'),(gen_random_uuid(),gen_random_uuid(),r,m,30,'confirmed');
 doc := read_contact_tuition_outlook(t,a,t,'supabase');
 assert jsonb_array_length(doc->'subscriptions')=1;
 assert doc#>>'{subscriptions,0,lessons}'='1' and doc#>>'{subscriptions,0,complete}'='true';
 assert (read_contact_tuition_outlook(t,gen_random_uuid(),t,'supabase')->'subscriptions')='[]'::jsonb;
 update operational_calendar_series set cancel_from=m+14;
 assert read_contact_tuition_outlook(t,a,t,'supabase')#>>'{subscriptions,0,complete}'='false';
 begin
   perform read_contact_tuition_outlook(t,a,gen_random_uuid(),'supabase');
   raise exception 'Unauthorized access';
 exception when insufficient_privilege then null;
 end;
end $$;
rollback;
