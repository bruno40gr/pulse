-- Run only in a disposable database with synthetic identity and workspace fixtures.
begin;
do $$
declare
 t uuid:=gen_random_uuid(); a uuid:=gen_random_uuid(); r uuid:=gen_random_uuid(); customer uuid:=gen_random_uuid();
 before_save jsonb:='{"setup":{},"snapshot":{"data":{"calendarBookings":[]}}}';
 proposed jsonb:='{"setup":{},"snapshot":{"data":{"calendarBookings":[{"id":"b","date":"2027-01-05","duration":60,"kind":"studio","repeat":"once","status":"Scheduled"}]}}}';
 charge jsonb:=jsonb_build_object('booking','b','account',customer,'description','Studio','service','studio','cents',8550,'due','2027-01-05');
begin
 insert into public.roles(id,tenant_id,key) values(r,t,'owner');
 insert into public.tenant_memberships(id,tenant_id,role_id,status) values(a,t,r,'active');
 insert into public.accounts(id,tenant_id,name) values(customer,t,'Example');
 insert into public.academy_workspaces(tenant_id,revision,state) values(t,1,before_save);
 begin
  perform public.save_invoiced_booking(t,a,'supabase',1,proposed,charge||jsonb_build_object('account',gen_random_uuid()));
  raise exception 'unknown account accepted';
 exception when no_data_found then null; end;
 assert (select revision=1 from public.academy_workspaces where tenant_id=t);
 perform public.save_invoiced_booking(t,a,'supabase',1,proposed,charge);
 assert (public.save_invoiced_booking(t,a,'supabase',1,proposed,charge)->>'conflict')::boolean;
 begin
  perform public.save_invoiced_booking(t,a,'supabase',2,proposed,charge);
  raise exception 'duplicate accepted';
 exception when sqlstate 'PT409' then null; end;
 assert (select count(*)=1 from public.contact_charges where account_id=customer and issued_at is not null and student_id is null and cents=8550);
 assert (select count(*)=1 from public.booking_invoices where tenant_id=t);
 begin
  update public.academy_workspaces set state=before_save where tenant_id=t;
  raise exception 'invoiced booking disappeared';
 exception when sqlstate 'PT409' then null; end;
 begin
  update public.academy_workspaces set state=jsonb_set(proposed,'{snapshot,data,calendarBookings,0,status}','"Cancelled"') where tenant_id=t;
  raise exception 'silent cancellation accepted';
 exception when sqlstate 'PT409' then null; end;
 update public.academy_workspaces set state=jsonb_set(proposed,'{snapshot,data,calendarBookings,0,time}','"15:00"') where tenant_id=t;
 assert (select count(*)=1 from public.contact_charges where account_id=customer);
 assert public.booking_invoice_review(t,'b',a,'supabase')='{"linked":true,"cancellation":{"action":"review"},"amount":8550,"paid":0}'::jsonb;
 assert public.booking_invoice_review(t,'unknown',a,'supabase')='{"linked":false}'::jsonb;
 assert not has_function_privilege('authenticated','public.booking_invoice_review(uuid,text,uuid,text)','EXECUTE');
 begin
   perform public.booking_invoice_review(gen_random_uuid(),'b',a,'supabase');
   raise exception 'wrong school accepted';
 exception when insufficient_privilege then null; end;
 perform public.contact_billing(t,customer,a,jsonb_build_object('kind','cash','id',gen_random_uuid(),'expected',8550,'cents',2500));
 assert public.booking_invoice_review(t,'b',a,'supabase')='{"linked":true,"cancellation":{"action":"review"},"amount":8550,"paid":2500}'::jsonb;
 perform public.contact_billing(t,customer,a,jsonb_build_object('kind','cash','id',gen_random_uuid(),'expected',6050,'cents',6050));
 assert public.booking_invoice_review(t,'b',a,'supabase')='{"linked":true,"cancellation":{"action":"review"},"amount":8550,"paid":8550}'::jsonb;
 -- Check the live read path against the server clock, separately from deterministic notice tests.
 update public.academy_workspaces set state=jsonb_set(state,'{setup}',
   '{"school":[{"values":{"timezone":"America/Los_Angeles"}}],"services":[{"id":"studio","values":{
    "cancellationNoticeHours":"24","cancellationTimelyAction":"waive","cancellationLateAction":"waive","cancellationPaidAction":"credit"}}]}'::jsonb)
 where tenant_id=t;
 assert public.booking_invoice_review(t,'b',a,'supabase')#>>'{cancellation,action}'=
   (case when statement_timestamp()<'2027-01-05 23:00Z' then 'waive' else 'review' end);
 -- A custom service must match its invoice. An invalid pairing rolls the workspace back.
 select jsonb_insert(state,'{snapshot,data,calendarBookings,1}',
   '{"id":"custom","serviceId":"guitar","kind":"service","date":"2027-01-05","time":"09:00","repeat":"once","status":"Scheduled","duration":45}')
 into proposed from public.academy_workspaces where tenant_id=t;
 charge:=charge||'{"booking":"custom","service":"pa","description":"Guitar setup","cents":4500}'::jsonb;
 begin
   perform public.save_invoiced_booking(t,a,'supabase',2,proposed,charge);
   raise exception 'mismatched service accepted' using errcode='XX000';
 exception when raise_exception then assert sqlerrm='invalid booking'; end;
 assert (select revision=2 from public.academy_workspaces where tenant_id=t);
 perform public.save_invoiced_booking(t,a,'supabase',2,proposed,charge||'{"service":"guitar"}'::jsonb);
 assert public.booking_invoice_review(t,'custom',a,'supabase')->>'amount'='4500';
 assert (select count(*)=1 from public.booking_invoices where tenant_id=t and service_id='guitar');
 update public.roles set key='admin' where id=r;
 assert public.booking_invoice_review(t,'b',a,'supabase')='{"linked":true}'::jsonb;
end $$;
do $$
declare
  fixture jsonb:='{"setup":{"school":[{"values":{"timezone":"America/Los_Angeles"}}],"services":[{"id":"guitar","values":{"name":"Guitar setup",
    "cancellationNoticeHours":"24","cancellationTimelyAction":"waive","cancellationLateAction":"retain","cancellationPaidAction":"credit"}},{"id":"pa","values":{"name":"PA rental",
    "cancellationNoticeHours":"12","cancellationTimelyAction":"waive","cancellationLateAction":"review","cancellationPaidAction":"refund"}}]},
    "snapshot":{"data":{"calendarBookings":[
       {"id":"s","date":"2027-03-14","time":"10:00","kind":"custom","repeat":"once","status":"Scheduled"},
       {"id":"r","date":"2027-03-14","time":"10:00","kind":"custom","repeat":"once","status":"Scheduled"}]}}}';
  cutoff timestamptz:='2027-03-13 17:00Z';
  later timestamptz:=cutoff+interval '1 second';
  review jsonb:='{"action":"review"}';
begin
  assert public.booking_cancellation_preview(fixture,'s','missing',8550,0,cutoff)=review;
  assert public.booking_cancellation_preview(fixture,'s','guitar',8550,0,cutoff)=
    '{"action":"waive","timely":true,"waive":8550,"refund":0,"credit":0}'::jsonb;
  assert public.booking_cancellation_preview(fixture,'s','guitar',8550,2500,cutoff)=
    '{"action":"waive","timely":true,"waive":6050,"refund":0,"credit":2500}'::jsonb;
  assert public.booking_cancellation_preview(fixture,'s','guitar',8550,2500,later)=
    '{"action":"retain","timely":false,"due":6050}'::jsonb;
  assert public.booking_cancellation_preview(fixture,'r','pa',8550,8550,later)=
    '{"action":"waive","timely":true,"waive":0,"refund":8550,"credit":0}'::jsonb;
  assert public.booking_cancellation_preview(fixture,'r','pa',8550,0,later+interval '12 hours')=review;
  assert public.booking_cancellation_preview(fixture,'s','guitar',8550,0,cutoff+interval '24 hours')=review;
  assert public.booking_cancellation_preview(fixture,'s','guitar',8550,9000,cutoff)=review;
  assert public.booking_cancellation_preview(fixture#-'{setup,services,0,values,cancellationPaidAction}','s','guitar',8550,2500,cutoff)=review;
  assert public.booking_cancellation_preview(fixture#-'{setup,school}','s','guitar',8550,0,cutoff)=review;
  assert public.booking_cancellation_preview(jsonb_set(fixture,'{snapshot,data,calendarBookings,0,time}','"02:30"'),'s','guitar',8550,0,cutoff)=review;
  assert not has_function_privilege('authenticated','public.booking_cancellation_preview(jsonb,text,text,bigint,bigint,timestamptz)','EXECUTE');
end $$;
rollback;
