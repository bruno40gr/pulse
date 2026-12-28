do $$
begin
 assert (select outcome='already mapped' and suggestion is null from service_review);
 update academy_workspaces set state=jsonb_set(state,'{setup,calendarPolicy,0,values,policy}',
    to_jsonb(jsonb_set((state#>>'{setup,calendarPolicy,0,values,policy}')::jsonb,'{series}','[]')::text));
 assert (select outcome='candidate' and suggestion=jsonb_build_object(
    'series_id',series_id,'service_id','piano','required_people',2) from service_review);
 update academy_workspaces set state=jsonb_set(state,'{setup,locations,0,rooms,0,capacity}','"1"');
 assert (select outcome='review room or capacity' and suggestion is null from service_review);
 update academy_workspaces set state=jsonb_set(state,'{setup,services}',
   '[{"id":"piano","values":{"name":"Piano"}},{"id":"other","values":{"name":"Piano"}}]');
 assert (select outcome='review service' and suggestion is null from service_review);
 update tenants set is_demo=true;
 assert not exists(select from service_review);
 raise notice 'Service review preserved existing mappings and rejected ambiguous services, small rooms and demo schools';
end $$;
