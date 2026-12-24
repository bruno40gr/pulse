-- Synthetic schools only. Roll back every agreement and fixture.
begin;
set local plpgsql.check_asserts=on;
alter table enrollments add column instrument text;
create table academy_workspaces(tenant_id uuid,revision bigint,state jsonb);
create function operational_onboarding_owner(uuid,uuid,text) returns void language plpgsql as $$
begin
  if $1 is distinct from $2 or $3 is distinct from 'supabase' then raise insufficient_privilege; end if;
end $$;
do $$
declare
  t uuid:=gen_random_uuid(); a uuid:=gen_random_uuid(); s uuid:=gen_random_uuid();
  e uuid:=gen_random_uuid(); other uuid:=gen_random_uuid(); first_id uuid; next_id uuid;
  agreement jsonb:='{"anchor":"2028-01-31","startsOn":"2028-02-03","plan":"monthly","revision":7,"service":"piano",
    "minutes":30,"level":"level1","catalogueCents":4000,"rateCents":3600,"overrideEvidence":"Signed exception","evidence":"Agreement 1"}';
  bad jsonb; role_name text;
begin
  assert exists(select from contact_billing_links where native_id=enrollment_id and approval is null);
  assert not exists(select from contact_billing_terms b left join contact_billing_links l using(enrollment_id)
    where l.native_id is distinct from b.enrollment_id);
  foreach role_name in array array['anon','authenticated','service_role'] loop
    assert not has_function_privilege(role_name,'record_contact_billing_cycle(uuid,uuid,uuid,uuid,uuid,jsonb,integer,date,text)','execute');
    assert not has_table_privilege(role_name,'contact_billing_links','SELECT,INSERT,UPDATE,DELETE');
  end loop;
  insert into accounts values(a,t,'Test');
  insert into people values(s,t,'Test','One');
  insert into students values(s,t,a,s);
  insert into enrollments values(e,t,s,'active','private','Monthly','{"duration":"30","level":"1"}','Piano');
  insert into academy_workspaces values(t,7,'{"setup":{
    "school":[{"values":{"catalogueSettings":"{\"enabledLevels\":[\"level1\"]}"}}],
    "services":[{"id":"piano","values":{"name":"Piano","formats":"[\"private\"]","scheduling":"[\"Recurring appointments\"]",
      "durations":"30, 60","levelIds":"[\"level1\"]","planIds":"[]"}}],
    "plans":[{"id":"monthly","values":{"kind":"Subscription","cadence":"Monthly","first":"Remaining scheduled lessons",
      "basis":"Per scheduled lesson","durationPrices":"[{\"minutes\":30,\"price\":\"40\"}]"}}]}}');
  begin
    insert into contact_billing_terms values(t,a,s,e,null,'2028-02-03',null,'2028-01-31','Monthly','monthly',7,
      4000,'Per scheduled lesson','Full amount',t,'Unreviewed');
    raise exception 'Direct insert bypassed identity review';
  exception when foreign_key_violation then null; end;
  begin
    perform record_contact_billing_cycle(t,a,s,e,t,agreement,0,null,'Calendar');
    raise exception 'Missing issue date accepted';
  exception when raise_exception then assert sqlerrm='Check issue evidence'; end;
  begin
    perform record_contact_billing_cycle(t,a,s,e,other,agreement,0,'2028-01-22','Calendar');
    raise exception 'Wrong owner accepted';
  exception when insufficient_privilege then null; end;
  begin
    perform record_contact_billing_cycle(t,other,s,e,t,agreement,0,'2028-01-22','Calendar');
    raise exception 'Wrong account accepted';
  exception when no_data_found then null; end;
  foreach bad in array array['{"revision":6}','{"level":"level4"}','{"minutes":45}','{"plan":"fake"}',
    '{"overrideEvidence":null}','{"catalogueCents":3600}','{"evidence":""}','{"anchor":null}']::jsonb[] loop
    begin
      perform record_contact_billing_cycle(t,a,s,e,t,agreement||bad,0,'2028-01-22','Calendar');
      raise exception 'Invalid agreement accepted %',bad;
    exception when no_data_found then null;
      when raise_exception then assert sqlerrm not like 'Invalid agreement accepted%'; end;
  end loop;
  begin
    perform record_contact_billing_cycle(t,a,s,e,t,agreement,1,'2028-02-22','Calendar');
    raise exception 'Gap accepted';
  exception when raise_exception then assert sqlerrm='Missing preceding cycle'; end;
  assert not exists(select from contact_billing_links where enrollment_id=e);
  first_id:=record_contact_billing_cycle(t,a,s,e,t,agreement,0,'2028-01-22','Calendar');
  assert first_id=record_contact_billing_cycle(t,a,s,e,t,agreement,0,'2028-01-22','Calendar');
  assert exists(select from contact_billing_terms where enrollment_id=e and rate_cents=3600 and setup_revision=7);
  assert exists(select from contact_billing_periods where id=first_id and service_start='2028-02-03' and service_end='2028-02-29');
  begin
    perform record_contact_billing_cycle(t,a,s,e,t,agreement,0,'2028-01-23','Calendar');
    raise exception 'Conflicting date accepted';
  exception when raise_exception then assert sqlerrm='Conflicting cycle retry'; end;
  begin
    perform record_contact_billing_cycle(t,a,s,e,t,agreement||'{"rateCents":4000}',1,'2028-02-22','Calendar');
    raise exception 'Repricing accepted';
  exception when raise_exception then assert sqlerrm='Existing agreement differs'; end;
  update academy_workspaces set revision=8,state='{}';
  next_id:=record_contact_billing_cycle(t,a,s,e,t,agreement,1,'2028-02-22','Calendar');
  assert exists(select from contact_billing_periods where id=next_id and service_start='2028-02-29' and service_end='2028-03-31');
  assert not exists(select from native_enrollment_identities where enrollment_id=e);
  assert not exists(select from contact_charges where tenant_id=t);
  assert not exists(select from contact_tuition_totals);
end $$;
rollback;
