-- Disposable Postgres fixture only. The schema contains accounts, people, students and the billing migration.
begin;
do $$
declare
  t uuid := gen_random_uuid();
  a uuid := gen_random_uuid();
  other uuid := gen_random_uuid();
  actor uuid := gen_random_uuid();
  s uuid := gen_random_uuid();
  draft jsonb := jsonb_build_object('kind','create','id',gen_random_uuid(),'student',s,'description','Book','cents',2400,'credit',400,'draft',true,'due','2026-12-16');
  cash jsonb := jsonb_build_object('kind','cash','id',gen_random_uuid(),'student',s,'expected',2000,'cents',500);
  result jsonb;
begin
  insert into public.accounts(id,tenant_id,name) values(a,t,'Kim'),(other,t,'Other');
  insert into public.students(id,account_id,tenant_id) values(s,a,t);
  assert not has_function_privilege('authenticated','public.contact_billing(uuid,uuid,uuid,jsonb)','execute');
  assert not has_table_privilege('anon','public.contact_charges','select');
  begin
    perform public.contact_billing(gen_random_uuid(),a,actor,draft);
    assert false;
  exception when no_data_found then null; end;
  begin
    perform public.contact_billing(t,other,actor,draft);
    assert false;
  exception when no_data_found then null; end;
  perform public.contact_billing(t,a,actor,draft);
  result := public.contact_billing(t,a,actor,draft);
  assert jsonb_array_length(result->'charges')=1 and result#>>'{charges,0,draft}'='true';
  begin
    perform public.contact_billing(t,a,actor,cash);
    assert false;
  exception when raise_exception then null; end;
  perform public.contact_billing(t,a,actor,jsonb_build_object('kind','issue','id',draft->>'id'));
  perform public.contact_billing(t,a,actor,cash);
  result := public.contact_billing(t,a,actor,cash);
  assert result#>>'{charges,0,paid}'='500';
  begin
    perform public.contact_billing(t,a,actor,cash || jsonb_build_object('id',gen_random_uuid()));
    assert false;
  exception when raise_exception then null; end;
  begin
    perform public.contact_billing(t,a,actor,cash || jsonb_build_object('id',gen_random_uuid(),'expected',1500,'cents',1501));
    assert false;
  exception when raise_exception then null; end;
  result := public.contact_billing(t,a,actor,cash || jsonb_build_object('id',gen_random_uuid(),'expected',1500,'cents',1500));
  assert result#>>'{charges,0,paid}'='2000';
  assert (select count(*) from public.contact_cash_receipts)=2;
end $$;
rollback;

-- Run after both billing migrations, on a disposable database.
begin;
do $$
declare
  t uuid := gen_random_uuid();
  a uuid := gen_random_uuid();
  actor uuid := gen_random_uuid();
  invoice jsonb := jsonb_build_object('kind','create','id',gen_random_uuid(),'description','Book','cents',2500,'credit',0,'draft',true,'due','2026-12-16',
    'detail','{"lines":[{"description":"Book","quantity":1,"rate":2500}],"fields":[{"label":"PO","value":"102"}],"message":"Thanks"}'::jsonb);
  result jsonb;
begin
  insert into public.accounts(id,tenant_id,name) values(a,t,'Test');
  assert not has_function_privilege('authenticated','public.contact_invoice_workspace(uuid,uuid,uuid,jsonb)','execute');
  perform public.contact_invoice_workspace(t,a,actor,invoice);
  perform public.contact_invoice_workspace(t,a,actor,invoice);
  result := public.contact_invoice_workspace(t,a,actor,null);
  assert jsonb_array_length(result->'charges')=1;
  assert result#>'{charges,0,detail}'=invoice->'detail';
  begin
    perform public.contact_invoice_workspace(t,a,actor,jsonb_set(invoice,'{detail,message}','"Other"'));
    assert false;
  exception when raise_exception then null; end;
  perform public.contact_invoice_workspace(t,a,actor,jsonb_build_object('kind','issue','id',invoice->>'id'));
  result := public.contact_invoice_workspace(t,a,actor,jsonb_build_object('kind','cash','id',gen_random_uuid(),'expected',2500,'cents',1000));
  assert result#>>'{transactions,0,cents}'='1000';
  assert result#>>'{transactions,0,charge}'=invoice->>'id';
  assert result#>>'{charges,0,paid}'='1000';
end $$;
rollback;

-- Manual payment migration. A specific invoice takes precedence over due date.
begin;
do $$
declare
  tenant uuid := gen_random_uuid();
  account uuid := gen_random_uuid();
  actor uuid := gen_random_uuid();
  early uuid := gen_random_uuid();
  late uuid := gen_random_uuid();
  sale jsonb := jsonb_build_object('kind','create','description','Tuition','cents',2500,'credit',0,'draft',false);
  payment jsonb := jsonb_build_object('kind','record','id',gen_random_uuid(),'invoice',late,'date','2020-01-10',
    'method','Cheque','payer','Alex','reference','101','expected',2500,'cents',1000,
    'allocations',jsonb_build_array(jsonb_build_object('charge',late,'cents',1000)));
  result jsonb;
begin
  assert not has_function_privilege('authenticated','public.record_contact_payment(uuid,uuid,uuid,jsonb)','execute');
  assert not has_function_privilege('service_role','public.record_contact_payment(uuid,uuid,uuid,jsonb)','execute');
  insert into public.accounts(id,tenant_id,name) values(account,tenant,'Test');
  perform public.contact_invoice_workspace(tenant,account,actor,sale || jsonb_build_object('id',early,'due','2020-01-01'));
  perform public.contact_invoice_workspace(tenant,account,actor,sale || jsonb_build_object('id',late,'due','2020-01-03'));
  perform public.contact_invoice_workspace(tenant,account,actor,payment);
  result := public.contact_invoice_workspace(tenant,account,actor,payment);
  assert result->>'manualPayments'='true';
  assert jsonb_array_length(result->'transactions')=1;
  assert result#>>'{transactions,0,charge}'=late::text;
  assert result#>>'{transactions,0,method}'='Cheque';
  assert result#>>'{transactions,0,payer}'='Alex';
  assert result#>>'{transactions,0,reference}'='101';
  assert result#>>'{transactions,0,date}'='2020-01-10';
  begin
    perform public.contact_invoice_workspace(tenant,account,actor,payment || '{"payer":"Others"}');
    assert false;
  exception when raise_exception then null; end;
  begin
    perform public.contact_invoice_workspace(tenant,account,actor,payment || jsonb_build_object('id',gen_random_uuid()));
    assert false;
  exception when raise_exception then null; end;
  begin
    perform public.contact_invoice_workspace(tenant,account,actor,payment || jsonb_build_object('id',gen_random_uuid(),'invoice',null,'expected',4000));
    assert false;
  exception when raise_exception then null; end;
  assert (select count(*) from public.contact_cash_receipts)=1;
  payment := payment || jsonb_build_object('id',gen_random_uuid(),'invoice',null,'method','Bank transfer','cents',3000,'expected',4000,
    'allocations',jsonb_build_array(jsonb_build_object('charge',early,'cents',2500),jsonb_build_object('charge',late,'cents',500)));
  result := public.contact_invoice_workspace(tenant,account,actor,payment);
  assert jsonb_array_length(result->'transactions')=3;
  assert (select sum(cents) from public.contact_cash_allocations where charge_id=early)=2500;
  assert (select sum(cents) from public.contact_cash_allocations where charge_id=late)=1500;
end $$;
rollback;
