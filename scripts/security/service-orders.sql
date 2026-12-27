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
 update public.roles set key='admin' where id=r;
 begin perform public.service_order_action(t,a,'supabase',act);raise exception 'admin';exception when insufficient_privilege then null;end;
 assert not has_function_privilege('authenticated','public.service_order_action(uuid,uuid,text,jsonb)','EXECUTE');
end $$;
rollback;
