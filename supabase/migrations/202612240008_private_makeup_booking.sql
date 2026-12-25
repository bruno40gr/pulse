-- Rehearsal only. No application grants. A future authenticated gateway must
-- derive the membership or holder person from the session, never from input.
begin;
create table public.private_makeup_actions (
  tenant_id uuid not null, request_id uuid not null, credit_id uuid not null,
  actor uuid not null, actor_kind text not null, account_id uuid not null,
  requested_start timestamp, cancel_target uuid, occurrence_id uuid not null,
  outcome text not null, reviewed jsonb not null, recorded_at timestamptz not null default clock_timestamp(),
  primary key(tenant_id,request_id),
  check ((requested_start is null) <> (cancel_target is null))
);
alter table public.private_makeup_actions enable row level security;
revoke all on public.private_makeup_actions from public,anon,authenticated,service_role;

create function public.change_private_makeup(
  p_tenant uuid,p_actor uuid,p_kind text,p_account uuid,p_credit uuid,p_request uuid,
  p_start timestamp,p_cancel uuid
) returns jsonb language plpgsql set search_path=pg_catalog,public as $$
declare
  k record; s record; original record; replacement record;
  prior public.private_makeup_actions; booking uuid; instant timestamptz;
  review jsonb; result text; policy jsonb; rules jsonb; decision text; timely boolean; moment timestamptz;
begin
  if p_request is null or (p_start is null)=(p_cancel is null) then
    raise exception 'Choose a booking or a cancellation'; end if;
  -- Serialize against ordinary schedule corrections as well as other bookings.
  lock table public.operational_calendar_series,public.operational_calendar_segments,
    public.operational_calendar_occurrences,public.operational_calendar_changes in share row exclusive mode;
  if p_kind='holder' then
    perform 1 from public.account_holders where tenant_id=p_tenant and account_id=p_account
      and person_id=p_actor for share;
    if not found then raise insufficient_privilege; end if;
  elsif p_kind in ('supabase','legacy') then
    perform public.operational_calendar_corrector(p_tenant,p_actor,p_kind);
    if not exists(select from public.tenant_memberships m join public.roles r on r.id=m.role_id and r.tenant_id=m.tenant_id
      where m.tenant_id=p_tenant and m.id=p_actor and r.key in ('owner','admin'))
      then raise insufficient_privilege; end if;
  else raise insufficient_privilege; end if;
  lock table public.operational_calendar_series_students,public.academy_workspaces in share mode;
  select c.* into strict k from public.makeup_credits c join public.students st
    on st.tenant_id=c.tenant_id and st.id=c.student_id and st.account_id=p_account
    where c.tenant_id=p_tenant and c.id=p_credit for update of c for share of st;
  select * into prior from public.private_makeup_actions where tenant_id=p_tenant and request_id=p_request;
  if found then
    if (prior.actor,prior.actor_kind,prior.account_id,prior.credit_id,prior.requested_start,prior.cancel_target)
      is distinct from (p_actor,p_kind,p_account,p_credit,p_start,p_cancel)
      then raise exception 'Conflicting booking retry' using errcode='PT409'; end if;
    return jsonb_build_object('occurrence',prior.occurrence_id,'outcome',prior.outcome,'review',prior.reviewed);
  end if;
  select * into strict s from public.operational_calendar_series
    where tenant_id=p_tenant and id=k.source_series_id and student_id=k.student_id and enrollment_id=k.enrollment_id;
  select * into strict original from public.operational_calendar_occurrences where tenant_id=p_tenant
    and id=k.source_occurrence_id and series_id=s.id and status='cancelled';
  if exists(select from public.operational_calendar_series_students m where m.tenant_id=p_tenant
    and m.series_id=s.id and (m.student_id,m.enrollment_id) is distinct from (k.student_id,k.enrollment_id))
    then raise exception 'Shared lesson requires seat review'; end if;
  select coalesce(state#>'{setup,policies,0,values}','{}') into strict rules
    from public.academy_workspaces where tenant_id=p_tenant;
  if p_kind='holder' and coalesce(rules->>(case when p_start is null then 'familyCancel' else 'familyMakeup' end),'on')<>'on'
    then raise insufficient_privilege; end if;
  moment:=clock_timestamp();
  if p_start is not null then
    perform 1 from public.enrollments e join public.operational_enrollment_lifecycles l
      on l.tenant_id=e.tenant_id and l.enrollment_id=e.id
      where e.tenant_id=p_tenant and e.id=k.enrollment_id and e.student_id=k.student_id
        and e.status='active' and e.service_type='private' and e.custom_fields->>'status'='active'
        and l.enrollment_sha256=encode(sha256(convert_to(to_jsonb(e)::text,'UTF8')),'hex')
        and l.timezone=s.timezone and l.holds is not null for share of e,l;
    if not found then raise exception 'Reviewed private enrollment required'; end if;
    instant:=public.operational_calendar_unique_instant(p_start,s.timezone);
    if p_kind='holder' and (rules->>'publicBooking'='no'
      or p_start::time<coalesce(nullif(rules->>'publicFrom',''),'09:00')::time
      or (p_start+original.duration_minutes*interval '1 minute')::date<>p_start::date
      or (p_start+original.duration_minutes*interval '1 minute')::time>coalesce(nullif(rules->>'publicTo',''),'21:00')::time)
      then raise exception 'Outside family booking hours'; end if;
    if exists(select from public.operational_enrollment_lifecycles l
      where l.tenant_id=p_tenant and l.enrollment_id=k.enrollment_id and (l.timezone<>s.timezone
        or p_start::date<l.starts_on or p_start::date>l.ends_on
        or l.holds && tsmultirange(tsrange(p_start,p_start+original.duration_minutes*interval '1 minute'))))
      then raise exception 'Subscription is on hold or outside service dates'; end if;
    if k.status<>'available' or k.booked_occurrence_id is not null or instant<=moment
      or k.expires_at<=moment or instant>=k.expires_at or p_start::date not between s.starts_on and s.through_date
      or p_start>=s.cancel_from or date_trunc('minute',p_start)<>p_start
      or exists(select from public.operational_calendar_occurrences where series_id=s.id and original_date=p_start::date)
      or (exists(select from public.operational_calendar_series_students where series_id=s.id)
        and not exists(select from public.operational_calendar_series_students where series_id=s.id and tenant_id=p_tenant
          and student_id=k.student_id and enrollment_id=k.enrollment_id and joined_on<=p_start::date
          and (left_on is null or left_on>p_start::date)))
      then raise exception 'Credit or date unavailable' using errcode='PT409'; end if;
    if exists(select from public.operational_calendar_occurrences o join public.operational_calendar_series_students m
        on m.series_id=o.series_id and m.tenant_id=o.tenant_id
      where o.tenant_id=p_tenant and o.status='confirmed' and m.student_id=k.student_id
        and m.joined_on<=o.original_date and (m.left_on is null or m.left_on>o.original_date)
        and tsrange(o.wall_start,o.wall_start+o.duration_minutes*interval '1 minute') &&
          tsrange(p_start,p_start+original.duration_minutes*interval '1 minute'))
      then raise exception 'Student already booked'; end if;
    insert into public.operational_calendar_occurrences(tenant_id,series_id,original_date,wall_start,
      duration_minutes,teacher_person_id,location,room,status,is_exception,source_evidence)
      values(p_tenant,s.id,p_start::date,p_start,original.duration_minutes,original.teacher_person_id,
        original.location,original.room,'confirmed',true,jsonb_build_object('makeup_credit',k.id))
      returning id into booking;
    perform public.validate_recurring_calendar_reservations(p_tenant,s.id);
    result:='booked';
  else
    select * into strict replacement from public.operational_calendar_occurrences
      where id=p_cancel and tenant_id=p_tenant and series_id=s.id and status='confirmed'
        and id=k.booked_occurrence_id and k.status='booked' and source_evidence->>'makeup_credit'=k.id::text;
    instant:=public.operational_calendar_unique_instant(replacement.wall_start,s.timezone);
    if instant<=moment then raise exception 'Lesson already started'; end if;
    policy:=public.school_makeup_policy(p_tenant);
    timely:=instant-moment>=make_interval(hours=>(policy->>'notice_hours')::int);
    decision:=coalesce(nullif(lower(rules->>(case when timely then 'timelyAction' else 'lateAction' end)),''),
      policy->>(case when timely then 'timely' else 'late' end));
    if decision in ('reschedule or issue a makeup','allow rescheduling or a makeup') then decision:='issue a makeup'; end if;
    if decision='forfeit lesson' then decision:='no makeup'; end if;
    if decision='issue a makeup' then
      result:=case when k.expires_at<=moment then 'expired' else 'available' end;
    elsif decision='no makeup' then result:='forfeited';
    else raise exception 'Review cancellation policy'; end if;
    booking:=replacement.id;
  end if;
  update public.makeup_credits set status=result,booked_occurrence_id=case when result='booked' then booking end
    where tenant_id=p_tenant and id=k.id;
  if p_cancel is not null then
    update public.operational_calendar_occurrences set status='cancelled' where id=booking;
  end if;
  update public.operational_calendar_series set revision=revision+1 where id=s.id;
  review:=jsonb_build_object('tenant',p_tenant,'account',p_account,'actor',p_actor,'kind',p_kind,
    'student',k.student_id,'credit',k.id,'request',p_request,'cancel',p_cancel,'outcome',result,
    'seriesRevision',s.revision,'timezone',s.timezone,'start',instant,'duration',original.duration_minutes,
    'teacher',original.teacher_person_id,'location',original.location,'room',original.room);
  insert into public.private_makeup_actions(tenant_id,request_id,credit_id,actor,actor_kind,account_id,
    requested_start,cancel_target,occurrence_id,outcome,reviewed)
    values(p_tenant,p_request,k.id,p_actor,p_kind,p_account,p_start,p_cancel,booking,result,review);
  return jsonb_build_object('occurrence',booking,'outcome',result,'review',review);
end $$;
revoke all on function public.change_private_makeup(uuid,uuid,text,uuid,uuid,uuid,timestamp,uuid)
  from public,anon,authenticated,service_role;

-- Run the actual writer inside a rollback boundary for a slot check. Confirm
-- repeats every check and rejects a changed time, resource or credit outcome.
create function public.review_private_makeup(
  p_tenant uuid,p_actor uuid,p_kind text,p_account uuid,p_credit uuid,p_request uuid,
  p_start timestamp,p_cancel uuid,p_review jsonb
) returns jsonb language plpgsql set search_path=pg_catalog,public set timezone='UTC' as $$
declare applied jsonb;
begin
  begin
    applied:=public.change_private_makeup(p_tenant,p_actor,p_kind,p_account,p_credit,p_request,p_start,p_cancel);
    if p_review is null then raise exception 'Rollback makeup preview' using errcode='P0M01'; end if;
    if applied->'review' is distinct from p_review then
      raise exception 'Review changed makeup' using errcode='PT409'; end if;
  exception when sqlstate 'P0M01' then
    if applied is null or p_review is not null then raise; end if;
    return applied->'review';
  end;
  return applied;
end $$;
revoke all on function public.review_private_makeup(uuid,uuid,text,uuid,uuid,uuid,timestamp,uuid,jsonb)
  from public,anon,authenticated,service_role;
commit;
