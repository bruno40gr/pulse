-- Run only after contact-periods.sql in the disposable container.
begin;
set local plpgsql.check_asserts=on;
do $$
declare
  f fixture;
  actor uuid := gen_random_uuid();
  draft uuid := gen_random_uuid();
  issued uuid := gen_random_uuid();
  blocked uuid := gen_random_uuid();
  second uuid := gen_random_uuid();
  third uuid := gen_random_uuid();
  first_id uuid;
  successor uuid;
  review jsonb;
  result jsonb;
begin
  select * into strict f from fixture;
  select enrollment_id into strict successor from contact_billing_terms where previous_enrollment_id=f.e;
  select id into strict first_id from contact_billing_periods where enrollment_id=successor;
  assert not has_function_privilege('service_role','public.create_contact_tuition(uuid,uuid,uuid,uuid,uuid,uuid[],date,boolean)','execute');
  assert not has_function_privilege('authenticated','public.review_contact_migration(uuid,uuid,uuid,uuid,date)','execute');
  assert has_function_privilege('service_role','public.review_contact_migration(uuid,uuid,uuid,uuid,date)','execute');
  assert not has_table_privilege('service_role','contact_tuition_lines','select,insert,update,delete');
  assert not has_table_privilege('authenticated','contact_tuition_totals','select,insert,update,delete');
  assert review_contact_migration(f.t,f.a,f.s,successor,'2028-03-31') is null;
  assert review_contact_migration(f.t,f.a,f.s,f.e,'2028-03-31') is null;
  assert review_contact_migration(f.t,gen_random_uuid(),f.s,successor,'2028-04-01') is null;
  review := review_contact_migration(f.t,f.a,f.s,successor,'2028-04-07');
  assert review->>'periodReviewRequired'='false' and review->>'currentRateCents'='7000';
  begin
    perform create_contact_tuition(f.t,f.a,actor,f.s,draft,array[first_id],'2028-04-30',false);
    raise exception 'Unverified total used';
  exception when raise_exception then assert sqlerrm like 'Check verified%'; end;
  insert into contact_billing_periods values
    (second,successor,1,'2028-04-07','2028-04-14','2028-04-01',actor,'verified'),
    (third,successor,2,'2028-04-14','2028-04-21','2028-04-08',actor,'verified');
  insert into contact_tuition_totals values
    (first_id,14000,'two lessons',actor),(second,7000,'one lesson',actor),(third,7000,'one lesson',actor);
  begin
    perform create_contact_tuition(f.t,f.a,actor,gen_random_uuid(),draft,array[first_id],'2028-04-30',false);
    raise exception 'Wrong student used';
  exception when raise_exception then assert sqlerrm like 'Check verified%'; end;
  perform create_contact_tuition(f.t,f.a,actor,f.s,draft,array[first_id,second],'2028-04-30',true);
  assert not exists(select from contact_tuition_coverage where invoice_id=draft);
  result := create_contact_tuition(f.t,f.a,actor,f.s,issued,array[second],'2028-04-30',false);
  assert exists(select from contact_charges where id=issued and issued_at is not null and cents=7000);
  assert result=create_contact_tuition(f.t,f.a,actor,f.s,issued,array[second],'2028-04-30',false);
  begin
    perform create_contact_tuition(f.t,f.a,actor,f.s,issued,array[third],'2028-04-30',false);
    raise exception 'Conflicting retry used';
  exception when raise_exception then assert sqlerrm like 'Conflicting tuition%'; end;
  begin
    perform contact_invoice_workspace(f.t,f.a,actor,jsonb_build_object('kind','issue','id',draft));
    raise exception 'Draft issued twice';
  exception when sqlstate 'PT409' then null; end;
  assert exists(select from contact_charges where id=draft and issued_at is null);
  assert not exists(select from contact_tuition_coverage where invoice_id=draft);
  begin
    perform create_contact_tuition(f.t,f.a,actor,f.s,blocked,array[third,second],'2028-04-30',false);
    raise exception 'Immediate duplicate issued';
  exception when sqlstate 'PT409' then null; end;
  assert not exists(select from contact_charges where id=blocked);
  assert not exists(select from contact_tuition_lines where invoice_id=blocked);
  review := review_contact_migration(f.t,f.a,f.s,successor,'2028-04-07');
  assert review->>'periodReviewRequired'='true' and review->'blockingInvoices'=jsonb_build_array(issued);
  assert review_contact_migration(f.t,f.a,f.s,successor,'2028-04-14')->'blockingInvoices'='[]'::jsonb;
  perform create_contact_tuition(f.t,f.a,actor,f.s,blocked,array[third],'2028-04-30',true);
  perform contact_billing(f.t,f.a,actor,jsonb_build_object('kind','issue','id',blocked));
  perform contact_invoice_workspace(f.t,f.a,actor,jsonb_build_object('kind','issue','id',blocked));
  assert (select count(*)=1 from contact_tuition_coverage where invoice_id=blocked);
end $$;
rollback;

-- An apparently clean last week must not conceal earlier holes.
begin;
do $$
declare
  f fixture;
  sub uuid := gen_random_uuid();
  actor uuid := gen_random_uuid();
  first_id uuid := gen_random_uuid();
  last_id uuid := gen_random_uuid();
  report jsonb;
begin
  select * into strict f from fixture;
  insert into enrollments values(sub,f.t,f.s,'active','private','Ongoing subscription','{"origin":"native_enrollment_v1"}');
  assert review_contact_migration(f.t,f.a,f.s,sub,'2028-03-01')->>'missingTerms'='true';
  assert review_contact_migration(f.t,gen_random_uuid(),f.s,sub,'2028-03-01') is null;
  insert into native_enrollment_identities values(sub,f.t,f.a,f.s);
  insert into contact_billing_terms values(f.t,f.a,f.s,sub,null,'2028-02-09',null,'2028-02-09','Weekly','original',4,4500,'Fixed amount','Full amount',actor,'original terms');
  report := review_contact_migration(f.t,f.a,f.s,sub,'2028-03-01');
  assert report->'firstGap'='{"start":"2028-02-09","last":"2028-02-29"}'::jsonb;
  insert into contact_billing_periods values
    (first_id,sub,0,'2028-02-09','2028-02-16','2028-02-01',actor,'original invoice'),
    (last_id,sub,2,'2028-02-23','2028-03-01','2028-02-20',actor,'original invoice');
  insert into contact_tuition_totals values(last_id,4500,'verified',actor);
  perform create_contact_tuition(f.t,f.a,actor,f.s,gen_random_uuid(),array[last_id],'2028-02-23',false);
  report := review_contact_migration(f.t,f.a,f.s,sub,'2028-03-01');
  assert report->'firstGap'='{"start":"2028-02-16","last":"2028-02-22"}'::jsonb;
  assert report->>'missingTotals'='1' and report->>'incompleteCoverage'='1';
  assert report->>'unlinkedInvoices'='0'; -- sibling and unissued draft excluded
  assert report->>'serviceStart'='2028-02-23';
  insert into contact_charges(tenant_id,account_id,id,description,cents,credit,due,created_by,issued_at)
    values(f.t,f.a,gen_random_uuid(),'Unclassified',8000,0,'2028-02-20',actor,now());
  assert review_contact_migration(f.t,f.a,f.s,sub,'2028-03-01')->>'unlinkedInvoices'='1';
  perform claim_contact_tuition(gen_random_uuid(),first_id,f.t,f.a,f.inv,'2028-02-09','2028-02-12');
  report := review_contact_migration(f.t,f.a,f.s,sub,'2028-02-16');
  assert report->>'incompleteCoverage'='1' and report->'firstGap'='null'::jsonb;
  assert report->>'periodReviewRequired'='true' and jsonb_array_length(report->'blockingInvoices')=1;
  assert review_contact_migration(f.t,f.a,f.s,sub,'2028-02-12')->>'incompleteCoverage'='0';
end $$;
rollback;

-- Preview from source dates only. Even a matching invoice creates no record.
begin;
do $$
declare
  f fixture;
  sub uuid := gen_random_uuid();
  actor uuid := gen_random_uuid();
  inv uuid := gen_random_uuid();
  report jsonb;
  claims bigint;
  periods bigint;
  before_bill jsonb;
begin
  select * into strict f from fixture;
  assert not has_function_privilege('authenticated','public.preview_contact_reconciliation(uuid,uuid,uuid,uuid,date,uuid,date,date,date)','execute');
  insert into enrollments values(sub,f.t,f.s,'active','private','Ongoing subscription','{"origin":"native_enrollment_v1"}');
  insert into native_enrollment_identities values(sub,f.t,f.a,f.s);
  insert into contact_billing_terms values(f.t,f.a,f.s,sub,null,'2024-02-29',null,'2024-01-31','Monthly','plan',7,18000,'Fixed amount','Full amount',actor,'signed terms');
  insert into contact_charges(tenant_id,account_id,id,student_id,description,cents,credit,due,created_by,issued_at)
    values(f.t,f.a,inv,f.s,'Tuition',18000,0,'2024-03-07',actor,'2024-02-22');
  select count(*) into claims from contact_tuition_coverage;
  select count(*) into periods from contact_billing_periods;
  select to_jsonb(c) into before_bill from contact_charges c where id=inv;
  report := preview_contact_reconciliation(f.t,f.a,f.s,sub,'2024-05-01',inv,'2024-02-29','2024-03-30','2024-02-22');
  assert report->>'status'='preview' and report->>'remainingStart'='2024-03-31' and report->>'gapLast'='2024-04-30';
  assert preview_contact_reconciliation(f.t,f.a,f.s,sub,'2024-03-31',inv,'2024-02-29','2024-03-30','2024-02-22')->'remainingStart'='null'::jsonb;
  assert preview_contact_reconciliation(f.t,gen_random_uuid(),f.s,sub,'2024-05-01',inv,'2024-02-29','2024-03-30','2024-02-22') is null;
  assert preview_contact_reconciliation(f.t,f.a,f.s,sub,'2024-05-01',f.inv,'2024-02-29','2024-03-30','2024-02-22')->>'status'='linked';
  assert preview_contact_reconciliation(f.t,f.a,f.s,sub,'2024-05-01',inv,'2024-02-29','2024-03-28','2024-02-22')->>'status'='cycle';
  assert preview_contact_reconciliation(f.t,f.a,f.s,sub,'2024-05-01',inv,'2024-03-01','2024-03-30','2024-02-22')->>'status'='outsideGap';
  assert preview_contact_reconciliation(f.t,f.a,f.s,sub,'2024-05-01',inv,'2024-02-29','2024-03-30','2024-03-08')->>'status'='issueDate';
  assert (select count(*) from contact_tuition_coverage)=claims and (select count(*) from contact_billing_periods)=periods;
  assert (select to_jsonb(c) from contact_charges c where id=inv)=before_bill;
  update contact_charges set cents=18500 where id=inv;
  assert preview_contact_reconciliation(f.t,f.a,f.s,sub,'2024-05-01',inv,'2024-02-29','2024-03-30','2024-02-22')->>'status'='price';
  update contact_charges set student_id=null where id=inv;
  assert preview_contact_reconciliation(f.t,f.a,f.s,sub,'2024-05-01',inv,'2024-02-29','2024-03-30','2024-02-22') is null;
end $$;
rollback;
