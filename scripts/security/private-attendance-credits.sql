-- Called from rehearse_makeup. The subtransaction removes all fictional changes.
create function rehearse_attendance(t uuid,a uuid,s uuid,e uuid,series uuid,period uuid,holder uuid,teacher uuid)
returns void language plpgsql as $$
declare
 absence uuid; lesson uuid; c uuid; booked uuid; req uuid:=gen_random_uuid();
 past uuid; prior uuid; historical uuid; before_bill jsonb; after_bill jsonb; review jsonb;
begin
 assert exists(select from cron.job where jobname='headliner-private-makeup-expiry' and not active
   and command like '%00000000-0000-4000-8000-000000000012%');
 assert not has_function_privilege('authenticated','public.expire_private_makeups(uuid)','execute');
 assert not has_function_privilege('service_role','public.record_private_attendance_credit()','execute');
 select id into strict lesson from operational_calendar_occurrences where series_id=series and original_date='2028-02-08';
 before_bill:=preview_contact_cycle_draft(t,a,s,t,period);
 update academy_workspaces set state=jsonb_set(state,'{setup,policies}',
  '[{"values":{"notice":"24","late":"No makeup","timely":"Issue a makeup","expiry":"0"}}]') where tenant_id=t;
 begin
   insert into operational_lesson_attendance(tenant_id,occurrence_id,student_person_id,status)
   values(t,lesson,s,'No-show');
   assert false,'premature no-show';
 exception when sqlstate 'PT409' then assert sqlerrm='Lesson has not started'; end;
 begin
   insert into operational_calendar_series_students values(series,t,gen_random_uuid(),gen_random_uuid(),'2028-01-01',null);
   insert into operational_lesson_attendance(tenant_id,occurrence_id,student_person_id,status)
     values(t,lesson,s,'Excused absence');
   assert not exists(select from makeup_credits where source_occurrence_id=lesson);
   raise exception using errcode='P0M36',message='Reset shared roster';
 exception when sqlstate 'P0M36' then null; end;
 insert into operational_lesson_attendance(tenant_id,occurrence_id,student_person_id,status)
   values(t,lesson,s,'Excused absence') returning id into absence;
 select id into strict c from makeup_credits where attendance_id=absence and status='available'
   and source_occurrence_id=lesson and student_id=s and expires_at is null;
 update operational_lesson_attendance set status='Excused absence' where id=absence;
 assert (select count(*)=1 from makeup_credits where source_occurrence_id=lesson);
 update operational_lesson_attendance set status='Present' where id=absence;
 assert exists(select from makeup_credits where id=c and attendance_withdrawn and status='forfeited');
 update operational_lesson_attendance set status='Excused absence' where id=absence;
 assert exists(select from makeup_credits where id=c and status='available' and not attendance_withdrawn);
 insert into people(id,tenant_id,first_name,last_name) values(holder,t,'Test','Holder');
 assert jsonb_array_length(parent_schedule_for_holder(t,holder,a)->'credits')=2;
 assert jsonb_array_length(private_makeup_gateway(t,holder,'supabase',holder,true,'list',null,null,null,null,null,null,null,null)->'credits')=2;
 review:=private_makeup_gateway(t,holder,'supabase',holder,true,'preview',null,null,null,c,req,'2028-02-17 15:00',null,null);
 booked:=(private_makeup_gateway(t,holder,'supabase',holder,true,'confirm',null,null,null,c,req,'2028-02-17 15:00',null,review)->>'occurrence')::uuid;
 assert exists(select from makeup_credits where id=c and status='booked' and booked_occurrence_id=booked);
 assert exists(select from operational_calendar_occurrences where id=lesson and status='confirmed');
 begin
   update operational_lesson_attendance set status='Present' where id=absence;
   assert false,'corrected attendance after spending the credit';
 exception when sqlstate 'PT409' then assert sqlerrm='Review booked makeup'; end;
 assert (select status='Excused absence' from operational_lesson_attendance where id=absence);
 after_bill:=preview_contact_cycle_draft(t,a,s,t,period);
 assert before_bill->'lessons'=after_bill->'lessons' and before_bill->'grossCents'=after_bill->'grossCents'
   and after_bill#>>'{excludedMakeups,0,id}'=booked::text;
 -- Check the persisted completed state separately from the recording trigger below.
 update makeup_credits set status='used' where id=c;
 after_bill:=preview_contact_cycle_draft(t,a,s,t,period);
 assert before_bill->'lessons'=after_bill->'lessons' and before_bill->'grossCents'=after_bill->'grossCents'
   and after_bill#>>'{excludedMakeups,0,status}'='used';
 assert jsonb_array_length(private_makeup_gateway(t,holder,'supabase',holder,true,'list',null,null,null,null,null,null,null,null)->'credits')=1;
 update makeup_credits set status='booked' where id=c;
 -- Separate past attendance fixture. No-show follows the saved late outcome.
 insert into operational_calendar_occurrences(tenant_id,series_id,original_date,wall_start,duration_minutes,
   teacher_person_id,location,room,status)
 values(t,series,current_date-6,current_date-6,30,teacher,'Main','A','confirmed') returning id into past;
 insert into operational_lesson_attendance(tenant_id,occurrence_id,student_person_id,status)
 values(t,past,s,'No-show') returning id into prior;
 assert not exists(select from makeup_credits where source_occurrence_id=past);
 update academy_workspaces set state=jsonb_set(state,'{setup,policies,0,values,late}','"Issue a makeup"') where tenant_id=t;
 update operational_lesson_attendance set status='Present' where id=prior;
 update operational_lesson_attendance set status='No-show' where id=prior;
 select id into strict historical from makeup_credits where attendance_id=prior;
 update makeup_credits set expires_at=statement_timestamp()-interval '1 day' where id=historical;
 assert public.expire_private_makeups(gen_random_uuid())=0;
 assert public.expire_private_makeups(t)=1 and exists(select from makeup_credits where id=c and status='booked');
 assert public.expire_private_makeups(t)=0;
 assert (select status='expired' from makeup_credits where id=historical);
 -- A historical replacement is recorded once and retains its billing link.
 insert into operational_calendar_occurrences(tenant_id,series_id,original_date,wall_start,duration_minutes,
   teacher_person_id,location,room,status,is_exception,source_evidence)
 values(t,series,current_date-2,current_date-2,30,teacher,'Main','A','confirmed',true,
   jsonb_build_object('makeup_credit',historical)) returning id into past;
 update makeup_credits set status='booked',booked_occurrence_id=past,expires_at=null where id=historical;
 insert into operational_lesson_attendance(tenant_id,occurrence_id,student_person_id,status)
 values(t,past,s,'Present');
 assert exists(select from makeup_credits where id=historical and status='used' and booked_occurrence_id=past);
 assert not exists(select from makeup_credits where source_occurrence_id=past);
 assert not exists(select from contact_charges where tenant_id=t);
 raise exception using errcode='P0M35',message='Rollback fictional attendance';
exception when sqlstate 'P0M35' then raise notice 'Private attendance and invoice isolation checks passed';
end $$;
