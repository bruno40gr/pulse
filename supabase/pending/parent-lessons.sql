-- Contacts › ODE-120. Only email-verified direct holders may change one private occurrence.
begin;
create table public.parent_lesson_changes (
  tenant_id uuid not null, occurrence_id uuid not null, holder_id uuid not null, account_id uuid not null,
  reviewed text not null, previous_start timestamp not null, new_start timestamp, credit_id uuid,
  changed_at timestamptz not null default clock_timestamp(), primary key(tenant_id,occurrence_id,reviewed)
);
alter table public.parent_lesson_changes enable row level security;
revoke all on public.parent_lesson_changes from public,anon,authenticated,service_role;

create function public.parent_lesson_options(p_tenant uuid,p_account uuid,p_lesson uuid)
returns jsonb language plpgsql stable set search_path=pg_catalog as $$
declare
  r record; rules jsonb; policy jsonb; notice int; moment timestamptz; timely boolean; decision text;
begin
  if p_account is null then return null; end if;
  select o.*,s.timezone,s.revision,s.enrollment_id,w.state#>'{setup,policies,0,values}' settings into r
    from public.operational_calendar_occurrences o
    join public.operational_calendar_series s on (s.tenant_id,s.id)=(o.tenant_id,o.series_id)
    join public.students st on st.tenant_id=s.tenant_id and st.id=s.student_id and st.account_id=p_account
    join public.enrollments e on (e.tenant_id,e.student_id,e.id)=(s.tenant_id,st.id,s.enrollment_id)
    join public.academy_workspaces w on w.tenant_id=o.tenant_id
    where o.id=p_lesson and o.tenant_id=p_tenant and o.status='confirmed'
      and e.service_type='private' and e.status='active' and e.custom_fields->>'status'='active'
      and not coalesce(o.source_evidence ? 'makeup_credit',false)
      and not exists(select from public.operational_calendar_series_students m where m.tenant_id=p_tenant and m.series_id=s.id
        and ((m.student_id,m.enrollment_id) is distinct from (st.id,e.id) or m.joined_on>o.original_date or m.left_on<=o.original_date))
      and not exists(select from public.makeup_credits c where c.tenant_id=p_tenant and o.id in (c.source_occurrence_id,c.booked_occurrence_id))
      and not exists(select from public.operational_lesson_attendance a where a.tenant_id=p_tenant and a.occurrence_id=o.id);
  if not found then return null; end if;
  rules:=coalesce(r.settings,'{}');
  policy:=public.school_makeup_policy(p_tenant);
  notice:=(policy->>'notice_hours')::int;
  moment:=public.operational_calendar_unique_instant(r.wall_start,r.timezone);
  if moment is null or moment<=clock_timestamp() or notice is null or notice not between 0 and 720 then return null; end if;
  timely:=moment>=clock_timestamp()+make_interval(hours=>notice);
  decision:=policy->>(case when timely then 'timely' else 'late' end);
  return jsonb_build_object('version',encode(sha256(convert_to(jsonb_build_array(p_account,r,policy,timely)::text,'UTF8')),'hex'),
    'cancel',coalesce(rules->>'familyCancel','on')='on' and decision in ('issue a makeup','no makeup'),
    'credit',decision='issue a makeup','notice',notice,'timely',timely,
    'move',coalesce(rules->>'familyReschedule','on')='on' and coalesce(rules->>'publicBooking','yes')<>'no'
      and exists(select from public.operational_enrollment_lifecycles l join public.enrollments e
        on e.tenant_id=l.tenant_id and e.id=l.enrollment_id
        join public.contact_billing_periods bp on bp.enrollment_id=l.enrollment_id
        where l.tenant_id=p_tenant and l.enrollment_id=r.enrollment_id and l.timezone=r.timezone and l.holds is not null
          and r.wall_start::date>=bp.service_start and r.wall_start::date<bp.service_end
          and l.enrollment_sha256=encode(sha256(convert_to(to_jsonb(e)::text,'UTF8')),'hex')));
end $$;
revoke all on function public.parent_lesson_options(uuid,uuid,uuid) from public,anon,authenticated,service_role;

create function public.change_parent_lesson(p_tenant uuid,p_login uuid,p_lesson uuid,p_version text,p_action text,p_start timestamp)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare
  holder uuid; account uuid; opts jsonb; o public.operational_calendar_occurrences; s public.operational_calendar_series;
  policy jsonb; rules jsonb; earned uuid; months integer; moment timestamptz; candidate timestamp; finish timestamp;
  slots jsonb:='[]'; period_id uuid;
begin
  if p_action is null or p_action not in ('times','move','cancel') or (p_action='cancel')<>(p_start is null)
    or (p_start is not null and (not isfinite(p_start) or date_trunc('minute',p_start)<>p_start))
    then raise invalid_parameter_value; end if;
  perform public.parent_login_schedule(p_tenant,p_login);
  lock table public.operational_calendar_series,public.operational_calendar_segments,
    public.operational_calendar_occurrences,public.operational_calendar_changes in share row exclusive mode;
  lock table public.operational_calendar_series_students,public.academy_workspaces,
    public.operational_lesson_attendance,public.makeup_credits in share mode;
  select g.person_id,g.account_id into strict holder,account from public.parent_portal_grants g
    join public.account_holders h on (h.tenant_id,h.account_id,h.person_id)=(g.tenant_id,g.account_id,g.person_id)
    join public.people p on p.id=g.person_id and p.tenant_id=g.tenant_id
    join public.students st on st.tenant_id=g.tenant_id and st.account_id=g.account_id
    join public.operational_calendar_series sr on sr.tenant_id=g.tenant_id and sr.student_id=st.id
    join public.enrollments e on e.tenant_id=g.tenant_id and e.id=sr.enrollment_id and e.student_id=st.id
    join public.operational_calendar_occurrences oc on oc.tenant_id=g.tenant_id and oc.series_id=sr.id
    where g.tenant_id=p_tenant and g.login_id=p_login and g.revoked_at is null and oc.id=p_lesson
    for share of g,h,p,st,e;
  perform public.parent_login_schedule(p_tenant,p_login);
  opts:=public.parent_lesson_options(p_tenant,account,p_lesson);
  if opts is null or p_version is distinct from opts->>'version' then raise exception 'Review again' using errcode='PT409'; end if;
  select * into strict o from public.operational_calendar_occurrences where tenant_id=p_tenant and id=p_lesson;
  select * into strict s from public.operational_calendar_series where tenant_id=p_tenant and id=o.series_id;
  moment:=clock_timestamp();
  if p_action='cancel' then
    if opts->>'cancel' is distinct from 'true' then raise insufficient_privilege; end if;
    policy:=public.school_makeup_policy(p_tenant);
    months:=(policy->>'expiry_months')::integer;
    if months is null or months<0 then raise invalid_parameter_value; end if;
    update public.operational_calendar_occurrences set status='cancelled',is_exception=true where tenant_id=p_tenant and id=o.id;
    if opts->>'credit'='true' then
      insert into public.makeup_credits(tenant_id,student_id,enrollment_id,source_occurrence_id,source_series_id,
        reason,policy_source,notice_hours,status,earned_at,expires_at)
      values(p_tenant,s.student_id,s.enrollment_id,o.id,s.id,'Parent cancellation',policy->>'source',(opts->>'notice')::int,
        'available',moment,case when months>0 then ((moment at time zone s.timezone)+make_interval(months=>months)) at time zone s.timezone end)
      returning id into earned;
    end if;
  else
    if opts->>'move' is distinct from 'true' or opts->>'timely' is distinct from 'true' then raise insufficient_privilege; end if;
    select state#>'{setup,policies,0,values}' into rules from public.academy_workspaces where tenant_id=p_tenant;
    select id into strict period_id from public.contact_billing_periods where enrollment_id=s.enrollment_id
      and o.wall_start::date>=service_start and o.wall_start::date<service_end for share;
    perform 1 from public.operational_enrollment_lifecycles l join public.enrollments e on e.tenant_id=l.tenant_id and e.id=l.enrollment_id
      where l.tenant_id=p_tenant and l.enrollment_id=s.enrollment_id and l.timezone=s.timezone
        and l.enrollment_sha256=encode(sha256(convert_to(to_jsonb(e)::text,'UTF8')),'hex')
        and l.holds is not null for share of l;
    if not found then raise insufficient_privilege; end if;
    for candidate in select generate_series(p_start,p_start+case when p_action='times' then interval '105 minutes' else interval '0' end,interval '15 minutes') loop
      begin
        finish:=candidate+make_interval(mins=>o.duration_minutes);
        if candidate=o.wall_start or candidate::date<>p_start::date or finish::date<>candidate::date
          or candidate::time<coalesce(nullif(rules->>'publicFrom',''),'09:00')::time
          or finish::time>coalesce(nullif(rules->>'publicTo',''),'21:00')::time
          or candidate::date not between s.starts_on and s.through_date or candidate>=s.cancel_from
          or public.operational_calendar_unique_instant(candidate,s.timezone)<=moment
          or not exists(select from public.contact_billing_periods where id=period_id and candidate::date>=service_start and candidate::date<service_end)
          or not exists(select from public.operational_enrollment_lifecycles l where l.tenant_id=p_tenant and l.enrollment_id=s.enrollment_id
            and candidate::date>=l.starts_on and (l.ends_on is null or candidate::date<=l.ends_on)
            and not (l.holds && tsmultirange(tsrange(candidate,finish))))
          or exists(select from public.operational_calendar_series_students m where m.tenant_id=p_tenant and m.series_id=s.id
            and (m.joined_on>candidate::date or m.left_on<=candidate::date))
          or exists(select from public.operational_calendar_occurrences other join public.operational_calendar_series_students m
            on m.tenant_id=other.tenant_id and m.series_id=other.series_id where other.tenant_id=p_tenant and other.id<>o.id
            and other.status='confirmed' and m.student_id=s.student_id and m.joined_on<=other.original_date
            and (m.left_on is null or m.left_on>other.original_date)
            and tsrange(other.wall_start,other.wall_start+make_interval(mins=>other.duration_minutes)) && tsrange(candidate,finish))
          then continue; end if;
        update public.operational_calendar_occurrences set wall_start=candidate,is_exception=true where tenant_id=p_tenant and id=o.id;
        perform public.validate_recurring_calendar_reservations(p_tenant,s.id);
        if p_action='times' then raise exception using errcode='P0L01'; end if;
        slots:=jsonb_build_array(candidate);
      exception when sqlstate 'P0L01' then slots:=slots||jsonb_build_array(to_char(candidate,'YYYY-MM-DD"T"HH24:MI'));
        when raise_exception or exclusion_violation then if p_action='move' then raise; end if;
      end;
    end loop;
    if p_action='times' then return jsonb_build_object('times',slots); end if;
    if slots='[]'::jsonb then raise exception 'Slot unavailable' using errcode='PT409'; end if;
  end if;
  update public.operational_calendar_series set revision=revision+1 where tenant_id=p_tenant and id=s.id;
  insert into public.parent_lesson_changes(tenant_id,occurrence_id,holder_id,account_id,reviewed,previous_start,new_start,credit_id)
    values(p_tenant,o.id,holder,account,p_version,o.wall_start,p_start,earned);
  return jsonb_build_object('action',p_action,'credit',earned is not null);
exception when no_data_found then raise insufficient_privilege;
end $$;
revoke all on function public.change_parent_lesson(uuid,uuid,uuid,text,text,timestamp) from public,anon,authenticated;
grant execute on function public.change_parent_lesson(uuid,uuid,uuid,text,text,timestamp) to service_role;
commit;
