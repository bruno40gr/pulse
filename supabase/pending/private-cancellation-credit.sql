-- Scheduling › ODE-35. Standalone candidate for missing or original invoker RPC.
begin;
set local lock_timeout='5s';
do $$
declare existing regprocedure:=to_regprocedure('public.cancel_lesson_with_credit(uuid,uuid,text,uuid,bigint,text,jsonb,text)');
begin
  if exists(select from pg_proc where pronamespace='public'::regnamespace and proname='cancel_lesson_with_credit'
    and (oid is distinct from existing::oid or prosecdef or position('ON CONFLICT DO NOTHING' in upper(prosrc))=0))
    then raise exception 'Review existing cancellation implementation'; end if;
  if to_regprocedure('public.operational_calendar_gateway(uuid,uuid,text,text,uuid,bigint,text,text,jsonb,text)') is null
    or to_regprocedure('public.school_makeup_policy(uuid)') is null
    or to_regprocedure('public.operational_calendar_unique_instant(timestamp,text)') is null
    then raise exception 'Calendar or policy prerequisite missing'; end if;
end $$;

create or replace function public.cancel_lesson_with_credit(
  p_tenant uuid,p_actor uuid,p_auth_source text,p_series uuid,p_revision bigint,
  p_reason text,p_patch jsonb,p_preview_fingerprint text
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  original public.operational_calendar_occurrences;
  series_row public.operational_calendar_series;
  applied jsonb;
  policy jsonb;
  notice integer;
  months integer;
  outcome text;
  ahead numeric;
  credit uuid;
  moment timestamptz:=statement_timestamp();
begin
  if p_patch->>'status' is distinct from 'cancelled' then raise exception 'Private cancellation only'; end if;
  -- Snapshot only. The gateway owns authorization, locking, revision and preview checks.
  select * into original from public.operational_calendar_occurrences
    where tenant_id=p_tenant and series_id=p_series and id=(p_patch->>'occurrence_id')::uuid;
  applied:=public.operational_calendar_gateway(p_tenant,p_actor,p_auth_source,'apply',
    p_series,p_revision,p_reason,'occurrence',p_patch,p_preview_fingerprint);
  if applied is null or original.status is distinct from 'confirmed' or not exists(
    select from public.operational_calendar_occurrences o
    where (o.tenant_id,o.series_id,o.id)=(p_tenant,p_series,original.id) and o.status='cancelled'
    and (o.wall_start,o.teacher_person_id,o.duration_minutes,o.location,o.room)
      is not distinct from (original.wall_start,original.teacher_person_id,original.duration_minutes,original.location,original.room))
    then raise exception 'Calendar preview changed; review again'; end if;
  select s.* into series_row from public.operational_calendar_series s
    join public.enrollments e on (e.tenant_id,e.student_id,e.id)=(s.tenant_id,s.student_id,s.enrollment_id)
    where s.tenant_id=p_tenant and s.id=p_series and e.service_type='private' for share of e;
  if not found or original.source_evidence ? 'makeup_credit' or exists(
    select from public.operational_calendar_series_students m where m.tenant_id=p_tenant and m.series_id=p_series
      and ((m.student_id,m.enrollment_id) is distinct from (series_row.student_id,series_row.enrollment_id) or m.joined_on>original.original_date or m.left_on<=original.original_date))
    then raise exception 'Private cancellation only'; end if;
  if exists(select from public.makeup_credits where tenant_id=p_tenant and
      (source_occurrence_id=original.id or booked_occurrence_id=original.id))
    then raise exception 'Review existing makeup'; end if;

  policy:=public.school_makeup_policy(p_tenant);
  notice:=(policy->>'notice_hours')::integer;
  months:=(policy->>'expiry_months')::integer;
  ahead:=extract(epoch from (public.operational_calendar_unique_instant(original.wall_start,series_row.timezone)-moment))/3600;
  outcome:=case when ahead>=notice then policy->>'timely' else policy->>'late' end;
  if ahead is null or notice is null or notice not between 0 and 720 or months is null or months<0
    or outcome is null or outcome not in ('issue a makeup','no makeup')
    then raise exception 'Review makeup policy'; end if;
  if outcome='issue a makeup' then
    insert into public.makeup_credits(tenant_id,student_id,enrollment_id,source_occurrence_id,source_series_id,
      reason,policy_source,notice_hours,status,earned_at,expires_at)
    values(p_tenant,series_row.student_id,series_row.enrollment_id,original.id,p_series,
      btrim(p_reason),policy->>'source',notice,'available',moment,
      case when months>0 then ((moment at time zone series_row.timezone)+make_interval(months=>months))
        at time zone series_row.timezone end)
    returning id into credit;
  end if;
  return jsonb_build_object('result',applied,'makeup',jsonb_build_object('owed',credit is not null,
    'outcome',outcome,'notice_hours',notice,'hours_ahead',round(ahead,2),
    'policy_source',policy->>'source','expiry_months',months,'credit_id',credit));
end $$;
revoke all on function public.cancel_lesson_with_credit(uuid,uuid,text,uuid,bigint,text,jsonb,text) from public,anon,authenticated;
grant execute on function public.cancel_lesson_with_credit(uuid,uuid,text,uuid,bigint,text,jsonb,text) to service_role;

-- Reversals rebuild all occurrences in the series. Check the restored rows
-- immediately, but allow unchanged cancelled sources to be reinserted.
create function public.guard_credited_lesson() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if tg_op='DELETE' then
    if exists(select from public.makeup_credits where tenant_id=old.tenant_id and source_occurrence_id=old.id)
      and not exists(select from public.operational_calendar_occurrences
        where tenant_id=old.tenant_id and id=old.id and series_id=old.series_id and status='cancelled')
      then raise exception 'Review existing makeup'; end if;
    return old;
  end if;
  if exists(select from public.makeup_credits where tenant_id=new.tenant_id and source_occurrence_id=new.id)
    then raise exception 'Review existing makeup'; end if;
  return new;
end $$;
revoke all on function public.guard_credited_lesson() from public,anon,authenticated,service_role;
create trigger guard_credited_lesson before insert or update of status on public.operational_calendar_occurrences
  for each row when (new.status is distinct from 'cancelled')
  execute function public.guard_credited_lesson();
create constraint trigger retain_credited_lesson after delete on public.operational_calendar_occurrences
  deferrable initially deferred for each row when (old.status='cancelled')
  execute function public.guard_credited_lesson();
commit;
