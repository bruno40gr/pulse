-- Synthetic identities scoped to the disposable database.
create function fixture(n integer) returns uuid language sql immutable as
  $$ select md5(n::text)::uuid $$;
insert into accounts values(fixture(20),fixture(10),'Family');
insert into roles values(fixture(30),fixture(10),'owner');
insert into tenant_memberships values(fixture(40),fixture(10),fixture(30),'active',false);
create function workspace(action jsonb) returns jsonb language sql as
  $$ select contact_invoice_workspace(fixture(10),fixture(20),fixture(40),action) $$;
create function payment(n integer, amount integer, expected integer, payer text)
returns jsonb language sql as $$
  select jsonb_build_object('kind','record','id',fixture(n),'invoice',fixture(50),'student',null,
    'expected',expected,'cents',amount,'method','Cash','payer',payer,'date','2020-01-01','reference','',
    'allocations',jsonb_build_array(jsonb_build_object('charge',fixture(50),'cents',amount)))
$$;
set role service_role;
do $$
declare
  first_payment jsonb:=payment(1,1000,2500,'First');
  result jsonb;
  invalid jsonb;
begin
  assert not has_function_privilege('authenticated','contact_invoice_workspace(uuid,uuid,uuid,jsonb)','execute');
  assert not has_function_privilege('service_role','record_contact_payment(uuid,uuid,uuid,jsonb)','execute');
  perform workspace(jsonb_build_object('kind','create','id',fixture(50),'description','Workbook',
    'cents',2500,'credit',0,'due','2020-01-01','draft',true));
  begin
    perform workspace(first_payment);
    assert false,'accepted draft';
  exception when sqlstate 'P0001' then assert sqlerrm='payment allocation changed'; end;
  perform workspace(jsonb_build_object('kind','issue','id',fixture(50)));
  begin
    perform contact_invoice_workspace(fixture(10),fixture(20),fixture(41),first_payment);
    assert false,'accepted unauthorized actor';
  exception when sqlstate 'P0001' then assert sqlerrm='School owner authorization required'; end;
  result:=workspace(first_payment);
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
