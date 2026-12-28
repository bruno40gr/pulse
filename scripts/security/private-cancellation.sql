do $$
declare
 t uuid:=gen_random_uuid(); actor uuid:=gen_random_uuid(); s uuid:=gen_random_uuid();
 e uuid:=gen_random_uuid(); series uuid:=gen_random_uuid(); o uuid:=gen_random_uuid();
 start_time timestamp:=date_trunc('minute',statement_timestamp() at time zone 'UTC')+interval '22 hours';
 patch jsonb:=jsonb_build_object('occurrence_id',o,'status','cancelled','wall_start',start_time);
 result jsonb;
begin
 assert not has_table_privilege('service_role','public.operational_calendar_series','SELECT');
 assert not has_function_privilege('authenticated','public.cancel_lesson_with_credit(uuid,uuid,text,uuid,bigint,text,jsonb,text)','execute');
 insert into tenants values(t);
 insert into roles values(t,t,'owner');
 insert into tenant_memberships values(actor,t,t,'active',false);
 insert into students values(s);
 insert into enrollments values(e,t,s,'private');
 insert into academy_workspaces values(t,'{}');
 insert into operational_calendar_series values(series,t,s,e,'UTC');
 insert into operational_calendar_occurrences values(o,t,series,'confirmed',start_time,null,30,'Main','Room','{}',start_time::date);
 set local role service_role;
 begin
   perform cancel_lesson_with_credit(t,s,'supabase',series,1,'Test',patch,'approved');
   assert false,'unauthorized';
 exception when raise_exception then assert sqlerrm='Calendar owner authorization required'; end;
 begin
   perform cancel_lesson_with_credit(t,actor,'supabase',series,1,'Test',patch,'stale');
   assert false,'stale approval';
 exception when raise_exception then assert sqlerrm='stale'; end;
 begin
   perform cancel_lesson_with_credit(t,actor,'supabase',series,1,'Test',patch||jsonb_build_object('wall_start',start_time+interval '1 day'),'approved');
   assert false,'changed time';
 exception when raise_exception then assert sqlerrm='Calendar preview changed; review again'; end;
 reset role;
 insert into operational_calendar_series_students values(t,series,gen_random_uuid(),gen_random_uuid(),current_date,null);
 begin
   perform cancel_lesson_with_credit(t,actor,'supabase',series,1,'Test',patch,'approved');
   assert false,'shared roster';
 exception when raise_exception then assert sqlerrm='Private cancellation only'; end;
 update operational_calendar_series_students set student_id=s,enrollment_id=e,left_on=start_time::date;
 begin
   perform cancel_lesson_with_credit(t,actor,'supabase',series,1,'Test',patch,'approved');
   assert false,'outside roster dates';
 exception when raise_exception then assert sqlerrm='Private cancellation only'; end;
 delete from operational_calendar_series_students;
 assert (select status='confirmed' from operational_calendar_occurrences);
 result:=cancel_lesson_with_credit(t,actor,'supabase',series,1,'Test',patch,'approved');
 assert result#>>'{makeup,policy_source}'='default' and result#>>'{makeup,owed}'='false';
 update operational_calendar_occurrences set status='confirmed';
 update academy_workspaces set state='{"setup":{"policies":[{"values":{"notice":"48","expiry":"6"}}]}}';
 result:=cancel_lesson_with_credit(t,actor,'supabase',series,1,'Test',patch,'approved');
 assert result#>>'{makeup,notice_hours}'='48' and result#>>'{makeup,owed}'='false';
 update operational_calendar_occurrences set status='confirmed';
 update academy_workspaces set state='{"setup":{"policies":[{"values":{"notice":"20","expiry":"0"}}]}}';
 set local role service_role;
 result:=cancel_lesson_with_credit(t,actor,'supabase',series,1,'Test',patch,'approved');
 reset role;
 assert result#>>'{makeup,owed}'='true';
 assert exists(select from makeup_credits where id=(result#>>'{makeup,credit_id}')::uuid and student_id=s
   and enrollment_id=e and source_occurrence_id=o and status='available' and expires_at is null);
 begin
   update operational_calendar_occurrences set status='confirmed';
   assert false,'reversal';
 exception when raise_exception then assert sqlerrm='Review existing makeup'; end;
 begin
   perform cancel_lesson_with_credit(t,actor,'supabase',series,1,'Test',patch,'approved');
   assert false,'duplicate';
 exception when raise_exception then assert sqlerrm='Calendar preview changed; review again'; end;
 assert (select count(*)=1 from makeup_credits);
end $$;
