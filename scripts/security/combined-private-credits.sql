-- Start with the two real cancellations from the concurrent retry rehearsal.
do $$
declare
 s operational_calendar_series; actor uuid; teacher uuid; t uuid;
 absence uuid:=gen_random_uuid(); c uuid; req uuid; review jsonb; replacement uuid;
 slot timestamp; n int:=0;
begin
 select * into strict s from operational_calendar_series;
 t:=s.tenant_id;
 select id into strict actor from tenant_memberships;
 select person_id into strict teacher from instructors;
 insert into operational_enrollment_lifecycles
 select t,e.id,0,encode(sha256(convert_to(to_jsonb(e)::text,'UTF8')),'hex'),repeat('a',64),
   s.timezone,s.starts_on,null,'{}',actor,now() from enrollments e;
 update academy_workspaces set state=jsonb_set(state,'{setup}',state->'setup'||jsonb_build_object(
    'school','[{"values":{"timezone":"Etc/UTC"}}]'::jsonb,
    'services','[{"id":"piano","values":{"name":"Piano"}}]'::jsonb,
    'locations','[{"id":"main","values":{"name":"Main"},"rooms":[{"id":"room","name":"Room","capacity":"2","serviceIds":["piano"]}]}]'::jsonb,
    'teachers',jsonb_build_array(jsonb_build_object('id',teacher,'values',jsonb_build_object(
      'serviceIds','["piano"]','availability',(select jsonb_agg(jsonb_build_object(
       'day',d,'from',540,'to',1080))::text from generate_series(0,6) d)))),
    'calendarPolicy',jsonb_build_array(jsonb_build_object('values',jsonb_build_object('policy',
      jsonb_build_object('version',1,'capacity_unit','everyone','blocks','[]'::jsonb,
        'commitments_reviewed_from',s.starts_on+1,'commitments_reviewed_through',s.through_date,
        'series',jsonb_build_array(jsonb_build_object('series_id',s.id,'service_id','piano','required_people',2)))::text)))));
 insert into operational_calendar_occurrences(id,tenant_id,series_id,original_date,wall_start,duration_minutes,
   teacher_person_id,location,room) values(absence,t,s.id,s.through_date-2,s.through_date-2+time '12:00',30,teacher,'Main','Room');
 if to_regclass('public.operational_resource_bindings') is not null then
   -- A completed lesson predates the reviewed window and has no current binding.
   insert into operational_calendar_occurrences(id,tenant_id,series_id,original_date,wall_start,duration_minutes,
     teacher_person_id,location,room)
   values(gen_random_uuid(),t,s.id,s.starts_on,s.starts_on+time '12:00',30,teacher,'Main','Retired');
   begin
     perform validate_recurring_calendar_reservations(t,s.id);
     assert false,'Expected ordinary recurrence to check historical dates';
   exception when raise_exception then
     assert sqlerrm='Existing commitments must be reviewed through the booking horizon',sqlerrm;
   end;
   begin
     update academy_workspaces set state=jsonb_set(state,'{setup,locations,0,rooms,0,capacity}','"1"');
     perform validate_private_makeup_reservations(t,s.id);
     assert false,'Future room capacity ignored';
   exception when raise_exception then
     assert sqlerrm='Room capacity exceeded (all occupants including staff)',sqlerrm;
   end;
   assert not has_function_privilege('service_role','validate_private_makeup_hours(uuid,uuid)','execute');
   assert not has_function_privilege('authenticated','validate_private_makeup_reservations(uuid,uuid)','execute');
 end if;
 -- A matching anchor outside the roster dates cannot earn a credit.
 begin
   insert into operational_calendar_series_students(series_id,tenant_id,enrollment_id,student_id,
     source_subscription_id,source_client_id,joined_on,left_on)
   values(s.id,t,s.enrollment_id,s.student_id,'sub','s',s.starts_on,s.through_date-2);
   insert into operational_lesson_attendance(tenant_id,occurrence_id,student_person_id,status)
     values(t,absence,s.student_id,'Excused absence');
   assert not exists(select from makeup_credits where source_occurrence_id=absence),'Credit outside roster';
   raise exception using errcode='P0M36',message='Reset roster';
 exception when sqlstate 'P0M36' then null; end;
 set local role service_role;
 insert into operational_lesson_attendance(tenant_id,occurrence_id,student_person_id,status)
 values(t,absence,s.student_id,'Excused absence');
 assert jsonb_array_length(private_makeup_gateway(t,actor,'supabase',actor,false,'list',t,null,null,null,null,null,null,null)->'credits')=3;
 reset role;
 begin
   update operational_calendar_occurrences set status='cancelled' where id=absence;
   assert false,'Detached live absence credit';
 exception when sqlstate 'PT409' then assert sqlerrm='Review attendance credit'; end;
 for c in select id from makeup_credits where source_occurrence_id=absence or source_occurrence_id=(
   select id from operational_calendar_occurrences where status='cancelled' order by original_date limit 1)
 loop
   n:=n+1;
   slot:=s.through_date-2+n+time '15:00';
   req:=gen_random_uuid();
   set local role service_role;
   if to_regclass('public.operational_resource_bindings') is not null then
     begin
       perform private_makeup_gateway(t,actor,'supabase',actor,false,'preview',null,null,null,c,req,slot+interval '5 hours',null,null);
       assert false,'Booked outside teacher hours';
     exception when raise_exception then assert sqlerrm='Outside teacher availability',sqlerrm; end;
   end if;
   review:=private_makeup_gateway(t,actor,'supabase',actor,false,'preview',null,null,null,c,req,slot,null,null);
   reset role;
   begin
     delete from role_permissions;
     set local role service_role;
     perform private_makeup_gateway(t,actor,'supabase',actor,false,'confirm',null,null,null,c,req,slot,null,review);
     assert false,'Booked after permission removal';
   exception when raise_exception then assert sqlerrm='Calendar correction authorization required',sqlerrm; end;
   set local role service_role;
   replacement:=(private_makeup_gateway(t,actor,'supabase',actor,false,'confirm',null,null,null,c,req,slot,null,review)->>'occurrence')::uuid;
   reset role;
   assert exists(select from makeup_credits where id=c and booked_occurrence_id=replacement and status='booked');
   assert exists(select from operational_calendar_occurrences where id=replacement and source_evidence->>'makeup_credit'=c::text);
 end loop;
 assert n=2;
 assert exists(select from operational_calendar_occurrences where id=absence and status='confirmed');
 raise notice 'Combined calendar, cancellation, attendance and private booking passed';
end $$;
