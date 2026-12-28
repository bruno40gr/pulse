do $$
declare
  t uuid:=(select (doc#>>'{summary,tenant}')::uuid from reviewed_batch);
  a uuid:=(select (doc#>>'{summary,account}')::uuid from reviewed_batch);
  old_id uuid;
  new_id uuid:=gen_random_uuid();
  sibling uuid:=gen_random_uuid();
  s uuid;
  period uuid;
  data jsonb;
  amount integer;
begin
  assert not has_function_privilege('service_role','contact_billing(uuid,uuid,uuid,jsonb)','execute');
  select c.id,c.student_id,l.period_id,c.cents into strict old_id,s,period,amount
  from contact_charges c join contact_tuition_lines l on l.invoice_id=c.id
  where c.tenant_id=t and c.account_id=a order by c.id limit 1;
  assert not has_function_privilege('service_role','void_contact_tuition(uuid,uuid,uuid,uuid,text)','execute');
  assert not has_function_privilege('service_role','contact_billing_core(uuid,uuid,uuid,jsonb)','execute');
  begin
    perform void_contact_tuition(t,a,gen_random_uuid(),old_id,'Correction');
    assert false;
  exception when raise_exception then assert sqlerrm='School owner authorization required'; end;
  begin
    perform create_contact_tuition(t,a,t,s,new_id,array[period],'2027-01-01',true);
    assert false,'An issued period was copied';
  exception when sqlstate 'PT409' then assert sqlerrm='Tuition already included'; end;
  assert not exists(select from contact_charges where id=new_id);
  perform void_contact_tuition(t,a,t,old_id,'Correction');
  perform void_contact_tuition(t,a,t,old_id,'Correction');
  assert (select count(*)=1 from contact_tuition_voids where invoice_id=old_id
    and original->>'issued_at' is not null and jsonb_array_length(claims)=1);
  assert not exists(select from contact_tuition_coverage where period_id=period);
  begin
    perform contact_billing(t,a,t,jsonb_build_object('kind','issue','id',old_id));
    assert false;
  exception when sqlstate 'PT409' then assert sqlerrm='Invoice was voided'; end;
  perform create_contact_tuition(t,a,t,s,new_id,array[period],'2027-01-01',true);
  perform create_contact_tuition(t,a,t,s,new_id,array[period],'2027-01-01',true);
  begin
    perform create_contact_tuition(t,a,t,s,sibling,array[period],'2027-01-01',true);
    assert false,'A draft was copied';
  exception when sqlstate 'PT409' then assert sqlerrm='Tuition already included'; end;
  assert not exists(select from contact_charges where id=sibling);
  data:=contact_invoice_workspace(t,a,t,null);
  assert not (data->'charges' @> jsonb_build_array(jsonb_build_object('id',old_id)));
  assert jsonb_array_length(data->'charges')=2;
  begin
    update contact_charges set issued_at='2026-12-31 20:00+00',issued_by=t where id=new_id;
    assert false;
  exception when sqlstate 'PT409' then assert sqlerrm='Check the scheduled issue date'; end;
  update contact_charges set issued_at='2027-01-01 08:00+00',issued_by=t where id=new_id;
  assert (select count(*)=1 from contact_tuition_coverage where period_id=period and invoice_id=new_id);
  for paid in 1..2 loop
    perform contact_invoice_workspace(t,a,t,jsonb_build_object('kind','record','invoice',new_id,
      'payerId',t,'payer','Fixture','date','2020-01-01','method','Cash','reference','',
      'allocations',jsonb_build_array(jsonb_build_object('charge',new_id,'cents',case when paid=1 then 1 else amount-1 end)),
      'id',gen_random_uuid(),'student',s,
      'expected',amount-paid+1,'cents',case when paid=1 then 1 else amount-1 end));
    begin
      perform void_contact_tuition(t,a,t,new_id,'Should fail');
      assert false;
    exception when sqlstate 'PT409' then assert sqlerrm like 'Only an unpaid%'; end;
  end loop;
  assert exists(select from contact_tuition_coverage where period_id=period and invoice_id=new_id);
end $$;
