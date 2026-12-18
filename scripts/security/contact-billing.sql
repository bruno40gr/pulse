-- Disposable Postgres fixture only. Retain actual tenant/person foreign keys.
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
  insert into public.tenants(id,name) values(t,'Billing rehearsal');
  insert into public.people(id,tenant_id,first_name,last_name) values(s,t,'Test','Student');
  insert into public.accounts(id,tenant_id,name) values(a,t,'Kim'),(other,t,'Other');
  insert into public.students(id,person_id,account_id,tenant_id) values(s,s,a,t);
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
  insert into public.tenants(id,name) values(t,'Invoice rehearsal');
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
