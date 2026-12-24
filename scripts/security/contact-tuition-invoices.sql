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
