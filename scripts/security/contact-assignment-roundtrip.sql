-- Loaded before rollback by check-contact-periods.sh. Record both periods
-- before pricing either student so the additional-subscription rule can run.
do $$
declare
  batch jsonb := (select doc from reviewed_batch);
  t uuid := (batch#>>'{summary,tenant}')::uuid;
  a uuid := (batch#>>'{summary,account}')::uuid;
  original jsonb; item jsonb; s uuid; e uuid; series uuid; period uuid; preview jsonb; invoice uuid;
begin
  insert into accounts values(a,t,'Fixture');
  insert into academy_workspaces values(t,7,jsonb_build_object('setup',batch->'setup'));
  for item in select * from jsonb_array_elements(batch->'assignments') loop
    s:=(item->>'student')::uuid;
    e:=(item->>'enrollment')::uuid;
    series:=gen_random_uuid();
    select r into strict original from jsonb_array_elements(batch->'rows') r
      where r->>'enrollment'=e::text and r->>'student'=s::text and r->>'account'=a::text;
    insert into people values(s,t,'Test','Student');
    insert into students values(s,t,a,s);
    insert into enrollments values(e,t,s,'active',original->>'format',
      'Monthly','{"duration":"30","level":"1","service_id":"piano","plan_id":"monthly"}','Piano');
    insert into operational_calendar_series values(series,t,s,e,'America/Los_Angeles','2026-12-01','2027-02-28',null);
    if original->>'format'='semi-private' then
      insert into operational_calendar_series_students values(series,t,e,s,'2026-12-01',null);
    end if;
    insert into operational_calendar_occurrences(tenant_id,series_id,wall_start,duration_minutes,status,original_date)
      select t,series,d,30,'confirmed',d::date from generate_series(timestamp '2027-01-06',timestamp '2027-01-27','7 days') d;
    period:=record_contact_billing_cycle(t,a,s,e,t,item->'agreement',(item->>'cycle')::integer,
      (item->>'issueDate')::date,item->>'issueEvidence');
    assert exists(select from contact_billing_periods where id=period and cycle_number=1
      and service_start='2027-01-01' and service_end='2027-02-01' and issue_date='2027-01-01');
  end loop;
  for item in select * from jsonb_array_elements(batch->'assignments') loop
    s:=(item->>'student')::uuid;
    e:=(item->>'enrollment')::uuid;
    select id into strict period from contact_billing_periods where enrollment_id=e;
    preview:=preview_contact_cycle_draft(t,a,s,t,period);
    assert (preview->>'netCents')::integer=(case when item#>>'{agreement,format}' is null then 16000 else 12600 end);
    invoice:=gen_random_uuid();
    perform save_contact_cycle_draft(t,a,s,t,period,invoice,'2027-01-01',preview,'Checked');
    assert invoice=save_contact_cycle_draft(t,a,s,t,period,invoice,'2027-01-01',preview,'Checked');
  end loop;
  assert (select count(*)=2 and sum(cents)=28600 and bool_and(issued_at is null) from contact_charges where tenant_id=t);
  assert not exists(select from contact_tuition_coverage where tenant_id=t);
  -- Simulate midnight at the school without relying on today's clock. Retry through the normal invoice command.
  update contact_charges set issued_at='2027-01-01 08:00+00',issued_by=t
    where tenant_id=t and account_id=a and issued_at is null;
  for invoice in select id from contact_charges where tenant_id=t and account_id=a loop
    perform contact_invoice_workspace(t,a,t,jsonb_build_object('kind','issue','id',invoice));
  end loop;
  assert (select count(*)=2 and sum(cents)=28600 and bool_and(issued_at is not null) from contact_charges where tenant_id=t);
  assert (select count(*)=2 and count(distinct period_id)=2 from contact_tuition_coverage where tenant_id=t);
  assert not exists(select from contact_cash_receipts where tenant_id=t);
end $$;
