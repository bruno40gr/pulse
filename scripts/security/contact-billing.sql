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

-- Rehearse an explicitly reviewed CRM identity in disposable Postgres only.
-- Never discover an account by matching a name, email or phone.
begin;
set local plpgsql.check_asserts = on;
do $$
declare
  t uuid := gen_random_uuid();
  crm uuid := gen_random_uuid();
  lead uuid := gen_random_uuid();
  holder uuid := gen_random_uuid();
  acct uuid := gen_random_uuid();
  actor uuid := gen_random_uuid();
  original_contact jsonb;
  original_lead jsonb;
  original_reminder public.follow_ups;
  invoice jsonb := jsonb_build_object('kind','create','id',gen_random_uuid(),'student',null,
    'description','Trial','cents',4000,'credit',0,'draft',false,'due','2026-12-22');
  result jsonb;
begin
  insert into public.tenants(id,name) values(t,'Prospect rehearsal');
  insert into public.crm_contacts(id,tenant_id,full_name) values(crm,t,'Example Prospect');
  insert into public.lead_intakes(id,tenant_id,contact_id,intake_type,source_form,payload)
    values(lead,t,crm,'lesson_inquiry','trial',
      '{"note":"Keep inquiry history","follow_up_at":"2026-12-23T18:00:00Z","follow_up_note":"Call after trial"}');
  select * into strict original_reminder from public.follow_ups where tenant_id=t and lead_intake_id=lead;
  assert original_reminder.status='open' and original_reminder.person_id is null;
  select to_jsonb(c) into strict original_contact from public.crm_contacts c where c.id=crm;
  select to_jsonb(l)-'updated_at'-'person_id' into strict original_lead from public.lead_intakes l where l.id=lead;

  insert into public.people(id,tenant_id,first_name,last_name) values(holder,t,'Example','Prospect');
  insert into public.accounts(id,tenant_id,name) values(acct,t,'Example Prospect');
  insert into public.account_holders(tenant_id,account_id,person_id,relationship,is_primary)
    values(t,acct,holder,'self',true);
  update public.lead_intakes set person_id=holder
    where tenant_id=t and id=lead and contact_id=crm and person_id is null;
  assert found;
  update public.lead_intakes set person_id=gen_random_uuid()
    where tenant_id=t and id=lead and contact_id=crm and person_id is null;
  assert not found;

  perform public.contact_invoice_workspace(t,acct,actor,invoice);
  result := public.contact_invoice_workspace(t,acct,actor,invoice);
  assert jsonb_array_length(result->'charges')=1;
  assert result#>'{charges,0}' @> '{"student":null,"cents":4000,"paid":0,"draft":false}'::jsonb;
  -- Exercise the same null action and service role as the billing GET.
  set local role service_role;
  assert not has_table_privilege(current_user,'public.contact_charges','select');
  assert public.contact_invoice_workspace(t,acct,actor,null) = result;
  assert public.contact_invoice_workspace(t,acct,actor,null)->'transactions' = '[]'::jsonb;
  begin
    perform public.contact_invoice_workspace(gen_random_uuid(),acct,actor,null);
    assert false, 'Cross-tenant invoice read succeeded';
  exception when no_data_found then null; end;
  reset role;
  result := public.contact_invoice_workspace(t,acct,actor,invoice ||
    jsonb_build_object('id',gen_random_uuid(),'description','Standalone service','cents',2500));
  assert jsonb_array_length(result->'charges')=2 and result->'students'='[]'::jsonb;
  assert (select count(*) from public.accounts where tenant_id=t)=1;
  assert (select count(*) from public.people where tenant_id=t)=1;
  assert not exists(select 1 from public.students where tenant_id=t);
  assert not exists(select 1 from public.enrollments where tenant_id=t);
  assert exists(select 1 from public.crm_contacts c where c.id=crm and to_jsonb(c)=original_contact);
  assert (select count(*) from public.follow_ups where tenant_id=t and lead_intake_id=lead)=1;
  assert exists(select 1 from public.follow_ups f where f.id=original_reminder.id
    and f.person_id=holder and f.version=original_reminder.version+1
    and to_jsonb(f)-'updated_at'-'person_id'-'version' = to_jsonb(original_reminder)-'updated_at'-'person_id'-'version');
  assert exists(select 1 from public.lead_intakes l join public.account_holders h
    on h.tenant_id=l.tenant_id and h.person_id=l.person_id
    where l.tenant_id=t and l.id=lead and h.account_id=acct and l.person_id=holder
      and to_jsonb(l)-'updated_at'-'person_id'=original_lead);
end $$;
rollback;
