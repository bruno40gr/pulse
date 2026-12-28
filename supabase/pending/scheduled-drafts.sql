-- Operator-only. No job registration, implicit approval, issuance or collection.
begin;
set local lock_timeout='5s';
create table public.contact_draft_queue (
  period_id uuid primary key references public.contact_billing_periods(id),
  tenant_id uuid not null,
  account_id uuid not null,
  student_id uuid not null,
  actor_id uuid not null,
  invoice_id uuid unique not null,
  issue_date date not null check (isfinite(issue_date)),
  due_date date not null check (isfinite(due_date) and due_date >= issue_date),
  school_zone text not null,
  reviewed jsonb not null,
  evidence text not null check (btrim(evidence)<>''),
  queued_at timestamptz not null default now(),
  state text not null default 'pending' check (state in ('pending','saved','review','cancelled')),
  handled_at timestamptz,
  reason text,
  check ((state='pending')=(handled_at is null))
);
alter table public.contact_draft_queue enable row level security;
revoke all on public.contact_draft_queue from public,anon,authenticated,service_role;
create index contact_pending_drafts on public.contact_draft_queue(tenant_id,issue_date,period_id) where state='pending';

create function public.queue_contact_draft(
  school uuid, family uuid, student uuid, actor uuid, period uuid, invoice uuid,
  due_on date, approved jsonb, reconciliation text
) returns uuid language plpgsql security invoker set search_path='' as $$
declare
  zone_name text;
  proposed jsonb;
  planned date;
begin
  perform public.operational_onboarding_owner(school,actor,'supabase');
  perform pg_advisory_xact_lock(hashtextextended(school::text || family::text,0));
  select state#>>'{setup,school,0,values,timezone}' into strict zone_name
    from public.academy_workspaces where tenant_id=school for share;
  if not exists(select from pg_timezone_names where name=zone_name) then
    raise exception 'Check school time zone';
  end if;
  proposed:=public.preview_contact_cycle_draft(school,family,student,actor,period);
  if proposed is distinct from approved or coalesce((proposed->>'netCents')::integer,0)<=0 then
    raise exception 'Check reviewed amount';
  end if;
  planned:=(proposed->>'issueDate')::date;
  if planned < (statement_timestamp() at time zone zone_name)::date then
    raise exception 'Past issue date requires review';
  end if;
  insert into public.contact_draft_queue
    (period_id,tenant_id,account_id,student_id,actor_id,invoice_id,issue_date,due_date,school_zone,reviewed,evidence)
    values(period,school,family,student,actor,invoice,planned,due_on,zone_name,approved,reconciliation);
  return invoice;
end $$;
revoke all on function public.queue_contact_draft(uuid,uuid,uuid,uuid,uuid,uuid,date,jsonb,text)
  from public,anon,authenticated,service_role;

create function public.run_contact_drafts(school uuid)
returns table(saved integer,held integer)
language plpgsql security invoker set search_path='' as $$
declare
  job public.contact_draft_queue;
  zone_name text;
  local_day date;
begin
  saved:=0;
  held:=0;
  if not pg_try_advisory_xact_lock(hashtextextended('draft-run:'||school::text,0)) then
    return next;
    return;
  end if;
  select state#>>'{setup,school,0,values,timezone}' into strict zone_name
    from public.academy_workspaces where tenant_id=school for share;
  if not exists(select from pg_timezone_names where name=zone_name) then
    raise exception 'Check school time zone';
  end if;
  local_day:=(statement_timestamp() at time zone zone_name)::date;
  for job in select q.* from public.contact_draft_queue q
    where q.tenant_id=school and q.state='pending' and q.issue_date<=local_day
    order by q.issue_date,q.period_id limit 100 for update skip locked
  loop
    begin
      if job.school_zone<>zone_name or job.issue_date<>local_day then
        raise exception 'Schedule changed or missed' using errcode='P1001';
      end if;
      perform public.save_contact_cycle_draft(job.tenant_id,job.account_id,job.student_id,
        job.actor_id,job.period_id,job.invoice_id,job.due_date,job.reviewed,job.evidence);
      update public.contact_draft_queue set state='saved',handled_at=clock_timestamp()
        where period_id=job.period_id;
      saved:=saved+1;
    exception
      when serialization_failure or deadlock_detected or lock_not_available then raise;
      when others then
        update public.contact_draft_queue set state='review',reason=sqlstate,handled_at=clock_timestamp()
          where period_id=job.period_id;
        held:=held+1;
    end;
  end loop;
  return next;
end $$;
revoke all on function public.run_contact_drafts(uuid) from public,anon,authenticated,service_role;
commit;
