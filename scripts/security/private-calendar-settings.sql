-- The fixture has one classroom and no admin assignments or events.
insert into operational_resource_bindings
 select id,'main','room','Main','Room' from tenants;
do $$
declare role_id_new uuid:=gen_random_uuid();
begin
 insert into roles select role_id_new,id,'teacher' from tenants;
 assert (select count(*)=2 from role_permissions rp join permissions p on p.id=rp.permission_id
   where p.key='calendar.correct');
 assert exists(select from role_permissions where role_id=role_id_new);
 assert not has_function_privilege('authenticated','operational_calendar_corrector(uuid,uuid,text)','execute');
end $$;
alter table tenants add column name text default 'Headliner Music Academy', add column is_demo boolean default false;
update enrollments set instrument='Piano';
