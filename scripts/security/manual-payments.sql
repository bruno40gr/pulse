-- Synthetic identities scoped to the disposable database.
create function fixture(n integer) returns uuid language sql immutable as
  $$ select md5(n::text)::uuid $$;
insert into accounts values(fixture(20),fixture(10),'Family');
insert into roles values(fixture(30),fixture(10),'owner');
insert into tenant_memberships values(fixture(40),fixture(10),fixture(30),'active',false);
create function workspace(action jsonb) returns jsonb language sql as
  $$ select case when action is null then contact_invoice_workspace(fixture(10),fixture(20),fixture(40),null) else write_verified_invoice(fixture(10),fixture(20),fixture(40),action) end $$;
create function payment(n integer, amount integer, expected integer, payer text)
returns jsonb language sql as $$
  select jsonb_build_object('kind','record','id',fixture(n),'invoice',fixture(50),'student',null,
    'expected',expected,'cents',amount,'method','Cash','payer',payer,'payerId',fixture(case when n=1 then 61 else 62 end),'date','2020-01-01','reference','',
    'allocations',jsonb_build_array(jsonb_build_object('charge',fixture(50),'cents',amount)))
$$;
insert into accounts values(fixture(21),fixture(10),'Other');
select seed_payer(fixture(10),fixture(21),fixture(63),'First');
do $$
declare draft jsonb:=jsonb_build_object('kind','create','id',fixture(50),'description','Workbook',
    'cents',2500,'credit',0,'due','2020-01-01','draft',true);
begin
  begin
    perform workspace(draft || '{"draft":false}'::jsonb);
    assert false,'accepted unrelated terms';
  exception when sqlstate 'PT412' then null; end;
  perform workspace(draft);
  perform seed_payer(fixture(10),fixture(20),fixture(61),'First');
  update terms_versions set body_md='Changed';
  begin
    perform workspace(jsonb_build_object('kind','issue','id',fixture(50)));
    assert false,'terms digest mismatch';
  exception when sqlstate 'PT412' then null; end;
  update terms_versions set body_md='Test';
  perform seed_payer(fixture(10),fixture(20),fixture(62),'Second');
  perform seed_payer(fixture(10),fixture(20),fixture(64),'First');
  delete from account_holders where person_id=fixture(64);
  assert exists(select from service_invoice_payer_events where person_id=fixture(64) and action='unlink');
  assert (select revoked_at is not null from service_invoice_payers where person_id=fixture(64));
  insert into account_holders values(fixture(10),fixture(20),fixture(64));
end $$;
set role service_role;
do $$
declare
  first_payment jsonb:=payment(1,1000,2500,'First');
  result jsonb;
  invalid jsonb;
begin
  assert not has_function_privilege('service_role','contact_invoice_before_recipients(uuid,uuid,uuid,jsonb)','execute');
  assert not has_function_privilege('service_role','contact_billing(uuid,uuid,uuid,jsonb)','execute');
  begin
    perform contact_invoice_workspace(fixture(10),fixture(20),fixture(41),jsonb_build_object('kind','issue','id',fixture(50)));
    assert false,'non-owner issued through legacy workspace';
  exception when sqlstate 'P0001' then assert sqlerrm='School owner authorization required'; end;
  assert not has_function_privilege('authenticated','contact_invoice_workspace(uuid,uuid,uuid,jsonb)','execute');
  assert not has_function_privilege('service_role','record_contact_payment(uuid,uuid,uuid,jsonb)','execute');
  perform workspace(jsonb_build_object('kind','create','id',fixture(50),'description','Workbook',
    'cents',2500,'credit',0,'due','2020-01-01','draft',true));
  begin
    perform workspace(first_payment);
    assert false,'accepted draft';
  exception when sqlstate 'P0001' then assert sqlerrm='payment allocation changed'; end;
  assert not has_function_privilege('authenticated','write_addressed_invoice(uuid,uuid,uuid,jsonb)','execute');
  foreach invalid in array array[to_jsonb(fixture(63)),to_jsonb(fixture(64))] loop
    begin
      perform workspace(jsonb_build_object('kind','issue','id',fixture(50),'payerId',invalid));
      assert false,'unverified recipient';
    exception when sqlstate 'PT403' then null; end;
  end loop;
  result:=write_addressed_invoice(fixture(10),fixture(20),fixture(40),
    jsonb_build_object('kind','issue','id',fixture(50),'payerId',fixture(62)));
  assert result#>>'{charges,0,recipient}'='Second';
  assert result=workspace(jsonb_build_object('kind','issue','id',fixture(50)));
  assert result#>>'{charges,0,payerId}'=fixture(62)::text;
  assert result=workspace(jsonb_build_object('kind','issue','id',fixture(50),'payerId',fixture(62)));
  begin
    perform workspace(jsonb_build_object('kind','issue','id',fixture(50),'payerId',fixture(61)));
    assert false,'reassigned issued invoice';
  exception when sqlstate 'P0001' then assert sqlerrm='Conflicting invoice recipient'; end;
  begin
    perform contact_invoice_workspace(fixture(10),fixture(20),fixture(41),first_payment);
    assert false,'accepted unauthorized actor';
  exception when sqlstate 'P0001' then assert sqlerrm='School owner authorization required'; end;
  assert jsonb_array_length(workspace(null)->'receiptPayers')=2;
  foreach invalid in array array[first_payment-'payerId', first_payment || jsonb_build_object('payerId',fixture(63)),
    first_payment || jsonb_build_object('payerId',fixture(64)),first_payment || '{"payer":"Second"}'::jsonb] loop
    begin
      perform workspace(invalid);
      assert false,'accepted unverified payer';
    exception when sqlstate 'PT403' then null; end;
  end loop;
  result:=workspace(first_payment);
  assert result#>>'{transactions,0,payerId}'=fixture(61)::text;
  assert result#>>'{charges,0,paid}'='1000' and result#>>'{charges,0,cents}'='2500';
  assert result#>>'{transactions,0,payer}'='First';
  assert result=workspace(first_payment);
  foreach invalid in array array[
    payment(1,1000,2500,'Changed'), payment(2,1501,1500,'Second'),
    payment(2,1500,2500,'Second'), payment(2,1500,1500,'Second') || '{"allocations":[]}'::jsonb
  ] loop
    begin
      perform workspace(invalid);
      assert false,'accepted invalid payment';
    exception when sqlstate 'P0001' then
      assert sqlerrm in ('conflicting receipt retry','payment allocation changed');
    end;
  end loop;
  assert result=workspace(null);
end $$;
