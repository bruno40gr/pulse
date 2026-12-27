begin;
do $$
declare
 t uuid:=gen_random_uuid(); a uuid:=gen_random_uuid(); r uuid:=gen_random_uuid(); customer uuid:=gen_random_uuid();
 job uuid:=gen_random_uuid(); req jsonb; act jsonb;
 cfg jsonb:='{"setup":{"school":[{"values":{"timezone":"America/Los_Angeles"}}],"teachers":[{"id":"tech","values":{"name":"Alex"}}],"services":[
 {"id":"g","values":{"name":"Guitar setup","bookingKind":"order","orderRate":"45","orderBasis":"fixed","invoiceTiming":"completion"}},
 {"id":"dj","values":{"name":"DJ","bookingKind":"order","orderRate":"75","orderBasis":"hour","invoiceTiming":"booking"}},
 {"id":"pa","values":{"name":"PA rental","bookingKind":"order","orderRate":"15","orderBasis":"day","invoiceTiming":"manual"}}]}}';
begin
 insert into public.roles(id,tenant_id,key) values(r,t,'owner');
 insert into public.tenant_memberships(id,tenant_id,role_id,status) values(a,t,r,'active');
 insert into public.accounts(id,tenant_id,name) values(customer,t,'Example');
 insert into public.academy_workspaces(tenant_id,revision,state) values(t,1,cfg);
 req:=jsonb_build_object('op','create','id',job,'account',customer,'staff','tech')||
 '{"service":"g","name":"Guitar setup","rate":4500,"quantity":1,"basis":"fixed","timing":"completion","cents":4500}';
 act:=jsonb_build_object('op','complete','id',job);
 begin perform public.service_order_action(t,a,'supabase',req||'{"cents":1}');raise exception 'wrong price';exception when sqlstate 'PT409' then null;end;
 begin perform public.service_order_action(t,a,'supabase',req||jsonb_build_object('account',gen_random_uuid()));raise exception 'bad account';exception when no_data_found then null;end;
 begin perform public.service_order_action(gen_random_uuid(),a,'supabase',req);raise exception 'wrong tenant';exception when insufficient_privilege then null;end;
 perform public.service_order_action(t,a,'supabase',req);
 perform public.service_order_action(t,a,'supabase',req);
 assert (select count(*)=1 from service_orders where tenant_id=t and staff_name='Alex');
 assert not exists(select 1 from contact_charges where tenant_id=t);
 begin perform public.service_order_action(t,a,'supabase',act||'{"op":"issue"}');raise exception 'early issue';exception when sqlstate 'PT409' then null;end;
 update academy_workspaces set state=cfg#-'{setup,school}' where tenant_id=t;
 begin perform public.service_order_action(t,a,'supabase',act);raise exception 'no zone';exception when sqlstate 'PT409' then null;end;
 assert (select completed_at is null from service_orders where tenant_id=t);
 update academy_workspaces set state=jsonb_set(cfg,'{setup,services,0,values,orderRate}','"65"') where tenant_id=t;
 perform public.service_order_action(t,a,'supabase',act);
 perform public.service_order_action(t,a,'supabase',act);
 assert (select count(*)=1 and max(cents)=4500 from contact_charges where tenant_id=t);
 job:=gen_random_uuid();
 perform public.service_order_action(t,a,'supabase',req||jsonb_build_object('id',job)||
 '{"service":"dj","name":"DJ","rate":7500,"quantity":90,"basis":"hour","timing":"booking","cents":11250}');
 assert exists(select 1 from contact_charges where tenant_id=t and cents=11250);
 perform public.service_order_action(t,a,'supabase',jsonb_build_object('op','complete','id',job));
 job:=gen_random_uuid();
 perform public.service_order_action(t,a,'supabase',req||jsonb_build_object('id',job)||
 '{"service":"pa","name":"PA rental","rate":1500,"quantity":3,"basis":"day","timing":"manual","cents":4500}');
 perform public.service_order_action(t,a,'supabase',jsonb_build_object('op','complete','id',job));
 assert (select count(*)=2 from contact_charges where tenant_id=t);
 act:=jsonb_build_object('op','issue','id',job);
 perform public.service_order_action(t,a,'supabase',act);
 perform public.service_order_action(t,a,'supabase',act);
 assert (select count(*)=3 from contact_charges where tenant_id=t);
 declare
   first_id uuid:=gen_random_uuid(); second_id uuid:=gen_random_uuid(); other uuid:=gen_random_uuid();
 begin
   assert not has_table_privilege('authenticated','public.service_invoice_payers','select');
   assert not has_function_privilege('authenticated','public.service_invoice_payer_options(uuid,uuid[])','execute');
   insert into public.people(id,tenant_id,first_name,last_name) values(first_id,t,'Amy','Lee'),(second_id,t,'Rob','Kim');
   insert into public.accounts(id,tenant_id,name) values(other,t,'Other');
   insert into public.service_invoice_payers values(t,customer,first_id,now(),a,null);
   assert public.service_invoice_payer_options(t,array[customer])->(customer::text)->0->>'name'='Amy Lee';
   assert public.service_invoice_payer_options(gen_random_uuid(),array[customer])='{}';
   assert public.service_invoice_payer_options(t,array[other])='{}';
   insert into public.service_invoice_payers values(t,customer,second_id,now(),a,null);
   job:=gen_random_uuid();
   update public.academy_workspaces set state=cfg where tenant_id=t;
   req:=req||jsonb_build_object('id',job);
   begin perform public.service_order_action(t,a,'supabase',req);raise exception 'missing payer';exception when sqlstate 'PT412' then null;end;
   req:=req||jsonb_build_object('payer',second_id);
   begin perform public.service_order_action(t,a,'supabase',req||jsonb_build_object('account',other));raise exception 'wrong account';exception when sqlstate 'PT412' then null;end;
   perform public.service_order_action(t,a,'supabase',req);
   update public.service_invoice_payers set revoked_at=now() where person_id=second_id;
   act:=jsonb_build_object('op','complete','id',job);
   begin perform public.service_order_action(t,a,'supabase',act);raise exception 'revoked';exception when sqlstate 'PT412' then null;end;
   assert (select completed_at is null and invoice_id is null from public.service_orders where id=job);
   update public.service_invoice_payers set revoked_at=null where person_id=second_id;
   perform public.service_order_action(t,a,'supabase',act);
   update public.people set first_name='Robert' where id=second_id;
   perform public.service_order_action(t,a,'supabase',act);
   assert (select count(*)=1 from public.contact_charges where tenant_id=t and invoice_detail->'serviceRecipient'=jsonb_build_object('id',second_id,'name','Rob Kim'));
   job:=gen_random_uuid();
   req:=req||jsonb_build_object('id',job);
   perform public.service_order_action(t,a,'supabase',req);
   update public.service_invoice_payers set revoked_at=now() where person_id=second_id;
   act:=jsonb_build_object('op','reassign','id',job,'payer',second_id);
   begin perform public.service_order_action(t,a,'supabase',act);raise exception 'revoked replacement';exception when sqlstate 'PT412' then null;end;
   begin perform public.service_order_action(t,a,'supabase',act||jsonb_build_object('payer',gen_random_uuid()));raise exception 'unknown payer';exception when sqlstate 'PT412' then null;end;
   act:=act||jsonb_build_object('payer',first_id,'account',other,'cents',1);
   perform public.service_order_action(t,a,'supabase',act);
   perform public.service_order_action(t,a,'supabase',req);
   assert (select payer_id=first_id and account_id=customer and request=req and cents=4500 and invoice_id is null from public.service_orders where id=job);
   assert (select count(*)=1 from public.service_order_payer_changes where order_id=job and prior_payer=second_id and changed_by=a);
   begin perform public.service_order_action(t,a,'supabase',act);raise exception 'stale reassignment';exception when sqlstate 'PT409' then null;end;
   act:=jsonb_build_object('op','complete','id',job);
   begin perform public.service_order_action(t,a,'supabase',act);raise exception 'stale completion';exception when sqlstate 'PT409' then null;end;
   act:=act||jsonb_build_object('revision',(select payer_revision from public.service_orders where id=job));
   perform public.service_order_action(t,a,'supabase',act);
   perform public.service_order_action(t,a,'supabase',act);
   assert (select count(*)=1 from public.contact_charges where account_id=customer and cents=4500 and invoice_detail#>>'{serviceRecipient,id}'=first_id::text);
   update public.service_invoice_payers set revoked_at=null where person_id=second_id;
   begin perform public.service_order_action(t,a,'supabase',act||jsonb_build_object('op','reassign','payer',second_id));raise exception 'issued';exception when sqlstate 'PT409' then null;end;
   assert not has_table_privilege('authenticated','public.service_order_payer_changes','select');
 end;
 update public.roles set key='admin' where id=r;
 begin perform public.service_order_action(t,a,'supabase',act);raise exception 'admin';exception when insufficient_privilege then null;end;
 assert not has_function_privilege('authenticated','public.service_order_action(uuid,uuid,text,jsonb)','EXECUTE');
end $$;
rollback;
