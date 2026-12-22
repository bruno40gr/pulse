-- Disposable database only. The prospect has no student or enrollment.
begin;
do $$
declare
  t uuid := gen_random_uuid(); a uuid := gen_random_uuid(); b uuid := gen_random_uuid();
  d date := '2026-12-19'; result jsonb;
begin
  insert into public.tenants(id,name) values(t,'Snapshot test');
  insert into public.accounts(id,tenant_id,name) values(a,t,'Prospect'),(b,t,'Other');
  insert into public.opus_billing_snapshots values(t,a,'fixture',d,3,3,4000,false),(t,b,'other',d,1,0,100,false);
  insert into public.opus_billing_payers values(t,a,d,'payer','verified fixture');
  begin
    insert into public.opus_billing_payers values(t,b,d,'payer','wrong account');
    assert false;
  exception when unique_violation then null; end;
  insert into public.opus_billing_invoices values
    (t,a,d,'full-a','#same','payer',null,'Open',d,12000,8000,4000),
    (t,a,d,'full-b','#same','payer',null,'Closed',d,null,0,0),
    (t,a,d,'full-c','#void','payer',null,'Voided',d,16000,0,0);
  begin
    insert into public.opus_billing_invoices values(t,b,d,'another','#same','payer',null,'Open',d,100,0,100);
    assert false;
  exception when foreign_key_violation then null; end;
  insert into public.opus_billing_transactions values
    (t,a,d,'check','full-a','payer',d,null,'Check','Successful',8000,null,null,'matched_recorded_check','payer'),
    (t,a,d,'fail','full-b','payer',d,null,'Credit Card','Failed',900,null,null,'failed_attempt','payer'),
    (t,a,d,'return','full-c','payer',d,null,'Cash','Successful',-16000,null,null,'cash_reversal','payer');
  begin
    insert into public.opus_billing_transactions select * from public.opus_billing_transactions where tenant_id=t;
    assert false;
  exception when unique_violation then null; end;
  assert public.read_opus_billing(t,a,d) is null;
  update public.opus_billing_snapshots set reviewed=true where tenant_id=t;
  insert into public.opus_billing_holds values(t,d,'transaction','check',8000,'pending','test');
  assert public.read_opus_billing(t,a,d) is null;
  delete from public.opus_billing_holds where tenant_id=t;
  assert not has_function_privilege('authenticated','public.read_opus_billing(uuid,uuid,date)','execute');
  assert not has_function_privilege('anon','public.read_opus_billing(uuid,uuid,date)','execute');
  set local role service_role;
  assert not has_table_privilege(current_user,'public.opus_billing_transactions','select,insert,update,delete');
  assert public.read_opus_billing(gen_random_uuid(),a,d) is null;
  assert public.read_opus_billing(t,b,d) is null;
  assert public.read_opus_billing(t,a,d-1) is null;
  result := public.read_opus_billing(t,a,d);
  assert result @> '{"expectedBalance":4000,"students":[],"transactions":[{"id":"check","receiptEligible":false},{"id":"return","cents":-16000,"cashHistory":{"kind":"reversal","cashReturnVerified":false}}]}'::jsonb;
  assert not (result#>'{transactions,2,cashHistory}') ? 'originalId';
  reset role;
  update public.opus_billing_snapshots set balance_cents=0 where tenant_id=t;
  assert public.read_opus_billing(t,a,d) is null;
  if to_regclass('public.contact_charges') is not null then assert not exists(select from public.contact_charges where tenant_id=t); end if;
  assert not exists(select from public.enrollments where tenant_id=t);
end $$;
rollback;