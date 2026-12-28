-- Use a second pair of replacement drafts for the untouched student.
create table competing_drafts(t uuid,a uuid,period uuid,first_id uuid,second_id uuid);
do $$
declare
  t uuid:=(select (doc#>>'{summary,tenant}')::uuid from reviewed_batch);
  a uuid:=(select (doc#>>'{summary,account}')::uuid from reviewed_batch);
  r record;
  first_id uuid:=gen_random_uuid();
  second_id uuid:=gen_random_uuid();
begin
  select c.id,c.student_id,l.period_id into strict r
    from contact_charges c join contact_tuition_lines l on l.invoice_id=c.id
    where c.tenant_id=t and c.account_id=a and c.issued_at is not null
      and not exists(select from contact_cash_allocations where charge_id=c.id);
  perform void_contact_tuition(t,a,t,r.id,'Correct due date');
  perform create_contact_tuition(t,a,t,r.student_id,first_id,array[r.period_id],'2027-01-10',true);
  -- Seed a legacy conflict to exercise the separate issue-time protection.
  alter table contact_tuition_lines disable trigger one_tuition_draft;
  perform create_contact_tuition(t,a,t,r.student_id,second_id,array[r.period_id],'2027-01-10',true);
  alter table contact_tuition_lines enable trigger one_tuition_draft;
  assert contact_invoice_workspace(t,a,t,null)->'charges' @> jsonb_build_array(
    jsonb_build_object('id',first_id,'tuitionConflicts',jsonb_build_array(
      jsonb_build_object('invoice',second_id,'line',0,'draft',true))));
  insert into competing_drafts values(t,a,r.period_id,first_id,second_id);
end $$;
