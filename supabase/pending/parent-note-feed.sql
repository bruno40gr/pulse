-- Install after parent-portal.sql and parent-access.sql. Rehearse before activation.
begin;
set local lock_timeout='5s';
create table if not exists public.parent_note_reads (
  tenant_id uuid not null,
  account_id uuid not null,
  holder_id uuid not null,
  student_id uuid not null,
  note_id text not null,
  read_at timestamptz not null default clock_timestamp(),
  primary key(tenant_id,account_id,holder_id,student_id,note_id)
);
alter table public.parent_note_reads enable row level security;
revoke all on public.parent_note_reads from public,anon,authenticated,service_role;

create or replace function public.parent_schedule_for_holder(p_tenant uuid,p_holder uuid,p_account uuid)
returns jsonb language plpgsql stable set search_path=pg_catalog as $$
declare result jsonb;
begin
  with holder as (
    select p.id person_id,p.first_name,p.last_name,p.phone,p.email,p.date_of_birth,concat_ws(' ',p.first_name,p.last_name) as name
    from public.people p where p.tenant_id=p_tenant and p.id=p_holder
      and exists(select from public.account_holders h where h.tenant_id=p_tenant and h.person_id=p.id
        and (p_account is null or h.account_id=p_account))
  ), children as (
    select st.id,st.account_id,p.id person_id,p.first_name,p.last_name,p.phone,p.email,p.date_of_birth,p.student_notes_history,concat_ws(' ',p.first_name,p.last_name) as name
    from public.students st
    join public.people p on p.tenant_id=st.tenant_id and p.id=st.person_id
    where st.tenant_id=p_tenant and exists (
      select from public.account_holders h join holder on h.person_id=holder.person_id
      where h.tenant_id=st.tenant_id and h.account_id=st.account_id and (p_account is null or st.account_id=p_account))
  ), agreements as (
    select c.id student,t.enrollment_id,t.starts_on,t.cadence,t.rate_cents,t.basis,
      coalesce(nullif(btrim(e.instrument),''),nullif(btrim(e.plan_name),''),'Subscription') program,
      least(t.ends_before-1,case when pg_input_is_valid(e.custom_fields->>'ended_at','date')
        then (e.custom_fields->>'ended_at')::date end) last_day
    from children c join public.contact_billing_terms t
      on t.tenant_id=p_tenant and t.student_id=c.id and t.account_id=c.account_id
    join public.enrollments e on e.id=t.enrollment_id and e.student_id=c.id and e.tenant_id=p_tenant
    where e.status='active' and coalesce(lower(e.custom_fields->>'status'),'active')='active'
      and (e.custom_fields->>'ended_at' is null or pg_input_is_valid(e.custom_fields->>'ended_at','date'))
  ), upcoming as (
    select distinct o.id,c.id student,e.id enrollment,e.instrument,o.wall_start,s.timezone,o.duration_minutes,o.room,
      public.parent_lesson_options(p_tenant,p_account,o.id) as options,
      concat_ws(' ',teacher.first_name,teacher.last_name) teacher,
      exists(select from public.makeup_credits mc where mc.tenant_id=p_tenant and mc.student_id=c.id
        and mc.booked_occurrence_id=o.id and mc.status in ('booked','used')) makeup
    from public.operational_calendar_occurrences o
    join public.operational_calendar_series s on s.tenant_id=o.tenant_id and s.id=o.series_id
    left join public.operational_calendar_series_students m on m.tenant_id=s.tenant_id and m.series_id=s.id
    join children c on c.id=coalesce(m.student_id,s.student_id)
    join public.enrollments e on e.tenant_id=s.tenant_id and e.id=coalesce(m.enrollment_id,s.enrollment_id) and e.student_id=c.id
    left join public.people teacher on teacher.tenant_id=s.tenant_id and teacher.id=o.teacher_person_id
    where o.tenant_id=p_tenant and o.status='confirmed'
      and o.wall_start >= (statement_timestamp() at time zone s.timezone)
      and (m.series_id is null or (m.joined_on<=o.original_date and (m.left_on is null or m.left_on>o.original_date)))
  ), issued as (
    select c.*,coalesce(c.invoice_recipient,c.invoice_detail->'serviceRecipient') recipient,
      coalesce((select sum(x.cents) from public.contact_cash_allocations x
      where (x.tenant_id,x.account_id,x.charge_id)=(c.tenant_id,c.account_id,c.id)),0) paid
    from public.contact_charges c
    where c.tenant_id=p_tenant and c.issued_at is not null
      and (p_account is null or c.account_id=p_account)
      and exists(select from public.account_holders h where h.tenant_id=p_tenant and h.person_id=p_holder and h.account_id=c.account_id)
  )
  select jsonb_build_object('holderName',holder.name,'accountId',p_account,'today',current_date,
    'holder',jsonb_build_object('id',holder.person_id,'firstName',holder.first_name,'lastName',holder.last_name,
      'email',holder.email,'phone',holder.phone,'birthday',holder.date_of_birth),
    'subscriptions',coalesce((select jsonb_agg(jsonb_build_object('id',enrollment_id,'studentId',student,
      'program',program,'starts',starts_on,'ends',last_day,'cadence',cadence,'rate',rate_cents,
      'perLesson',basis='Per scheduled lesson') order by starts_on,enrollment_id)
      from agreements where last_day is null or last_day>=greatest(current_date,starts_on)),'[]'),
    'billingComplete',not exists(select from issued where recipient->>'id' is null),
    'invoices',coalesce((select jsonb_agg(jsonb_build_object('id',id,'accountId',account_id,'date',issued_at::date,'due',due,
      'description',description,'total',cents-credit,'paid',paid,'recipient',recipient->>'name',
      'lines',case when jsonb_typeof(invoice_detail->'lines')='array' then
        (select jsonb_agg(jsonb_build_object('description',line->>'description','rate',line->'rate',
          'quantity',line->'quantity') order by pos) from jsonb_array_elements(invoice_detail->'lines') with ordinality as l(line,pos)) end,
      'credit',credit) order by issued_at desc,id)
      from issued where recipient->>'id'=p_holder::text),'[]'),
    'credits',coalesce((select jsonb_agg(jsonb_build_object('id',mc.id,'studentId',c.id,'date',o.original_date,
      'program',e.instrument,'duration',o.duration_minutes,'expires',(mc.expires_at at time zone s.timezone)::date) order by mc.expires_at,mc.id)
      from public.makeup_credits mc join children c on c.id=mc.student_id
      join public.enrollments e on e.tenant_id=mc.tenant_id and e.id=mc.enrollment_id and e.student_id=c.id
      join public.operational_calendar_occurrences o on o.tenant_id=mc.tenant_id and o.id=mc.source_occurrence_id
      join public.operational_calendar_series s on s.tenant_id=o.tenant_id and o.series_id=s.id and s.id=mc.source_series_id
        and s.enrollment_id=e.id and s.student_id=c.id
      join public.people teacher on teacher.tenant_id=o.tenant_id and teacher.id=o.teacher_person_id
      where ((o.status='cancelled' and mc.attendance_id is null)
        or (o.status='confirmed' and public.is_private_absence(p_tenant,mc.student_id,o.id,mc.attendance_id)))
        and e.service_type='private' and mc.tenant_id=p_tenant and mc.status='available' and mc.booked_occurrence_id is null
        and (mc.expires_at is null or mc.expires_at>statement_timestamp())),'[]'),
    'students',coalesce((select jsonb_agg(jsonb_build_object('id',id,'name',name,'firstName',first_name,'lastName',last_name,
      'self',person_id=p_holder,'canEdit',public.parent_can_edit_child(p_tenant,p_account,id),'email',email,'phone',phone,'birthday',date_of_birth,
      'notes',coalesce((select jsonb_agg(jsonb_build_object('id',n->>'id','text',n->>'text',
        'timestamp',n->>'timestamp','actor_name',n->>'actor_name','audience','family','edited_at',n->>'edited_at',
        'actor_id',case when n ? 'parent_login' and n->>'actor_id'=p_holder::text then p_holder end,
        'links',n->'links','reply_to',n->>'reply_to','from_family',n ? 'parent_login',
        'program',n->>'program',
        'read_at',(select r.read_at from public.parent_note_reads r
          where r.tenant_id=p_tenant and r.holder_id=p_holder and r.account_id=children.account_id
            and r.student_id=children.id and r.note_id=n->>'id')))
        from jsonb_array_elements(case when jsonb_typeof(student_notes_history)='array' then student_notes_history else '[]' end) n
        where n->>'audience'='family' and n->>'text' is not null
          and (n->>'family_account_id' is null or n->>'family_account_id'=children.account_id::text)),'[]')) order by name,id) from children),'[]'),
    'lessons',coalesce((select jsonb_agg(jsonb_build_object(
      'id',id,'studentId',student,'enrollmentId',enrollment,'program',instrument,'date',to_char(wall_start,'YYYY-MM-DD'),
      'time',to_char(wall_start,'HH24:MI'),'timezone',timezone,'duration',duration_minutes,
      'teacher',teacher,'options',options,'room',room,'makeup',makeup) order by wall_start at time zone timezone,id,student)
      from upcoming),'[]'))
    into result from holder;
  if result is null then raise insufficient_privilege; end if;
  return result;
end $$;
revoke all on function public.parent_schedule_for_holder(uuid,uuid,uuid) from public,anon,authenticated,service_role;

create or replace function public.save_parent_note(p_tenant uuid,p_login uuid,p_student uuid,p_note uuid,p_text text,p_links jsonb,p_reply_to uuid)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare
  person uuid; holder uuid; account uuid; author text; history jsonb; entry jsonb; pos int;
begin
  if nullif(btrim(p_text),'') is null or length(p_text)>5000 or jsonb_typeof(p_links) is distinct from 'array'
    or jsonb_array_length(p_links)>8 then raise invalid_parameter_value; end if;
  select child.id,g.person_id,g.account_id,concat_ws(' ',parent.first_name,parent.last_name),coalesce(child.student_notes_history,'[]')
    into person,holder,account,author,history
    from public.parent_portal_grants g
    join public.people parent on parent.tenant_id=g.tenant_id and parent.id=g.person_id
    join public.account_holders h on h.tenant_id=g.tenant_id and h.account_id=g.account_id and h.person_id=g.person_id
    join public.students st on st.tenant_id=g.tenant_id and st.account_id=g.account_id and st.id=p_student
    join public.people child on child.tenant_id=st.tenant_id and child.id=st.person_id
    where g.tenant_id=p_tenant and g.login_id=p_login and g.revoked_at is null
    for share of g,h,st,parent for update of child;
  if not found or jsonb_typeof(history)<>'array' then raise insufficient_privilege; end if;
  perform public.parent_login_schedule(p_tenant,p_login);
  if p_reply_to is not null and (p_note is not null or not exists (
    select from jsonb_array_elements(history) n
      where n->>'id'=p_reply_to::text and n->>'audience'='family' and n->>'reply_to' is null
        and (n->>'family_account_id' is null or n->>'family_account_id'=account::text)
  )) then raise insufficient_privilege; end if;
  if p_note is null then
    entry:=jsonb_build_object('id',gen_random_uuid(),'text',btrim(p_text),'actor_name',author,'actor_id',holder,
      'parent_login',p_login,'family_account_id',account,'timestamp',clock_timestamp(),'audience','family','links',p_links);
    if p_reply_to is not null then entry:=entry||jsonb_build_object('reply_to',p_reply_to); end if;
    history:=jsonb_build_array(entry)||history;
  else
    select (n-1)::int,value into pos,entry from jsonb_array_elements(history) with ordinality as notes(value,n)
      where value->>'id'=p_note::text and value->>'actor_id'=holder::text and value->>'parent_login'=p_login::text
        and value->>'audience'='family'
        and (value->>'family_account_id' is null or value->>'family_account_id'=account::text);
    if not found then raise insufficient_privilege; end if;
    entry:=entry||jsonb_build_object('text',btrim(p_text),'edited_at',clock_timestamp());
    history:=jsonb_set(history,array[pos::text],entry);
  end if;
  update public.people set student_notes_history=history,updated_at=greatest(clock_timestamp(),updated_at+interval '1 millisecond')
    where tenant_id=p_tenant and id=person;
  return (entry-'parent_login'-'family_account_id')||jsonb_build_object('from_family',true);
end $$;
revoke all on function public.save_parent_note(uuid,uuid,uuid,uuid,text,jsonb,uuid) from public,anon,authenticated;
grant execute on function public.save_parent_note(uuid,uuid,uuid,uuid,text,jsonb,uuid) to service_role;

create or replace function public.save_parent_note(p_tenant uuid,p_login uuid,p_student uuid,p_note uuid,p_text text,p_links jsonb)
returns jsonb language sql security definer set search_path=pg_catalog as $$
  select public.save_parent_note(p_tenant,p_login,p_student,p_note,p_text,p_links,null::uuid)
$$;
revoke all on function public.save_parent_note(uuid,uuid,uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.save_parent_note(uuid,uuid,uuid,uuid,text,jsonb) to service_role;

create or replace function public.mark_parent_note_read(p_tenant uuid,p_login uuid,p_student uuid,p_note uuid)
returns timestamptz language plpgsql security definer set search_path=pg_catalog as $$
declare holder uuid; account uuid; receipt timestamptz;
begin
  -- Resolve and verify the grant again, including the student's direct household.
  perform public.parent_login_schedule(p_tenant,p_login);
  select g.person_id,g.account_id into holder,account
    from public.parent_portal_grants g
    join public.account_holders h on (h.tenant_id,h.account_id,h.person_id)=(g.tenant_id,g.account_id,g.person_id)
    join public.students st on st.tenant_id=g.tenant_id and st.account_id=g.account_id and st.id=p_student
    join public.people child on child.tenant_id=st.tenant_id and child.id=st.person_id
    where g.tenant_id=p_tenant and g.login_id=p_login and g.revoked_at is null
    and exists(select from jsonb_array_elements(case when jsonb_typeof(child.student_notes_history)='array'
      then child.student_notes_history else '[]' end) n
      where n->>'id'=p_note::text and n->>'audience'='family'
        and (n->>'family_account_id' is null or n->>'family_account_id'=g.account_id::text))
    for share of g,h,st,child;
  if not found then raise insufficient_privilege; end if;
  insert into public.parent_note_reads(tenant_id,account_id,holder_id,student_id,note_id)
    values(p_tenant,account,holder,p_student,p_note::text)
    on conflict(tenant_id,account_id,holder_id,student_id,note_id)
    do update set read_at=public.parent_note_reads.read_at returning read_at into receipt;
  return receipt;
end $$;
revoke all on function public.mark_parent_note_read(uuid,uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.mark_parent_note_read(uuid,uuid,uuid,uuid) to service_role;
commit;
