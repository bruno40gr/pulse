-- Local fixture only. Roll back before the tuition scenarios.
do $$
declare
 t uuid:=gen_random_uuid(); a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid();
 holder uuid:=gen_random_uuid(); member uuid:=gen_random_uuid(); login uuid:=gen_random_uuid();
 prior jsonb:='{"firstName":"","lastName":"","phone":"","birthday":""}';
 changed jsonb:='{"firstName":"Sam","lastName":"Smith","phone":"555-0100","birthday":"1990-01-01"}';
 child uuid:=gen_random_uuid(); other uuid:=gen_random_uuid(); item jsonb; root_note uuid:=gen_random_uuid(); hidden_note uuid:=gen_random_uuid();
begin
 begin
  insert into roles values(t,'admin',t);
  insert into tenant_memberships values(t,member,t,member,'active',member,false);
  insert into people(id,tenant_id,email) values(holder,t,'Family@example.invalid'),(child,t,null),(other,t,null);
  insert into accounts values(a,t,'A'),(b,t,'B');
  insert into students values(child,t,a,child),(other,t,b,other);
  insert into account_holders values(t,a,holder);
  update people set student_notes_history='[{"audience":"family","text":"shared"},{"audience":"internal","text":"secret"}]' where id=child;
  insert into contact_charges(tenant_id,account_id,id,description,cents,credit,due,created_by,issued_at,invoice_detail)
    select t,a,gen_random_uuid(),'Lesson',5000,200,current_date,member,now(),jsonb_build_object('serviceRecipient',jsonb_build_object('id',recipient))
    from unnest(array[holder,other]) recipient;
  insert into auth.users values(login,'family@example.invalid',null,now());
  assert not has_function_privilege('service_role','parent_schedule_for_holder(uuid,uuid,uuid)','execute');
  assert not has_table_privilege('service_role','parent_portal_grants','select');
  assert not has_function_privilege('authenticated','claim_parent_portal(uuid,uuid)','execute');
  set local role service_role;
  begin perform claim_parent_portal(t,login); assert false; exception when insufficient_privilege then null; end;
  assert not parent_email_attempt(t,'family@example.invalid',false);
  assert not parent_email_attempt(b,'family@example.invalid',true);
  assert not parent_email_attempt(t,'other@example.invalid',true);
  assert parent_email_attempt(t,'family@example.invalid',true);
  assert not parent_email_attempt(t,'family@example.invalid',true);
  for attempt in 1..5 loop
    assert parent_email_attempt(t,'family@example.invalid',false);
  end loop;
  assert not parent_email_attempt(t,'family@example.invalid',false);
  reset role;
  update parent_portal_grants set code_requested_at=now()-interval '11 minutes',code_attempts=0;
  assert not parent_email_attempt(t,'family@example.invalid',false);
  insert into membership_login_links values(login);
  assert not parent_email_attempt(t,'family@example.invalid',true);
  delete from membership_login_links where auth_user_id=login;
  set local role service_role;
  assert parent_email_attempt(t,'family@example.invalid',true);
  begin perform claim_parent_portal(t,login); assert false; exception when insufficient_privilege then null; end;
  reset role;
  update auth.users set email_confirmed_at=now(),last_sign_in_at=now()-interval '1 hour';
  begin perform claim_parent_portal(t,login); assert false; exception when insufficient_privilege then null; end;
  update auth.users set last_sign_in_at=now();
  set local role service_role;
  assert claim_parent_portal(t,login) is not null;
  reset role;
  assert not has_table_privilege('service_role','parent_billing_requests','select');
  assert not has_function_privilege('authenticated','family_billing(uuid,uuid,jsonb)','execute');
  insert into contact_cash_receipts(tenant_id,account_id,id,actor,cents,method,payer_person_id)
    values(t,a,a,member,100,'Cash',holder),(t,a,b,member,100,'Cash',other);
  insert into contact_cash_allocations select t,a,r.id,c.id,50 from contact_cash_receipts r cross join contact_charges c
    where r.tenant_id=t and c.tenant_id=t;
  insert into contact_manual_returns select t,a,gen_random_uuid(),a,id,10,current_date,now() from contact_charges where tenant_id=t;
  item:=family_billing(t,login,'{"action":"read"}');
  assert jsonb_array_length(item->'transactions')=2;
  assert (select sum((x->>'cents')::int) from jsonb_array_elements(item->'transactions') x)=40;
  begin perform family_billing(t,login,jsonb_build_object('action','invoice','student',other)); assert false;
    exception when insufficient_privilege then null; end;
  item:=jsonb_build_object('action','invoice','id',member,'student',child,'from',current_date,'to',current_date,'purpose','Tax records');
  assert family_billing(t,login,item)#>>'{requests,0,status}'='pending';
  begin perform family_billing(t,login,item||jsonb_build_object('id',a)); assert false; exception when unique_violation then null; end;
  begin perform review_family_billing(t,a,member,member,'reviewed'); assert false; exception when insufficient_privilege then null; end;
  assert review_family_billing(t,b,t,null,null)='[]';
  assert jsonb_array_length(review_family_billing(t,a,t,null,null))=1;
  assert review_family_billing(t,a,t,member,'reviewed')='[]';
  assert family_billing(t,login,'{"action":"read"}')#>>'{requests,0,status}'='reviewed';
  begin perform family_billing(t,login,jsonb_build_object('action','withdraw','id',member)); assert false;
    exception when insufficient_privilege then null; end;
  delete from parent_billing_requests where tenant_id=t;
  delete from contact_manual_returns where tenant_id=t;
  delete from contact_cash_allocations where tenant_id=t;
  delete from contact_cash_receipts where tenant_id=t;
  begin
  insert into enrollments(id,tenant_id,student_id,status,instrument)
    values(child,t,child,'active','Piano'),(other,t,other,'active','Voice');
  insert into native_enrollment_identities select id,tenant_id,account_id,id from students where tenant_id=t;
  insert into contact_billing_terms(tenant_id,account_id,student_id,enrollment_id,starts_on,ends_before,cycle_anchor,
    cadence,plan_id,setup_revision,rate_cents,basis,first_period,verified_by,evidence)
    select t,account_id,id,id,current_date,current_date+30,current_date,'Monthly','p',1,12500,'Fixed amount','Full amount',member,'private evidence'
      from students where tenant_id=t;
  set local role service_role;
  item:=parent_login_schedule(t,login);
  assert jsonb_array_length(item->'subscriptions')=1 and item#>>'{subscriptions,0,rate}'='12500'
    and item#>>'{subscriptions,0,ends}'=(current_date+29)::text and item::text not like '%private evidence%';
  reset role;
  insert into people(id,tenant_id,email,first_name) values(a,t,'other@example.invalid','Taylor');
  insert into account_holders values(t,a,a);
  insert into service_invoice_payers values(t,a,a,now(),null);
  assert family_billing(t,login,'{"action":"read"}')->'payers'='["Taylor"]';
  update service_invoice_payers set revoked_at=now() where tenant_id=t;
  assert family_billing(t,login,'{"action":"read"}')->'payers'='[]';
  insert into auth.users values(b,'other@example.invalid',now(),now());
  insert into parent_portal_grants(tenant_id,account_id,person_id,email,login_id,claimed_at)
    values(t,a,a,'other@example.invalid',b,now());
  set local role service_role;
  item:=jsonb_build_object('id',member,'action','payer','student',child,'plan',child,'payer',a);
  begin perform family_billing(t,login,item||jsonb_build_object('payer',other)); assert false;
    exception when insufficient_privilege then null; end;
  begin perform family_billing(t,login,item||jsonb_build_object('plan',other)); assert false;
    exception when insufficient_privilege then null; end;
  assert family_billing(t,login,item)#>>'{requests,0,status}'='awaiting';
  assert review_family_billing(t,a,t,null,null)='[]';
  begin perform family_billing(t,login,jsonb_build_object('id',member,'action','accept')); assert false;
    exception when insufficient_privilege then null; end;
  assert family_billing(t,b,jsonb_build_object('id',member,'action','accept'))#>>'{requests,0,status}'='pending';
  assert review_family_billing(t,a,t,null,null)#>>'{0,payer}'='Taylor';
  assert family_billing(t,login,jsonb_build_object('id',member,'action','withdraw'))#>>'{requests,0,status}'='withdrawn';
  assert review_family_billing(t,a,t,null,null)='[]';
  assert family_billing(t,login,item||jsonb_build_object('id',a)) is not null;
  assert family_billing(t,b,jsonb_build_object('id',a,'action','decline')) is not null;
  assert review_family_billing(t,a,t,null,null)='[]';
  raise exception using errcode='P0F02';
  exception when sqlstate 'P0F02' then null; end;
  set local role service_role;
  item:=parent_login_schedule(t,login);
  assert jsonb_array_length(item->'invoices')=1 and item#>>'{invoices,0,total}'='4800';
  reset role;
  insert into contact_charges(tenant_id,account_id,id,description,cents,credit,due,created_by,issued_at,invoice_recipient,invoice_detail)
    select t,a,gen_random_uuid(),'Tuition',6000,0,current_date,member,now(),jsonb_build_object('id',recipient,'name','Sam'),
      '{"lines":[{"description":"Piano","rate":3000,"quantity":2,"internal":"hidden"}]}'::jsonb
    from unnest(array[holder,other]) recipient;
  set local role service_role;
  item:=parent_login_schedule(t,login);
  assert jsonb_array_length(item->'invoices')=2 and (item->'invoices') @> '[{"recipient":"Sam","lines":[{"quantity":2,"rate":3000}]}]'::jsonb
    and item::text not like '%hidden%';
  assert jsonb_array_length(item#>'{students,0,notes}')=1 and item#>>'{students,0,notes,0,text}'='shared';
  assert jsonb_array_length(item->'students')=1 and item#>>'{students,0,id}'=child::text;
  declare
    op uuid:=gen_random_uuid(); added uuid;
    fields jsonb:='{"first_name":"Alex","last_name":"Smith","date_of_birth":"2020-01-01","email":null,"phone":null}';
    original jsonb:='{"firstName":"Alex","lastName":"Smith","birthday":"2020-01-01","email":"","phone":""}';
  begin
    assert save_parent_child(t,login,op,null,null,fields);
    assert save_parent_child(t,login,op,null,null,fields);
    assert not save_parent_child(t,login,gen_random_uuid(),null,null,fields);
    select (x->>'id')::uuid into strict added from jsonb_array_elements(parent_login_schedule(t,login)->'students') x where x->>'canEdit'='true';
    assert save_parent_child(t,login,null,added,original,fields||'{"phone":"5551234"}');
    assert not save_parent_child(t,login,null,added,original,fields);
    begin perform save_parent_child(t,login,null,other,original,fields); assert false; exception when insufficient_privilege then null; end;
    reset role;
    insert into student_accounts values(added,b,'Child',false,false);
    set local role service_role;
    begin perform save_parent_child(t,login,null,added,original,fields); assert false; exception when insufficient_privilege then null; end;
    raise notice 'Family addition, retry, changes and shared household isolation passed';
    raise exception using errcode='P0F03';
  exception when sqlstate 'P0F03' then null; end;
  assert save_parent_contact(t,login,prior,changed);
  assert not save_parent_contact(t,login,prior,changed);
  assert parent_login_schedule(t,login)#>>'{holder,phone}'='555-0100';
  begin perform save_parent_contact(t,login,changed,changed||'{"email":"other"}'::jsonb); assert false; exception when invalid_parameter_value then null; end;
  begin perform save_parent_note(t,login,other,null,'unsafe','[]'); assert false; exception when insufficient_privilege then null; end;
  item:=save_parent_note(t,login,child,null,'new note','[]');
  assert not (item ? 'parent_login');
  perform save_parent_note(t,login,child,(item->>'id')::uuid,'updated','[]');
  assert parent_login_schedule(t,login)#>>'{students,0,notes,0,text}'='updated';
  reset role;
  -- Staff-shared notes now expose their attachments, but internal notes and
  -- household-scoped content are never projected to this family.
  update people set student_notes_history=student_notes_history||jsonb_build_array(
    jsonb_build_object('id',root_note,'text','Practice','audience','family','family_account_id',a,'links','[{"url":"https://youtu.be/12345678901","kind":"youtube"}]'::jsonb),
    jsonb_build_object('id',hidden_note,'text','Other household','audience','family','family_account_id',b))
    where tenant_id=t and id=child;
  assert not has_table_privilege('service_role','parent_note_reads','select');
  assert not has_function_privilege('authenticated','mark_parent_note_read(uuid,uuid,uuid,uuid)','execute');
  set local role service_role;
  item:=parent_login_schedule(t,login);
  assert item::text like '%12345678901%' and item::text not like '%Other household%';
  begin perform save_parent_note(t,login,child,null,'bad reply','[]',hidden_note); assert false; exception when insufficient_privilege then null; end;
  begin perform save_parent_note(t,login,other,null,'bad reply','[]',root_note); assert false; exception when insufficient_privilege then null; end;
  item:=save_parent_note(t,login,child,null,'Thanks','[]',root_note);
  assert item->>'reply_to'=root_note::text and not (item ? 'family_account_id');
  begin perform mark_parent_note_read(t,login,child,hidden_note); assert false; exception when insufficient_privilege then null; end;
  begin perform mark_parent_note_read(t,login,other,root_note); assert false; exception when insufficient_privilege then null; end;
  assert mark_parent_note_read(t,login,child,root_note) is not null;
  item:=parent_login_schedule(t,login);
  assert exists(select from jsonb_array_elements(item#>'{students,0,notes}') n where n->>'id'=root_note::text and n->>'read_at' is not null);
  assert exists(select from jsonb_array_elements(item#>'{students,0,notes}') n where n->>'reply_to'=root_note::text);
  begin perform parent_login_schedule(b,login); assert false; exception when insufficient_privilege then null; end;
  reset role;
  assert not exists(select from tenant_memberships where auth_user_id=login);
  update auth.users set id=other where id=login;
  begin perform claim_parent_portal(t,other); assert false; exception when insufficient_privilege then null; end;
  update auth.users set id=login;
  update people set email='Family@example.invalid' where id=other;
  insert into account_holders values(t,b,other);
  assert not parent_email_attempt(t,'family@example.invalid',false);
  begin perform parent_login_schedule(t,login); assert false; exception when insufficient_privilege then null; end;
  delete from account_holders where account_id=b;
  update people set email='change@example.invalid' where id=holder;
  update people set email='family@example.invalid' where id=holder;
  assert not parent_email_attempt(t,'family@example.invalid',false);
  begin perform parent_login_schedule(t,login); assert false; exception when insufficient_privilege then null; end;
  assert parent_email_attempt(t,'family@example.invalid',true);
  perform claim_parent_portal(t,login);
  delete from account_holders where account_id=a;
  begin perform save_parent_contact(t,login,changed,changed); assert false; exception when insufficient_privilege then null; end;
  insert into account_holders values(t,a,holder);
  assert not parent_email_attempt(t,'family@example.invalid',false);
  begin perform parent_login_schedule(t,login); assert false; exception when insufficient_privilege then null; end;
  delete from students where account_id=a;
  assert parent_email_attempt(t,'family@example.invalid',true);
  assert claim_parent_portal(t,login) is not null;
  assert parent_login_schedule(t,login)->'students'='[]'::jsonb;
  raise notice 'Automatic family access before enrollment, verification, isolation and removal passed';
  raise exception using errcode='P0F01';
 exception when sqlstate 'P0F01' then null; end;
end $$;
