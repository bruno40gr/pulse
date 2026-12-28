    perform queue_contact_draft(t,a,s,t,period,invoice,'2027-01-01',preview,'Checked');
    begin
      perform queue_contact_draft(t,a,s,t,period,gen_random_uuid(),'2027-01-01',preview,'Checked');
      raise exception 'Duplicate scheduled';
    exception when unique_violation then null; end;
  end loop;
  assert not has_function_privilege('service_role','run_contact_drafts(uuid)','EXECUTE');
  assert not has_table_privilege('authenticated','contact_draft_queue','SELECT');
  assert (select saved=0 and held=0 from run_contact_drafts(t));
  assert (select count(*)=2 from contact_draft_queue where state='pending');
  perform set_config('test.clock','2027-01-01 08:00+00',true);
  -- A cancellation recorded after queueing must still stop the next bill.
  begin
    update enrollments set custom_fields=custom_fields||'{"ended_at":"2026-12-31"}'::jsonb
      where tenant_id=t and id=e;
    assert found;
    perform run_contact_drafts(t);
    assert (select state='review' from contact_draft_queue where period_id=period);
    assert not exists(select from contact_charges where tenant_id=t and student_id=s);
    raise exception using errcode='P9001';
  exception when sqlstate 'P9001' then null; end;
  begin
    update contact_draft_queue set reviewed=reviewed||'{"netCents":1}'::jsonb where period_id=period;
    assert (select saved=1 and held=1 from run_contact_drafts(t));
    assert (select count(*)=1 from contact_draft_queue where state='review');
    raise exception using errcode='P9001';
  exception when sqlstate 'P9001' then null; end;
  begin
    perform set_config('test.clock','2027-01-02 08:00+00',true);
    assert (select saved=0 and held=2 from run_contact_drafts(t));
    raise exception using errcode='P9001';
  exception when sqlstate 'P9001' then null; end;
  assert (select saved=2 and held=0 from run_contact_drafts(t));
  assert (select saved=0 and held=0 from run_contact_drafts(t));
  assert (select count(*)=2 and sum(cents)=28600 and bool_and(issued_at is null) from contact_charges where tenant_id=t);
  assert not exists(select from contact_tuition_coverage where tenant_id=t);
  assert not exists(select from contact_cash_receipts where tenant_id=t);
end $$;
