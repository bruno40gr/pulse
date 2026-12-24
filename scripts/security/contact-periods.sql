-- Disposable fixture for check-contact-periods.sh only.
set plpgsql.check_asserts = on;
create table fixture as select gen_random_uuid() t,gen_random_uuid() a,gen_random_uuid() s,
  gen_random_uuid() e,gen_random_uuid() period,gen_random_uuid() inv,gen_random_uuid() other;
do $$
declare
  f fixture;
  sibling uuid := gen_random_uuid();
  successor uuid := gen_random_uuid();
  actor uuid := gen_random_uuid();
  draft uuid := gen_random_uuid();
  wrong uuid := gen_random_uuid();
  item text;
  result record;
begin
  select * into strict f from fixture;
  foreach item in array array['contact_billing_terms','contact_billing_periods','contact_tuition_coverage'] loop
    assert (select relrowsecurity from pg_class where oid=item::regclass);
    assert not has_table_privilege('service_role',item,'SELECT,INSERT,UPDATE,DELETE');
    assert not has_table_privilege('authenticated',item,'SELECT,INSERT,UPDATE,DELETE');
    assert not has_table_privilege('anon',item,'SELECT,INSERT,UPDATE,DELETE');
  end loop;
  insert into accounts values(f.a,f.t,'Test');
  insert into people values(f.s,f.t,'Test','One'),(sibling,f.t,'Test','Two');
  insert into students values(f.s,f.t,f.a,f.s),(sibling,f.t,f.a,sibling);
  insert into enrollments select id,f.t,f.s,'active','private','Ongoing subscription','{"origin":"native_enrollment_v1"}'
    from unnest(array[f.e,successor]) id;
  insert into native_enrollment_identities select id,f.t,f.a,f.s from enrollments;
  insert into contact_charges(tenant_id,account_id,id,student_id,description,cents,credit,due,created_by,issued_at)
    select f.t,f.a,id,case when id=wrong then sibling else f.s end,'Tuition',18000,0,'2028-03-10',actor,
      case when id<>draft then now() end from unnest(array[f.inv,f.other,draft,wrong]) id;
  begin
    insert into contact_billing_terms values(f.t,f.a,sibling,f.e,null,'2028-02-02',null,'2028-01-31','Monthly','plan',7,18000,'Fixed amount','Full amount',actor,'review');
    raise exception 'Wrong student accepted';
  exception when foreign_key_violation then null; end;
  insert into contact_billing_terms values(f.t,f.a,f.s,f.e,null,'2028-02-02',null,'2028-01-31','Monthly','plan',7,18000,'Fixed amount','Full amount',actor,'review');
  assert not exists(select from review_contact_period(f.t,f.a,f.s,f.e,'2028-02-02'));
  begin
    insert into contact_billing_periods values(f.period,f.e,1,'2028-02-29','2028-03-29','2028-02-22',actor,'review');
    raise exception 'Anchor drift accepted';
  exception when raise_exception then assert sqlerrm like 'Service period%'; end;
  begin
    insert into contact_billing_periods values(f.period,f.e,1,'2028-02-29','2028-03-31',null,actor,'review');
    raise exception 'Missing issue date accepted';
  exception when not_null_violation then null; end;
  insert into contact_billing_periods values
    (gen_random_uuid(),f.e,0,'2028-02-02','2028-02-29','2028-01-25',actor,'review'),
    (f.period,f.e,1,'2028-02-29','2028-03-31','2028-02-22',actor,'review');
  begin
    update contact_billing_terms set ends_before='2028-03-15' where enrollment_id=f.e;
    raise exception 'Truncated history';
  exception when raise_exception then assert sqlerrm like 'Resolve existing%'; end;
  update contact_billing_terms set ends_before='2028-03-31' where enrollment_id=f.e;
  begin
    insert into contact_billing_terms values(f.t,f.a,f.s,successor,f.e,'2028-04-01',null,'2028-03-31','Weekly','new',8,7000,'Per scheduled lesson','Remaining scheduled lessons',actor,'review');
    raise exception 'Gap accepted';
  exception when foreign_key_violation then null; end;
  insert into contact_billing_terms values(f.t,f.a,f.s,successor,f.e,'2028-03-31',null,'2028-03-31','Weekly','new',8,7000,'Per scheduled lesson','Remaining scheduled lessons',actor,'review');
  insert into contact_billing_periods values(gen_random_uuid(),successor,0,'2028-03-31','2028-04-07','2028-03-28',actor,'review');
  assert not exists(select from review_contact_period(f.t,f.a,f.s,f.e,'2028-03-31'));
  assert not exists(select from review_contact_period(f.t,gen_random_uuid(),f.s,f.e,'2028-03-01'));
  assert exists(select from review_contact_period(f.t,f.a,f.s,successor,'2028-03-31'));
  begin
    insert into contact_tuition_coverage values(f.period,f.t,f.a,draft,'2028-03-01','2028-03-03',gen_random_uuid());
    raise exception 'Draft accepted';
  exception when raise_exception then assert sqlerrm like 'Check issued%'; end;
  begin
    insert into contact_tuition_coverage values(f.period,f.t,f.a,wrong,'2028-03-01','2028-03-03',gen_random_uuid());
    raise exception 'Sibling invoice accepted';
  exception when raise_exception then assert sqlerrm like 'Check issued%'; end;
  begin
    insert into contact_tuition_coverage values(f.period,f.t,f.a,f.inv,'2028-03-01','2028-04-01',gen_random_uuid());
    raise exception 'Outside period accepted';
  exception when raise_exception then assert sqlerrm like 'Check issued%'; end;
  assert claim_contact_tuition(actor,f.period,f.t,f.a,f.inv,'2028-02-29','2028-03-05');
  assert not claim_contact_tuition(actor,f.period,f.t,f.a,f.inv,'2028-02-29','2028-03-05');
  begin
    perform claim_contact_tuition(actor,f.period,f.t,f.a,f.other,'2028-03-05','2028-03-10');
    raise exception 'Conflicting retry accepted';
  exception when raise_exception then assert sqlerrm like 'Conflicting tuition%'; end;
  assert claim_contact_tuition(gen_random_uuid(),f.period,f.t,f.a,f.other,'2028-03-05','2028-03-10');
  begin
    update contact_billing_terms set rate_cents=5000 where enrollment_id=f.e;
    raise exception 'Rate overwritten';
  exception when raise_exception then assert sqlerrm like 'Only an open%'; end;
  assert (select rate_cents=7000 from review_contact_period(f.t,f.a,f.s,successor,'2028-04-02'));
  begin
    delete from contact_tuition_coverage where period_id=f.period;
    raise exception 'Released coverage';
  exception when raise_exception then assert sqlerrm='Billing history is immutable'; end;
  -- One fully paid invoice and another partially paid. Both retain coverage.
  perform contact_billing(f.t,f.a,actor,jsonb_build_object('kind','cash','student',f.s,
    'id',gen_random_uuid(),'expected',36000,'cents',20000));
  assert (select count(*)=2 and sum(cents)=20000 from contact_cash_allocations where tenant_id=f.t);
  begin
    perform claim_contact_tuition(gen_random_uuid(),f.period,f.t,f.a,f.other,'2028-03-01','2028-03-07');
    raise exception 'Reused paid coverage';
  exception when exclusion_violation then null; end;
  select * into strict result from review_contact_period(f.t,f.a,f.s,f.e,'2028-03-05');
  assert result.uncovered = '{[2028-03-10,2028-03-31)}'::datemultirange;
  assert result.conflicting_invoices = array[f.other];
  assert result.rate_cents=18000 and result.setup_revision=7;
  assert result.issue_date = '2028-02-22'::date;
end $$;
