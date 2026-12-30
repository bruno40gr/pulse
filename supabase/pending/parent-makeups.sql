-- Contacts › ODE-120. Upgrade the existing gateway in place after parent-access.sql.
-- The parent source accepts only a verified login and no caller-supplied scope.
begin;
set local lock_timeout='5s';
do $$
declare installed text:=pg_get_functiondef('public.private_makeup_gateway(uuid,uuid,text,uuid,boolean,text,uuid,uuid,uuid,uuid,uuid,timestamp,uuid,jsonb)'::regprocedure);
begin
  if position('public.is_private_absence' in installed)=0 or position('parent_email_holder' in installed)>0 then
    raise exception 'Check attendance-aware makeup gateway before installing family access';
  end if;
end $$;
create or replace function public.private_makeup_gateway(
  p_tenant uuid,p_member uuid,p_source text,p_login uuid,p_self boolean,p_action text,
  p_account uuid,p_student uuid,p_enrollment uuid,p_credit uuid,p_request uuid,
  p_start timestamp,p_cancel uuid,p_review jsonb
) returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare
  family_account uuid; actor uuid; actor_kind text; target uuid; role_key text; result jsonb;
begin
  if p_self is null or p_source is null or p_source not in ('legacy','supabase','parent')
    or p_action is null or p_action not in ('list','week','preview','confirm') then raise insufficient_privilege; end if;
  if p_action in ('preview','confirm') then
    lock table public.operational_calendar_series,public.operational_calendar_segments,
      public.operational_calendar_occurrences,public.operational_calendar_changes in share row exclusive mode;
  end if;
  if p_source='parent' then
    if not p_self or p_member is not null then raise insufficient_privilege; end if;
    select g.person_id,g.account_id into actor,family_account
      from public.parent_portal_grants g
      join auth.users u on u.id=g.login_id and u.email_confirmed_at is not null and lower(btrim(u.email))=g.email
      join public.parent_email_holder(p_tenant,g.email) h on h.person_id=g.person_id and h.account_id=g.account_id
      join public.account_holders link on link.tenant_id=g.tenant_id and link.person_id=g.person_id and link.account_id=g.account_id
      where g.tenant_id=p_tenant and g.login_id=p_login and g.revoked_at is null
        and not exists(select from public.tenant_memberships m where m.auth_user_id=p_login)
        and not exists(select from public.membership_login_links l where l.auth_user_id=p_login)
      for share of g,link;
  else
    select m.person_id,r.key into actor,role_key from public.tenant_memberships m
      join public.roles r on r.id=m.role_id and r.tenant_id=m.tenant_id
      where m.tenant_id=p_tenant and m.id=p_member and (
        (p_source='supabase' and m.status='active' and p_login=m.auth_user_id)
        or (not p_self and p_source='legacy' and m.legacy_access_enabled and m.status in ('active','invited','unclaimed')))
      for share of m,r;
  end if;
  if not found or actor is null then raise insufficient_privilege; end if;
  if p_self then
    actor_kind:='holder';
    if p_account is not null or p_student is not null or p_enrollment is not null
      then raise insufficient_privilege; end if;
  else
    if role_key not in ('owner','admin') then raise insufficient_privilege; end if;
    perform public.operational_calendar_corrector(p_tenant,p_member,p_source);
    actor:=p_member; actor_kind:=p_source;
  end if;
  if p_action='list' then
    if not p_self and (p_account is null)=(p_enrollment is null) then raise insufficient_privilege; end if;
    select coalesce(jsonb_agg(jsonb_build_object(
      'credit',c.id,'studentId',st.id,'student',concat_ws(' ',p.first_name,p.last_name),'subject',e.instrument,
      'minutes',src.duration_minutes,
      'timezone',s.timezone,'missed',src.wall_start,'expires',c.expires_at,
      'booking',b.id,'scheduled',b.wall_start,'location',src.location)
      order by c.expires_at,c.id),'[]') into result
    from public.makeup_credits c
    join public.students st on st.tenant_id=c.tenant_id and st.id=c.student_id
    join public.people p on p.tenant_id=c.tenant_id and p.id=st.person_id
    join public.enrollments e on e.id=c.enrollment_id and e.tenant_id=c.tenant_id and e.student_id=st.id
    join public.operational_calendar_series s on s.id=c.source_series_id and s.tenant_id=c.tenant_id
      and s.enrollment_id=e.id and s.student_id=st.id
    join public.operational_calendar_occurrences src on src.tenant_id=c.tenant_id
      and src.series_id=s.id and src.id=c.source_occurrence_id and ((src.status='cancelled' and c.attendance_id is null)
        or (src.status='confirmed' and public.is_private_absence(p_tenant,c.student_id,src.id,c.attendance_id)))
    join public.people teacher on teacher.tenant_id=c.tenant_id and teacher.id=src.teacher_person_id
    left join public.operational_calendar_occurrences b on b.id=c.booked_occurrence_id and b.tenant_id=c.tenant_id
      and b.series_id=s.id and b.status='confirmed' and b.source_evidence->>'makeup_credit'=c.id::text
    where c.tenant_id=p_tenant and e.service_type='private' and
      ((c.status='available' and c.booked_occurrence_id is null and (c.expires_at is null or c.expires_at>now()))
        or (c.status='booked' and b.wall_start>now() at time zone s.timezone))
      and (family_account is null or st.account_id=family_account)
      and (p_account is null or st.account_id=p_account) and (p_student is null or st.id=p_student)
      and (p_enrollment is null or e.id=p_enrollment)
      and (not p_self or exists(select from public.account_holders h
        where h.tenant_id=p_tenant and h.account_id=st.account_id and h.person_id=actor));
    return jsonb_build_object('credits',result);
  end if;
  if (p_action<>'week' and (p_action='preview')<>(p_review is null)) or p_account is not null or p_student is not null
    or p_enrollment is not null then raise insufficient_privilege; end if;
  select st.account_id into target from public.makeup_credits c join public.students st
    on st.tenant_id=c.tenant_id and st.id=c.student_id
    where c.tenant_id=p_tenant and c.id=p_credit and (family_account is null or st.account_id=family_account) and (not p_self or exists(
      select from public.account_holders h where h.tenant_id=p_tenant and h.account_id=st.account_id and h.person_id=actor));
  if not found then raise insufficient_privilege; end if;
  if p_action='week' then
    if p_start is null or not isfinite(p_start) or p_start<>date_trunc('week',p_start)
      or p_cancel is not null or p_review is not null or p_request is not null then raise invalid_parameter_value; end if;
    -- Resolve each participant for the original class date. Never return the
    -- rest of a shared class or use an account supplied by the browser.
    with lessons as (
      select distinct o.id,st.id as student,p.first_name,e.instrument,o.wall_start,o.duration_minutes,
        exists(select from public.makeup_credits mc where mc.tenant_id=p_tenant and mc.student_id=st.id
          and mc.booked_occurrence_id=o.id and mc.status in ('booked','used')) as makeup
      from public.operational_calendar_occurrences o
      join public.operational_calendar_series s on s.tenant_id=o.tenant_id and s.id=o.series_id
      left join public.operational_calendar_series_students m on m.tenant_id=s.tenant_id and m.series_id=s.id
      join public.students st on st.tenant_id=s.tenant_id and st.id=coalesce(m.student_id,s.student_id) and st.account_id=target
      join public.people p on p.tenant_id=st.tenant_id and p.id=st.person_id
      join public.enrollments e on e.tenant_id=s.tenant_id and e.id=coalesce(m.enrollment_id,s.enrollment_id) and e.student_id=st.id
      where o.tenant_id=p_tenant and o.status='confirmed' and o.wall_start>=p_start and o.wall_start<p_start+interval '7 days'
        and (m.series_id is null or (m.joined_on<=o.original_date and (m.left_on is null or o.original_date<m.left_on)))
        and exists(select from public.makeup_credits c join public.students owner_student
          on owner_student.tenant_id=c.tenant_id and owner_student.id=c.student_id and owner_student.account_id=st.account_id
          where c.tenant_id=p_tenant and c.id=p_credit and c.status in ('available','booked')
          and (not p_self or exists(select from public.account_holders h where h.tenant_id=p_tenant
            and h.account_id=st.account_id and h.person_id=actor)))
    )
    select coalesce(jsonb_agg(jsonb_build_object('id',id,'studentId',student,'name',first_name,'subject',instrument,
      'start',to_char(wall_start,'YYYY-MM-DD"T"HH24:MI'),'minutes',duration_minutes,'makeup',makeup) order by wall_start,id),'[]')
    into result from lessons;
    return jsonb_build_object('lessons',result);
  end if;
  return public.review_private_makeup(p_tenant,actor,actor_kind,target,p_credit,p_request,p_start,p_cancel,p_review);
end $$;
revoke all on function public.private_makeup_gateway(uuid,uuid,text,uuid,boolean,text,uuid,uuid,uuid,uuid,uuid,timestamp,uuid,jsonb)
  from public,anon,authenticated;
grant execute on function public.private_makeup_gateway(uuid,uuid,text,uuid,boolean,text,uuid,uuid,uuid,uuid,uuid,timestamp,uuid,jsonb)
  to service_role;

commit;
