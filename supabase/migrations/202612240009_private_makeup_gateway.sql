-- Prepared separately from the private writer. Only the application server
-- may submit a verified membership. Browser roles have no execution grant.
begin;
create function public.private_makeup_gateway(
  p_tenant uuid,p_member uuid,p_source text,p_login uuid,p_self boolean,p_action text,
  p_account uuid,p_student uuid,p_enrollment uuid,p_credit uuid,p_request uuid,
  p_start timestamp,p_cancel uuid,p_review jsonb
) returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare
  actor uuid; actor_kind text; target uuid; role_key text; result jsonb;
begin
  if p_self is null or p_source is null or p_source not in ('legacy','supabase')
    or p_action is null or p_action not in ('list','preview','confirm') then raise insufficient_privilege; end if;
  if p_action<>'list' then
    lock table public.operational_calendar_series,public.operational_calendar_segments,
      public.operational_calendar_occurrences,public.operational_calendar_changes in share row exclusive mode;
  end if;
  select m.person_id,r.key into actor,role_key from public.tenant_memberships m
    join public.roles r on r.id=m.role_id and r.tenant_id=m.tenant_id
    where m.tenant_id=p_tenant and m.id=p_member and (
      (p_source='supabase' and m.status='active' and p_login=m.auth_user_id)
      or (not p_self and p_source='legacy' and m.legacy_access_enabled and m.status in ('active','invited','unclaimed')))
    for share of m,r;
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
      'credit',c.id,'student',concat_ws(' ',p.first_name,p.last_name),'subject',e.instrument,
      'teacher',concat_ws(' ',teacher.first_name,teacher.last_name),'minutes',src.duration_minutes,
      'timezone',s.timezone,'missed',src.wall_start,'expires',c.expires_at,
      'booking',b.id,'scheduled',b.wall_start,'room',src.room,'location',src.location)
      order by c.expires_at,c.id),'[]') into result
    from public.makeup_credits c
    join public.students st on st.tenant_id=c.tenant_id and st.id=c.student_id
    join public.people p on p.tenant_id=c.tenant_id and p.id=st.person_id
    join public.enrollments e on e.id=c.enrollment_id and e.tenant_id=c.tenant_id and e.student_id=st.id
    join public.operational_calendar_series s on s.id=c.source_series_id and s.tenant_id=c.tenant_id
      and s.enrollment_id=e.id and s.student_id=st.id
    join public.operational_calendar_occurrences src on src.tenant_id=c.tenant_id
      and src.series_id=s.id and src.id=c.source_occurrence_id and src.status='cancelled'
    join public.people teacher on teacher.tenant_id=c.tenant_id and teacher.id=src.teacher_person_id
    left join public.operational_calendar_occurrences b on b.id=c.booked_occurrence_id and b.tenant_id=c.tenant_id
      and b.series_id=s.id and b.status='confirmed' and b.source_evidence->>'makeup_credit'=c.id::text
    where c.tenant_id=p_tenant and e.service_type='private' and
      ((c.status='available' and c.booked_occurrence_id is null and (c.expires_at is null or c.expires_at>now()))
        or (c.status='booked' and b.wall_start>now() at time zone s.timezone))
      and (p_account is null or st.account_id=p_account) and (p_student is null or st.id=p_student)
      and (p_enrollment is null or e.id=p_enrollment)
      and (not p_self or exists(select from public.account_holders h
        where h.tenant_id=p_tenant and h.account_id=st.account_id and h.person_id=actor));
    return jsonb_build_object('credits',result);
  end if;
  if (p_action='preview')<>(p_review is null) or p_account is not null or p_student is not null
    or p_enrollment is not null then raise insufficient_privilege; end if;
  select st.account_id into target from public.makeup_credits c join public.students st
    on st.tenant_id=c.tenant_id and st.id=c.student_id
    where c.tenant_id=p_tenant and c.id=p_credit and (not p_self or exists(
      select from public.account_holders h where h.tenant_id=p_tenant and h.account_id=st.account_id and h.person_id=actor));
  if not found then raise insufficient_privilege; end if;
  return public.review_private_makeup(p_tenant,actor,actor_kind,target,p_credit,p_request,p_start,p_cancel,p_review);
end $$;
revoke all on function public.private_makeup_gateway(uuid,uuid,text,uuid,boolean,text,uuid,uuid,uuid,uuid,uuid,timestamp,uuid,jsonb)
  from public,anon,authenticated;
grant execute on function public.private_makeup_gateway(uuid,uuid,text,uuid,boolean,text,uuid,uuid,uuid,uuid,uuid,timestamp,uuid,jsonb)
  to service_role;

-- Ordinary calendar corrections must never cancel a replacement and mint a
-- second credit. Only a cancellation which clears its link can commit.
create function public.protect_private_makeup() returns trigger language plpgsql
  security definer set search_path=pg_catalog as $$
begin
  if old.source_evidence ? 'makeup_credit' then
    if tg_op='DELETE' or old.status<>'confirmed' or new.status<>'cancelled'
      or (to_jsonb(new)-'status')<>(to_jsonb(old)-'status')
      or exists(select from public.makeup_credits c where c.tenant_id=old.tenant_id and c.booked_occurrence_id=old.id)
      then raise exception 'Use Makeups to change this booking' using errcode='PT409'; end if;
  end if;
  if tg_op='DELETE' then return old; end if;
  return new;
end $$;
revoke all on function public.protect_private_makeup() from public,anon,authenticated,service_role;
create trigger protect_private_makeup before update or delete on public.operational_calendar_occurrences
  for each row when (old.source_evidence ? 'makeup_credit') execute function public.protect_private_makeup();
commit;
