-- Disposable PostgreSQL only, after the optional display migration.
begin;
do $$
declare
  t uuid:=gen_random_uuid(); a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid();
  h uuid:=gen_random_uuid(); p uuid:=gen_random_uuid(); st uuid:=gen_random_uuid();
  d date:='2026-12-21'; item jsonb;
begin
  insert into public.tenants(id,name) values(t,'Fixture');
  insert into public.accounts(id,tenant_id,name) values(a,t,'A'),(b,t,'B');
  insert into public.people(id,tenant_id,first_name,last_name,custom_fields)
    values(h,t,'Test','Holder','{}'),(p,t,'Test','Student','{"external_id":"client"}');
  insert into public.students(id,tenant_id,person_id,account_id) values(st,t,p,a);
  insert into public.account_holders(tenant_id,account_id,person_id) values(t,a,h);
  insert into public.opus_billing_snapshots values(t,a,'fixture',d,1,0,100,true);
  insert into public.opus_billing_payers values(t,a,d,'payer','fixture');
  insert into public.opus_billing_invoices values(t,a,d,'inv','ref','payer',null,'Open',d,100,0,100,null);
  assert public.read_opus_billing(t,a,d)->>'expectedBalance'='100';
  insert into public.opus_invoice_fields values(t,a,d,'inv','payer',h,array[st],array['client'],'Music',array['private']);
  item:=public.read_opus_billing(t,a,d)->'invoices'->0;
  assert item @> '{"recipient":"Test Holder","studentNames":["Test Student"],"description":"Music"}';
  assert item::text not like '%private%';
  assert public.read_opus_billing(t,b,d) is null and public.read_opus_billing(gen_random_uuid(),a,d) is null;
  assert not has_table_privilege('service_role','public.opus_invoice_fields','select');
  assert not has_table_privilege('authenticated','public.opus_invoice_fields','select');
  assert not has_table_privilege('anon','public.opus_invoice_fields','select');
  update public.students set account_id=b where id=st;
  delete from public.account_holders where person_id=h and account_id=a;
  item:=public.read_opus_billing(t,a,d)->'invoices'->0;
  assert item->>'recipient' is null and item->>'studentNames' is null and item->>'description' is null;
  assert item->>'remainingCents'='100';
end $$;
rollback;
