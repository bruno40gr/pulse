-- Synthetic schools only. Roll back every agreement and fixture.
begin;
set local plpgsql.check_asserts=on;
alter table enrollments add column instrument text;
alter table people add column custom_fields jsonb;
create table instructors(tenant_id uuid,person_id uuid);
create table makeup_credits(id uuid primary key default gen_random_uuid(),tenant_id uuid,student_id uuid,
  enrollment_id uuid,status text not null,source_occurrence_id uuid,booked_occurrence_id uuid);
create table academy_workspaces(tenant_id uuid,revision bigint,state jsonb);
create table operational_calendar_series(id uuid primary key,tenant_id uuid,student_id uuid,enrollment_id uuid,
  timezone text,starts_on date,through_date date,cancel_from date);
create table operational_calendar_series_students(series_id uuid,tenant_id uuid,enrollment_id uuid,student_id uuid,
  joined_on date not null,left_on date,primary key(series_id,enrollment_id));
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
    assert not has_function_privilege(role_name,'calculate_contact_cycle_draft(uuid,uuid,uuid,uuid,uuid)','execute');
    assert not has_function_privilege(role_name,'recheck_contact_cycle_issue()','execute');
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
  assert not contact_subscription_covers_period(null,'2028-02-01','2028-02-01','2028-03-01');
  assert contact_subscription_covers_period('2028-02-29',null,'2028-02-01','2028-03-01');
  begin
    update enrollments set custom_fields=custom_fields||'{"ended_at":"2028-02-10"}' where id=e;
    perform record_contact_billing_cycle(t,a,s,e,t,agreement,0,'2028-01-22','Calendar');
    raise exception 'Partial period accepted';
  exception when raise_exception then assert sqlerrm='Review final cycle'; end;
  -- Private tuition retains the standard price and the individual agreement.
  update academy_workspaces set state=jsonb_set(jsonb_set(state,'{setup,services,0,values,formats}',
    to_jsonb('["private","semi"]'::text)),'{setup,plans,0,values,formatDurationPrices}',
    to_jsonb('[{"format":"semi","minutes":30,"price":"35"}]'::text)) where tenant_id=t;
  begin
    update academy_workspaces set state=jsonb_insert(state,'{setup,plans,1}',
      '{"id":"other","values":{"kind":"Subscription","cadence":"Monthly","basis":"Per scheduled lesson","price":"35"}}')
      where tenant_id=t;
    perform record_contact_billing_cycle(t,a,s,e,t,agreement,0,'2028-01-22','Calendar');
    raise exception 'Competing rates accepted';
  exception when raise_exception then assert sqlerrm='Review competing lesson plans'; end;
  -- A plan price for private 30 cannot override a service that only offers semi 30.
  for bad in select value from jsonb_array_elements('[
    [{"format":"private","minutes":60},{"format":"semi","minutes":30}],
    [{"format":"private","minutes":30},{"format":"private","minutes":30},{"format":"semi","minutes":60}],
    [{"format":"private","minutes":30},{"format":"semi","minutes":30}],
    [{"format":"private","minutes":30},{"format":"semi","minutes":"60"}],
    []]'::jsonb) loop
    begin
      update academy_workspaces set state=jsonb_set(state,'{setup,services,0,values,offeredPairs}',to_jsonb(bad::text)) where tenant_id=t;
      perform record_contact_billing_cycle(t,a,s,e,t,agreement,0,'2028-01-22','Calendar');
      raise exception 'Unavailable lesson accepted';
    exception when raise_exception then assert sqlerrm='Review offered lesson lengths'; end;
  end loop;
  assert not exists(select from contact_billing_links where enrollment_id=e);
  update academy_workspaces set state=jsonb_set(state,'{setup,services,0,values,offeredPairs}',
    to_jsonb('[{"format":"private","minutes":30},{"format":"semi","minutes":60}]'::text)) where tenant_id=t;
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
  perform rehearse_makeup(t,a,s,e,series,first_id);
  -- A separately booked makeup adds no charge, even on a regular lesson day.
  insert into operational_calendar_occurrences(tenant_id,series_id,wall_start,duration_minutes,status,original_date)
    values(t,series,'2028-02-08 15:00',30,'confirmed','2028-02-07');
  insert into makeup_credits(tenant_id,student_id,enrollment_id,status,source_occurrence_id,booked_occurrence_id)
    select t,s,e,'booked',(select id from operational_calendar_occurrences where original_date='2028-02-22'),id
    from operational_calendar_occurrences where original_date='2028-02-07';
  changed:=preview_contact_cycle_draft(t,a,s,t,first_id);
  assert changed->'lessons'=preview->'lessons' and changed->>'grossCents'='7200'
    and jsonb_array_length(changed->'excludedMakeups')=1;
  update makeup_credits set status='used' where tenant_id=t;
  begin
    perform save_contact_cycle_draft(t,a,s,t,first_id,invoice,'2028-02-10',changed,'Reviewed');
    raise exception 'Changed makeup evidence accepted';
  exception when sqlstate 'PT409' then assert sqlerrm='Review changed tuition'; end;
  update makeup_credits set enrollment_id=null where tenant_id=t;
  begin
    perform preview_contact_cycle_draft(t,a,s,t,first_id);
    raise exception 'Unassigned credit accepted';
  exception when sqlstate 'PT409' then assert sqlerrm='Review makeup booking link'; end;
  delete from makeup_credits where tenant_id=t;
  delete from operational_calendar_occurrences where original_date='2028-02-07';
  -- A confirmed one-time move must preserve the original draft snapshot
  -- and count exactly once, even when the destination month already has lessons.
  update operational_calendar_occurrences set billing_wall_start=wall_start,wall_start='2028-03-01'
    where original_date='2028-02-22';
  changed:=preview_contact_cycle_draft(t,a,s,t,first_id);
  assert changed->'lessons'=preview->'lessons' and changed->>'grossCents'='7200';
  assert preview_contact_cycle_draft(t,a,s,t,next_id)->>'grossCents'='3600';
  raise notice 'Retained tuition date: original and destination totals unchanged';
  update operational_calendar_occurrences set billing_wall_start=null where original_date='2028-02-22';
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
  begin
    update enrollments set custom_fields=custom_fields||'{"ended_at":"2028-01-31"}' where id=e;
    perform save_contact_cycle_draft(t,a,s,t,first_id,invoice,'2028-02-10',changed,'Reviewed');
    raise exception 'Ended subscription accepted';
  exception when raise_exception then assert sqlerrm='Review final cycle'; end;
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
  update enrollments set custom_fields=custom_fields||'{"ended_at":"2028-02-02"}' where id=e;
  changed:=preview_contact_cycle_draft(t,a,s,t,fixed_id);
  assert jsonb_array_length(changed->'familyGross')=1 and changed#>>'{scope,additional}'='false';
  update enrollments set custom_fields=custom_fields-'ended_at' where id=e;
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
do $$
declare
  rate_path text[]; bad_rates jsonb; kind text; t uuid; a uuid; s uuid; e uuid; anchor_student uuid; anchor_enrollment uuid;
  series uuid; agreement jsonb; period uuid; anchor_period uuid; preview jsonb; invoice uuid;
  settings jsonb:='{"version":1,"enabledLevels":["level1"],"discounts":[],"discountPolicy":{"combination":"best","order":"percentage-first"}}';
begin
  foreach kind in array array['group','semi-private'] loop
    t:=gen_random_uuid(); a:=gen_random_uuid(); s:=gen_random_uuid(); e:=gen_random_uuid();
    anchor_student:=gen_random_uuid(); anchor_enrollment:=gen_random_uuid();
    series:=gen_random_uuid(); invoice:=gen_random_uuid();
    insert into accounts values(a,t,'Class');
    insert into people values(s,t,'Test','Member'),(anchor_student,t,'Test','Anchor');
    insert into students values(s,t,a,s),(anchor_student,t,a,anchor_student);
    insert into enrollments values
      (e,t,s,'active',kind,'Monthly','{"duration":"30","level":"1","service_id":"music"}','Music'),
      (anchor_enrollment,t,anchor_student,'active',kind,'Monthly','{"duration":"30","level":"1","service_id":"music","plan_id":"m"}','Music');
    insert into academy_workspaces values(t,7,jsonb_set('{"setup":{
      "school":[{"values":{"timezone":"America/Los_Angeles"}}],
      "services":[{"id":"music","values":{"name":"Music","formats":"[\"group\",\"semi\"]","scheduling":"[\"Recurring appointments\"]",
        "durations":"30","levelIds":"[\"level1\"]","planIds":"[\"m\"]","ownPrice":"Has its own price",
        "durationPrices":"[{\"minutes\":30,\"price\":\"35\"}]"}}],
      "plans":[{"id":"m","values":{"kind":"Subscription","cadence":"Monthly","first":"Full amount",
        "basis":"Per scheduled lesson","price":"55"}}]}}','{setup,school,0,values,catalogueSettings}',to_jsonb(settings::text)));
    agreement:=jsonb_build_object('format',kind)||'{"anchor":"2027-01-01","startsOn":"2027-01-01","plan":"m","revision":7,
      "service":"music","minutes":30,"level":"level1","catalogueCents":3500,"rateCents":3500,"overrideEvidence":null,"evidence":"Reviewed"}'::jsonb;
    begin
      perform record_contact_billing_cycle(t,a,s,e,t,agreement,0,'2026-12-24','Reviewed');
      raise exception 'Inferred a class plan';
    exception when raise_exception then assert sqlerrm='Review enrollment format and class assignment'; end;
    update enrollments set custom_fields=custom_fields||'{"plan_id":"m"}' where id=e;
    -- Group uses a service table. Semi-private uses the school plan.
    -- Neither may silently take the standard $40 price for 30 minutes.
    if kind='semi-private' then
      update academy_workspaces set state=jsonb_set(state #- '{setup,services,0,values,durationPrices}',
        '{setup,services,0,values,ownPrice}',to_jsonb('Uses the school''s pricing'::text)) where tenant_id=t;
      rate_path:=array['setup','plans','0','values'];
    else
      rate_path:=array['setup','services','0','values'];
    end if;
    update academy_workspaces set state=jsonb_set(state,rate_path||array['durationPrices'],
      to_jsonb('[{"minutes":30,"price":"40"}]'::text)) where tenant_id=t;
    foreach bad_rates in array array[
      '[]'::jsonb,
      '[{"format":"semi","minutes":30,"price":"35"},{"format":"semi","minutes":30,"price":"36"}]'::jsonb,
      '[{"format":"group","minutes":30,"price":35}]'::jsonb,
      '[{"format":"group","minutes":45,"price":"35"},{"format":"semi","minutes":60,"price":"73"}]'::jsonb
    ] loop
      update academy_workspaces set state=jsonb_set(state,rate_path||array['formatDurationPrices'],
        to_jsonb(bad_rates::text)) where tenant_id=t;
      begin
        perform record_contact_billing_cycle(t,a,s,e,t,agreement,0,'2027-01-01','Reviewed');
        raise exception 'Invalid format rate accepted';
      exception when raise_exception then assert sqlerrm in ('Review format prices','Missing format price'); end;
      assert not exists(select from contact_billing_links where enrollment_id=e);
    end loop;
    update academy_workspaces set state=jsonb_set(state,rate_path||array['formatDurationPrices'],
      to_jsonb('[{"format":"group","minutes":30,"price":"35"},{"format":"semi","minutes":30,"price":"35"},{"format":"semi","minutes":60,"price":"73"}]'::text)) where tenant_id=t;
    begin
      perform record_contact_billing_cycle(t,a,s,e,t,agreement||'{"catalogueCents":4000,"rateCents":4000}'::jsonb,0,'2027-01-01','Reviewed');
      raise exception 'Private rate accepted for class';
    exception when raise_exception then assert sqlerrm='Verify catalogue rate and individual agreement'; end;
    if kind='semi-private' then
      -- Exercise the edited 60-minute rate, then roll back the fixture.
      begin
        update enrollments set custom_fields=custom_fields||'{"duration":"60"}' where id=e;
        update academy_workspaces set state=jsonb_set(state,'{setup,services,0,values,durations}','"30, 60"')
          where tenant_id=t;
        perform record_contact_billing_cycle(t,a,s,e,t,
          agreement||'{"minutes":60,"catalogueCents":7300,"rateCents":7300}'::jsonb,0,'2027-01-01','Reviewed');
        assert (select rate_cents=7300 from contact_billing_terms where enrollment_id=e);
        raise exception sqlstate 'PT001' using message='Rollback temporary 60 minute case';
      exception when sqlstate 'PT001' then null; end;
    end if;
    period:=record_contact_billing_cycle(t,a,s,e,t,agreement,0,'2027-01-01','Reviewed');
    anchor_period:=record_contact_billing_cycle(t,a,anchor_student,anchor_enrollment,t,agreement,0,'2027-01-01','Reviewed');
    insert into operational_calendar_series values(series,t,anchor_student,anchor_enrollment,'America/Los_Angeles','2026-12-01','2027-02-28',null);
    insert into operational_calendar_series_students values(series,t,e,s,'2027-01-01','2027-02-01'),
      (series,t,anchor_enrollment,anchor_student,'2026-12-01','2027-01-01');
    insert into operational_calendar_occurrences(tenant_id,series_id,wall_start,duration_minutes,status,original_date)
      select t,series,d,30,'confirmed',d::date from generate_series(timestamp '2027-01-06',timestamp '2027-01-27','7 days') d;
    begin
      perform preview_contact_cycle_draft(t,a,anchor_student,t,anchor_period);
      raise exception 'Departed anchor billed';
    exception when no_data_found then null; end;
    preview:=preview_contact_cycle_draft(t,a,s,t,period);
    assert preview->>'netCents'='14000' and preview->>'format'=kind and preview#>>'{seat,series}'=series::text;
    update operational_calendar_series_students set left_on='2027-01-20' where enrollment_id=e;
    begin
      perform save_contact_cycle_draft(t,a,s,t,period,invoice,'2027-01-01',preview,'Checked');
      raise exception 'Partial membership billed';
    exception when raise_exception then assert sqlerrm='Review partial class membership'; end;
    update operational_calendar_series_students set left_on=null where series_id=series;
    begin
      perform save_contact_cycle_draft(t,a,s,t,period,invoice,'2027-01-01',preview,'Checked');
      raise exception 'Changed membership accepted';
    exception when sqlstate 'PT409' then assert sqlerrm='Review changed tuition'; end;
    insert into makeup_credits(tenant_id,student_id,enrollment_id,status,booked_occurrence_id)
      select t,s,e,'used',id from operational_calendar_occurrences where series_id=series and original_date='2027-01-06';
    preview:=preview_contact_cycle_draft(t,a,s,t,period);
    assert preview->>'grossCents'='10500' and jsonb_array_length(preview->'excludedMakeups')=1;
    assert invoice=save_contact_cycle_draft(t,a,s,t,period,invoice,'2027-01-01',preview,'Checked');
    assert invoice=save_contact_cycle_draft(t,a,s,t,period,invoice,'2027-01-01',preview,'Checked');
    preview:=preview_contact_cycle_draft(t,a,anchor_student,t,anchor_period);
    perform save_contact_cycle_draft(t,a,anchor_student,t,anchor_period,gen_random_uuid(),'2027-01-01',preview,'Checked');
    assert (select count(*)=1 from contact_charges where tenant_id=t and cents=14000 and issued_at is null);
    assert (select count(*)=1 from contact_charges where tenant_id=t and cents=10500 and issued_at is null);
    assert not exists(select from contact_tuition_coverage where tenant_id=t);
    begin
      update academy_workspaces set state=jsonb_set(state,'{setup,school,0,values,catalogueSettings}',
        to_jsonb(jsonb_set(settings,'{discounts}','[{"id":"new","name":"New","unit":"%","amount":"10","match":"all","conditions":[{"field":"status","comparison":"eq","value":"active"}]}]')::text))
        where tenant_id=t;
      update contact_charges set issued_at='2027-01-01 08:00+00',issued_by=t where id=invoice;
      raise exception 'Changed discount accepted';
    exception when sqlstate 'PT409' then assert sqlerrm='Review changed tuition'; end;
    -- The school is still in December at 07:59 UTC.
    begin
      update contact_charges set issued_at='2027-01-01 07:59+00',issued_by=t where id=invoice;
      raise exception 'Early invoice accepted';
    exception when sqlstate 'PT409' then assert sqlerrm='Check the scheduled issue date'; end;
    begin
      delete from makeup_credits where tenant_id=t and student_id=s;
      update contact_charges set issued_at='2027-01-01 08:00+00',issued_by=t where id=invoice;
      raise exception 'Changed makeup accepted';
    exception when sqlstate 'PT409' then assert sqlerrm='Review changed tuition'; end;
    begin
      update operational_calendar_occurrences set wall_start=wall_start+interval '1 day'
        where series_id=series and original_date='2027-01-13';
      update contact_charges set issued_at='2027-01-01 08:00+00',issued_by=t where id=invoice;
      raise exception 'Same-price date change accepted';
    exception when sqlstate 'PT409' then assert sqlerrm='Review changed tuition'; end;
    assert not exists(select from contact_tuition_coverage where tenant_id=t);
    update academy_workspaces set revision=revision+1 where tenant_id=t;
    update contact_charges set issued_at='2027-01-01 08:00+00',issued_by=t where id=invoice;
    perform contact_invoice_workspace(t,a,t,jsonb_build_object('kind','issue','id',invoice));
    assert (select count(*)=1 from contact_tuition_coverage where tenant_id=t and period_id=period);
    assert (select count(*)=1 from contact_charges where tenant_id=t and issued_at is null);
    preview:=jsonb_build_object('kind','cash','id',gen_random_uuid(),'student',s,'cents',4000,'expected',10500);
    perform contact_invoice_workspace(t,a,t,preview);
    perform contact_invoice_workspace(t,a,t,preview);
    assert (select count(*)=1 and sum(cents)=4000 from contact_cash_allocations where tenant_id=t and charge_id=invoice);
    begin
      perform contact_invoice_workspace(t,a,t,preview||jsonb_build_object('id',gen_random_uuid()));
      raise exception 'Stale balance accepted';
    exception when sqlstate 'P0001' then assert sqlerrm='balance changed'; end;
    perform contact_invoice_workspace(t,a,t,preview||jsonb_build_object('id',gen_random_uuid(),'cents',6500,'expected',6500));
    assert (select count(*)=2 and sum(cents)=10500 from contact_cash_allocations where tenant_id=t and charge_id=invoice);
  end loop;
end $$;
rollback;
