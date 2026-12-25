-- Synthetic schools only. Roll back every agreement and fixture.
begin;
set local plpgsql.check_asserts=on;
alter table enrollments add column instrument text;
alter table people add column custom_fields jsonb;
create table instructors(tenant_id uuid,person_id uuid);
create table academy_workspaces(tenant_id uuid,revision bigint,state jsonb);
create table operational_calendar_series(id uuid primary key,tenant_id uuid,student_id uuid,enrollment_id uuid,
  timezone text,starts_on date,through_date date,cancel_from date);
create table operational_calendar_occurrences(id uuid primary key default gen_random_uuid(),tenant_id uuid,
  series_id uuid references operational_calendar_series,wall_start timestamp,duration_minutes integer,status text,original_date date);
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
  series uuid:=gen_random_uuid(); invoice uuid:=gen_random_uuid(); preview jsonb; changed jsonb;
  sib uuid:=gen_random_uuid(); fixed_id uuid; second_invoice uuid:=gen_random_uuid();
  settings jsonb:='{"version":1,"enabledLevels":["level1"],"discounts":[],"discountPolicy":{"combination":"best","order":"percentage-first"}}';
  rules jsonb:='[{"id":"sib","name":"Sibling","amount":"10","unit":"%","match":"all","conditions":[{"id":"a","field":"familyStudents","comparison":"gte","value":"2"}]},
    {"id":"multi","name":"Multi","amount":"10","unit":"%","match":"all","conditions":[{"id":"b","field":"activeEnrollments","comparison":"gte","value":"2"}]}]';
  facts jsonb:='{"familyStudents":2,"activeEnrollments":2}';
  bad jsonb; role_name text;
begin
  assert exists(select from contact_billing_links where native_id=enrollment_id and approval is null);
  assert not exists(select from contact_billing_terms b left join contact_billing_links l using(enrollment_id)
    where l.native_id is distinct from b.enrollment_id);
  foreach role_name in array array['anon','authenticated','service_role'] loop
    assert not has_function_privilege(role_name,'contact_cycle_discounts(jsonb,jsonb,date,integer)','execute');
    assert not has_table_privilege(role_name,'contact_cycle_drafts','SELECT,INSERT,UPDATE,DELETE');
    assert not has_function_privilege(role_name,'contact_period_gross(uuid,uuid,uuid,uuid,uuid)','execute');
    assert not has_function_privilege(role_name,'preview_contact_cycle_draft(uuid,uuid,uuid,uuid,uuid)','execute');
    assert not has_function_privilege(role_name,'save_contact_cycle_draft(uuid,uuid,uuid,uuid,uuid,uuid,date,jsonb,text)','execute');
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
  -- Fixed fees use the agreed cycle boundaries, including leap February.
  update academy_workspaces set revision=9,state=jsonb_set(state,'{setup,plans,0,values}',
    '{"kind":"Subscription","cadence":"Monthly","basis":"Fixed amount","first":"Prorate by calendar days","price":"145"}');
  insert into enrollments values(other,t,s,'active','private','Monthly','{"duration":"30","level":"1"}','Piano');
  next_id:=record_contact_billing_cycle(t,a,s,other,t,
    agreement||'{"revision":9,"catalogueCents":14500,"rateCents":14500,"overrideEvidence":null}',0,'2028-01-22','Calendar');
  -- Jan 31 through Feb 28 spans 29 days. Starting Feb 3 leaves 26 days.
  update academy_workspaces set state=jsonb_set(state,'{setup,school,0,values,catalogueSettings}',to_jsonb(settings::text));
  fixed_id:=next_id;
  assert preview_contact_cycle_draft(t,a,s,t,next_id)->>'grossCents'='13000';
  update academy_workspaces set revision=8,state='{}';
  next_id:=record_contact_billing_cycle(t,a,s,e,t,agreement,1,'2028-02-22','Calendar');
  assert exists(select from contact_billing_periods where id=next_id and service_start='2028-02-29' and service_end='2028-03-31');
  assert not exists(select from native_enrollment_identities where enrollment_id=e);
  assert not exists(select from contact_charges where tenant_id=t);
  assert not exists(select from contact_tuition_totals);
  update academy_workspaces set state='{"setup":{"school":[{"values":{"timezone":"America/Los_Angeles"}}]}}';
  update academy_workspaces set state=jsonb_set(state,'{setup,school,0,values,catalogueSettings}',to_jsonb(settings::text));
  insert into operational_calendar_series values(series,t,s,e,'America/Los_Angeles','2028-01-31','2028-03-30',null);
  insert into operational_calendar_occurrences(tenant_id,series_id,wall_start,duration_minutes,status) values
    (t,series,'2028-02-01',30,'confirmed'),(t,series,'2028-02-08',30,'confirmed'),
    (t,series,'2028-02-15',30,'cancelled'),(t,series,'2028-02-22',30,'confirmed'),
    (t,series,'2028-02-29',30,'confirmed'),(t,series,'2028-03-31',30,'confirmed');
  update operational_calendar_occurrences set original_date=wall_start::date;
  preview:=preview_contact_cycle_draft(t,a,s,t,first_id);
  assert preview->>'grossCents'='7200' and preview->>'remainingLessons'='2'
    and jsonb_array_length(preview->'lessons')=3;
  assert preview_contact_cycle_draft(t,a,s,t,next_id)->>'grossCents'='3600';
  update operational_calendar_occurrences set wall_start='2028-03-01' where original_date='2028-02-22';
  begin
    perform preview_contact_cycle_draft(t,a,s,t,first_id);
    raise exception 'Moved-out lesson silently reduced tuition';
  exception when sqlstate 'PT409' then assert sqlerrm='Review lesson moved across billing boundary'; end;
  begin
    perform preview_contact_cycle_draft(t,a,s,t,next_id);
    raise exception 'Moved-in lesson increased tuition';
  exception when sqlstate 'PT409' then assert sqlerrm='Review lesson moved across billing boundary'; end;
  update operational_calendar_occurrences set wall_start='2028-02-02' where original_date='2028-02-22';
  begin
    perform preview_contact_cycle_draft(t,a,s,t,first_id);
    raise exception 'Move across service start silently reduced tuition';
  exception when sqlstate 'PT409' then assert sqlerrm='Review lesson moved across billing boundary'; end;
  update operational_calendar_occurrences set wall_start=original_date where original_date='2028-02-22';
  begin
    perform preview_contact_cycle_draft(t,a,other,t,first_id);
    raise exception 'Wrong student accepted';
  exception when no_data_found then null; end;
  begin
    perform preview_contact_cycle_draft(t,a,s,other,first_id);
    raise exception 'Wrong actor accepted';
  exception when insufficient_privilege then null; end;
  update operational_calendar_series set cancel_from='2028-02-27';
  begin
    perform preview_contact_cycle_draft(t,a,s,t,first_id);
    raise exception 'Incomplete calendar accepted';
  exception when raise_exception then assert sqlerrm='Calendar does not cover the cycle'; end;
  update operational_calendar_series set cancel_from=null;
  update operational_calendar_occurrences set wall_start='2028-02-09' where wall_start='2028-02-08';
  begin
    perform save_contact_cycle_draft(t,a,s,t,first_id,invoice,'2028-02-10',preview,'Reviewed');
    raise exception 'Stale lesson date accepted';
  exception when sqlstate 'PT409' then null; end;
  changed:=preview_contact_cycle_draft(t,a,s,t,first_id);
  begin
    perform save_contact_cycle_draft(t,a,s,t,first_id,invoice,'2028-02-10',changed||'{"grossCents":1}','Reviewed');
    raise exception 'Tampered amount accepted';
  exception when sqlstate 'PT409' then null; end;
  begin
    perform save_contact_cycle_draft(t,a,s,t,first_id,invoice,'2028-02-10',changed,' ');
    raise exception 'Missing reconciliation accepted';
  exception when raise_exception then assert sqlerrm like 'Review due date%'; end;
  begin
    perform save_contact_cycle_draft(t,a,s,t,first_id,invoice,'2028-01-01',changed,'Reviewed');
    raise exception 'Due before issue accepted';
  exception when raise_exception then assert sqlerrm like 'Check verified%'; end;
  assert not exists(select from contact_tuition_totals where period_id=first_id);
  assert invoice=save_contact_cycle_draft(t,a,s,t,first_id,invoice,'2028-02-10',changed,'Reviewed');
  assert invoice=save_contact_cycle_draft(t,a,s,t,first_id,invoice,'2028-02-10',changed,'Reviewed');
  begin
    perform save_contact_cycle_draft(t,a,s,t,first_id,other,'2028-02-10',changed,'Reviewed');
    raise exception 'Second draft accepted';
  exception when sqlstate 'PT409' then null; end;
  assert exists(select from contact_charges where id=invoice and issued_at is null and cents=7200
    and invoice_detail#>>'{lines,0,rate}'='7200');
  assert not exists(select from contact_tuition_coverage where period_id=first_id);
  settings:=jsonb_set(settings,'{discounts}','[
    {"id":"family","name":"Additional","tuitionScope":"additional","unit":"%","amount":"10","match":"all","conditions":[{"field":"status","comparison":"eq","value":"active"}]},
    {"id":"self","name":"Teacher","tuitionScope":"teacher","unit":"%","amount":"50","match":"all","conditions":[{"field":"status","comparison":"eq","value":"active"}]}]');
  update academy_workspaces set state=jsonb_set(state,'{setup,school,0,values,catalogueSettings}',to_jsonb(settings::text));
  insert into instructors values(sib,s),(t,sib);
  preview:=preview_contact_cycle_draft(t,a,s,t,fixed_id);
  assert preview->>'netCents'='13000' and preview#>>'{scope,additional}'='false';
  assert contact_cycle_discounts(settings,'{"status":"active","scope":{"additional":true,"teacher":false}}','2028-02-03',7200)->>'netCents'='6480';
  assert contact_cycle_discounts(settings,'{"status":"active","scope":{"additional":true,"teacher":true}}','2028-02-03',7200)->>'netCents'='3600';
  insert into instructors values(t,s);
  begin
    perform preview_contact_cycle_draft(t,a,s,t,fixed_id);
    raise exception 'Unknown teacher status accepted';
  exception when raise_exception then assert sqlerrm='Check discount eligibility'; end;
  update people set custom_fields='{"staff_status":"active"}' where id=s;
  assert preview_contact_cycle_draft(t,a,s,t,fixed_id)->>'netCents'='6500';
  begin
    perform save_contact_cycle_draft(t,a,s,t,fixed_id,second_invoice,'2028-02-10',preview,'Reviewed');
    raise exception 'Stale teacher eligibility accepted';
  exception when sqlstate 'PT409' then null; end;
  settings:=jsonb_set(settings,'{discounts}',rules);
  update academy_workspaces set state=jsonb_set(state,'{setup,school,0,values,catalogueSettings}',to_jsonb(settings::text));
  preview:=preview_contact_cycle_draft(t,a,s,t,fixed_id);
  assert preview#>>'{applied,0,id}'='multi' and preview->>'netCents'='11700';
  begin
    perform preview_contact_cycle_draft(t,a,s,t,next_id);
    raise exception 'Discount applied to negotiated exception';
  exception when raise_exception then assert sqlerrm like 'Review individual pricing%'; end;
  insert into people values(sib,t,'Test','Sibling');
  insert into students values(sib,t,a,sib);
  insert into enrollments values(gen_random_uuid(),t,sib,'active','group','Monthly','{}','Band');
  preview:=preview_contact_cycle_draft(t,a,s,t,fixed_id);
  assert preview#>>'{applied,0,id}'='sib' and preview->>'netCents'='11700' and jsonb_array_length(preview->'applied')=1;
  settings:=jsonb_set(settings,'{discountPolicy,combination}','"combine"');
  update academy_workspaces set state=jsonb_set(state,'{setup,school,0,values,catalogueSettings}',to_jsonb(settings::text));
  begin
    perform save_contact_cycle_draft(t,a,s,t,fixed_id,second_invoice,'2028-02-10',preview,'Reviewed');
    raise exception 'Superseded policy accepted';
  exception when sqlstate 'PT409' then null; end;
  changed:=preview_contact_cycle_draft(t,a,s,t,fixed_id);
  assert changed->>'netCents'='10530' and changed->>'discountCents'='2470';
  perform save_contact_cycle_draft(t,a,s,t,fixed_id,second_invoice,'2028-02-10',changed,'Reviewed');
  assert exists(select from contact_charges where id=second_invoice and cents=10530 and issued_at is null);
  settings:=jsonb_set(settings,'{discounts,0,unit}','"$"');
  assert contact_cycle_discounts(settings,facts,'2028-02-03',8000)->>'netCents'='6200';
  settings:=jsonb_set(settings,'{discountPolicy,order}','"fixed-first"');
  assert contact_cycle_discounts(settings,facts,'2028-02-03',8000)->>'netCents'='6300';
  settings:=jsonb_set(settings,'{discounts,0,endsOn}','"2028-02-02"');
  assert contact_cycle_discounts(settings,facts,'2028-02-03',8000)->>'netCents'='7200';
  begin
    perform contact_cycle_discounts(settings,'{}','2028-02-03',8000);
    raise exception 'Missing facts ignored';
  exception when raise_exception then assert sqlerrm='Check discount eligibility'; end;
  assert not exists(select from contact_cash_receipts where tenant_id=t);
end $$;
rollback;
