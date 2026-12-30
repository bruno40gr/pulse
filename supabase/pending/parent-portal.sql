-- Contacts › ODE-120. Only the trusted route supplies a verified personal login.
begin;
set local lock_timeout='5s';
-- Private projection. A staff-linked holder can see all their linked accounts.
-- A family-only grant is restricted to the specific approved account.
create function public.parent_schedule_for_holder(p_tenant uuid,p_holder uuid,p_account uuid)
returns jsonb language plpgsql stable set search_path=pg_catalog as $$
declare result jsonb;
begin
  with holder as (
    select p.id person_id,concat_ws(' ',p.first_name,p.last_name) as name
    from public.people p where p.tenant_id=p_tenant and p.id=p_holder
      and exists(select from public.account_holders h where h.tenant_id=p_tenant and h.person_id=p.id
        and (p_account is null or h.account_id=p_account))
  ), children as (
    select st.id,p.first_name,concat_ws(' ',p.first_name,p.last_name) as name
    from public.students st
    join public.people p on p.tenant_id=st.tenant_id and p.id=st.person_id
    where st.tenant_id=p_tenant and exists (
      select from public.account_holders h join holder on h.person_id=holder.person_id
      where h.tenant_id=st.tenant_id and h.account_id=st.account_id and (p_account is null or st.account_id=p_account))
  ), upcoming as (
    select distinct o.id,c.id student,e.instrument,o.wall_start,s.timezone,o.duration_minutes,o.room,
      concat_ws(' ',teacher.first_name,teacher.last_name) teacher,
      exists(select from public.makeup_credits mc where mc.tenant_id=p_tenant and mc.student_id=c.id
        and mc.booked_occurrence_id=o.id and mc.status in ('booked','redeemed')) makeup
    from public.operational_calendar_occurrences o
    join public.operational_calendar_series s on s.tenant_id=o.tenant_id and s.id=o.series_id
    left join public.operational_calendar_series_students m on m.tenant_id=s.tenant_id and m.series_id=s.id
    join children c on c.id=coalesce(m.student_id,s.student_id)
    join public.enrollments e on e.tenant_id=s.tenant_id and e.id=coalesce(m.enrollment_id,s.enrollment_id) and e.student_id=c.id
    left join public.people teacher on teacher.tenant_id=s.tenant_id and teacher.id=o.teacher_person_id
    where o.tenant_id=p_tenant and o.status='confirmed'
      and o.wall_start >= (statement_timestamp() at time zone s.timezone)
      and (m.series_id is null or (m.joined_on<=o.original_date and (m.left_on is null or m.left_on>o.original_date)))
  )
  select jsonb_build_object('holderName',holder.name,
    'students',coalesce((select jsonb_agg(jsonb_build_object('id',id,'name',name,'firstName',first_name) order by name,id) from children),'[]'),
    'lessons',coalesce((select jsonb_agg(jsonb_build_object(
      'id',id,'studentId',student,'program',instrument,'date',to_char(wall_start,'YYYY-MM-DD'),
      'time',to_char(wall_start,'HH24:MI'),'timezone',timezone,'duration',duration_minutes,
      'teacher',teacher,'room',room,'makeup',makeup) order by wall_start at time zone timezone,id,student)
      from upcoming),'[]'))
    into result from holder;
  if result is null then raise insufficient_privilege; end if;
  return result;
end $$;
revoke all on function public.parent_schedule_for_holder(uuid,uuid,uuid) from public,anon,authenticated,service_role;

create function public.parent_portal_schedule(p_tenant uuid,p_member uuid,p_login uuid)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog as $$
declare holder uuid;
begin
  select m.person_id into holder from public.tenant_memberships m
    where m.tenant_id=p_tenant and m.id=p_member and m.auth_user_id=p_login and m.status='active';
  if holder is null then raise insufficient_privilege; end if;
  return public.parent_schedule_for_holder(p_tenant,holder,null);
end $$;
revoke all on function public.parent_portal_schedule(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.parent_portal_schedule(uuid,uuid,uuid) to service_role;
commit;
