-- Local fixture only. Roll back before the tuition scenarios.
do $$
declare
 t uuid:=gen_random_uuid(); a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid();
 holder uuid:=gen_random_uuid(); member uuid:=gen_random_uuid(); login uuid:=gen_random_uuid();
 child uuid:=gen_random_uuid(); other uuid:=gen_random_uuid(); approval uuid; item jsonb;
begin
 begin
  insert into roles values(t,'admin',t);
  insert into tenant_memberships values(t,member,t,member,'active',member,false);
  insert into people(id,tenant_id,email) values(holder,t,'Family@example.invalid'),(child,t,null),(other,t,null);
  insert into accounts values(a,t,'A'),(b,t,'B');
  insert into students values(child,t,a,child),(other,t,b,other);
  insert into account_holders values(t,a,holder),(t,b,holder);
  insert into auth.users values(login,'family@example.invalid',null,now());
  assert not has_function_privilege('service_role','parent_schedule_for_holder(uuid,uuid,uuid)','execute');
  assert not has_table_privilege('service_role','parent_portal_grants','select');
  assert not has_function_privilege('authenticated','claim_parent_portal(uuid,uuid)','execute');
  set local role service_role;
  begin perform claim_parent_portal(t,login); assert false; exception when insufficient_privilege then null; end;
  begin perform manage_parent_portal_access(t,member,login,a,holder,'approve'); assert false; exception when insufficient_privilege then null; end;
  begin perform manage_parent_portal_access(t,member,member,a,other,'approve'); assert false; exception when insufficient_privilege then null; end;
  approval:=manage_parent_portal_access(t,member,member,a,holder,'approve');
  assert approval=manage_parent_portal_access(t,member,member,a,holder,'approve');
  begin perform claim_parent_portal(t,login); assert false; exception when insufficient_privilege then null; end;
  reset role;
  update auth.users set email_confirmed_at=now(),last_sign_in_at=now()-interval '1 hour';
  begin perform claim_parent_portal(t,login); assert false; exception when insufficient_privilege then null; end;
  update auth.users set last_sign_in_at=now();
  set local role service_role;
  assert claim_parent_portal(t,login)=approval;
  item:=parent_login_schedule(t,login);
  assert jsonb_array_length(item->'students')=1 and item#>>'{students,0,id}'=child::text;
  begin perform parent_login_schedule(b,login); assert false; exception when insufficient_privilege then null; end;
  reset role;
  assert not exists(select from tenant_memberships where auth_user_id=login);
  update auth.users set id=other where id=login;
  begin perform claim_parent_portal(t,other); assert false; exception when insufficient_privilege then null; end;
  update auth.users set id=login;
  assert manage_parent_portal_access(t,member,member,a,holder,'revoke')=approval;
  begin perform parent_login_schedule(t,login); assert false; exception when insufficient_privilege then null; end;
  perform manage_parent_portal_access(t,member,member,a,holder,'approve');
  perform claim_parent_portal(t,login);
  update people set email='change@example.invalid' where id=holder;
  update people set email='family@example.invalid' where id=holder;
  begin perform parent_login_schedule(t,login); assert false; exception when insufficient_privilege then null; end;
  perform manage_parent_portal_access(t,member,member,a,holder,'approve');
  perform claim_parent_portal(t,login);
  delete from account_holders where account_id=a;
  insert into account_holders values(t,a,holder);
  begin perform parent_login_schedule(t,login); assert false; exception when insufficient_privilege then null; end;
  raise notice 'Family grant, verified claim, single-account scope and revocation passed';
  raise exception using errcode='P0F01';
 exception when sqlstate 'P0F01' then null; end;
end $$;
