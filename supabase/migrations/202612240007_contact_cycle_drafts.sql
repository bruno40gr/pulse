-- Private rehearsal path. No grants, scheduling, issuance or collection.
begin;
create table public.contact_cycle_drafts (
  period_id uuid primary key references public.contact_tuition_totals,
  tenant_id uuid not null, account_id uuid not null, invoice_id uuid not null,
  reviewed jsonb not null, evidence text not null check(btrim(evidence)<>''),
  unique(tenant_id,account_id,invoice_id),
  foreign key(tenant_id,account_id,invoice_id) references public.contact_charges(tenant_id,account_id,id)
);
alter table public.contact_cycle_drafts enable row level security;
revoke all on public.contact_cycle_drafts from public,anon,authenticated,service_role;
create trigger preserve_cycle_draft before update or delete on public.contact_cycle_drafts
  for each row execute function public.protect_contact_billing_history();

-- The current catalogue cannot reprice an agreement. Use school-local dates.
create function public.preview_contact_cycle_draft(
  p_tenant uuid,p_account uuid,p_student uuid,p_actor uuid,p_period uuid
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  t public.contact_billing_terms;
  p public.contact_billing_periods;
  agreement jsonb;
  cycle_start date;
  zone text;
  lesson_rows jsonb := '[]';
  full_count integer;
  remaining integer;
  rule text;
  cents bigint;
  series_id_checked uuid;
  minutes integer;
begin
  perform public.operational_onboarding_owner(p_tenant,p_actor,'supabase');
  select * into strict p from public.contact_billing_periods where id=p_period;
  select b.* into strict t from public.contact_billing_terms b
    join public.enrollments e on e.tenant_id=b.tenant_id and e.student_id=b.student_id and e.id=b.enrollment_id
    where b.tenant_id=p_tenant and b.account_id=p_account and b.student_id=p_student
      and b.enrollment_id=p.enrollment_id and e.status='active' and e.service_type='private'
      and coalesce(lower(e.custom_fields->>'status'),'active')='active'
    for share of b,e;
  select approval into strict agreement from public.contact_billing_links
    where enrollment_id=t.enrollment_id and approval is not null;
  if exists(select from public.contact_tuition_lines where period_id=p.id)
     or exists(select from public.contact_tuition_coverage where period_id=p.id)
     or exists(select from public.contact_tuition_totals where period_id=p.id)
    then raise exception 'Period already reviewed or invoiced' using errcode='PT409'; end if;
  cycle_start := case when t.cadence='Monthly'
    then (t.cycle_anchor+make_interval(months=>p.cycle_number))::date
    else t.cycle_anchor+p.cycle_number*(case when t.cadence='Weekly' then 7 else 14 end) end;
  rule := case when p.service_start>cycle_start then t.first_period else 'Full amount' end;
  if t.basis='Per scheduled lesson' or rule='Prorate by scheduled lessons' then
    minutes := (agreement->>'minutes')::integer;
    select state#>>'{setup,school,0,values,timezone}' into strict zone
      from public.academy_workspaces where tenant_id=p_tenant for share;
    -- Require a single series covering the entire calculation window.
    select r.id into strict series_id_checked from public.operational_calendar_series r
      where r.tenant_id=p_tenant and r.enrollment_id=t.enrollment_id and r.student_id=p_student
        and r.starts_on<p.service_end and r.through_date>=cycle_start
        and (r.cancel_from is null or r.cancel_from>cycle_start) for update;
    if nullif(zone,'') is null or not exists(select from public.operational_calendar_series r
        where r.id=series_id_checked and r.timezone=zone and r.starts_on<=cycle_start
          and r.through_date>=p.service_end-1 and (r.cancel_from is null or r.cancel_from>=p.service_end))
      then raise exception 'Calendar does not cover the cycle'; end if;
    perform 1 from public.operational_calendar_occurrences o where o.tenant_id=p_tenant
      and o.series_id=series_id_checked order by o.id for share;
    select jsonb_agg(jsonb_build_object('id',o.id,'start',o.wall_start,'minutes',o.duration_minutes)
        order by o.wall_start,o.id),count(*),count(*) filter(where o.wall_start>=p.service_start)
      into lesson_rows,full_count,remaining
      from public.operational_calendar_occurrences o where o.tenant_id=p_tenant
        and o.series_id=series_id_checked and o.status='confirmed'
        and o.wall_start>=cycle_start and o.wall_start<p.service_end
      having bool_and(o.duration_minutes=minutes) and count(distinct o.wall_start::date)=count(*);
    if lesson_rows is null then raise exception 'Review lesson dates and durations'; end if;
    if t.basis='Per scheduled lesson' then
      cents := t.rate_cents::bigint * case when rule='Full amount' then full_count else remaining end;
    else
      cents := round(t.rate_cents::numeric*remaining/full_count);
    end if;
  elsif rule='Prorate by calendar days' then
    cents := round(t.rate_cents::numeric*(p.service_end-p.service_start)/(p.service_end-cycle_start));
  else
    cents := t.rate_cents;
  end if;
  if cents is null or cents not between 1 and 999999999 then raise exception 'Review tuition amount'; end if;
  return jsonb_build_object('period',p.id,'enrollment',t.enrollment_id,'student',p_student,'plan',t.plan_id,
    'cycleStart',cycle_start,'start',p.service_start,'endExclusive',p.service_end,'issueDate',p.issue_date,
    'rateCents',t.rate_cents,'basis',t.basis,'rule',rule,'lessons',lesson_rows,
    'remainingLessons',remaining,'grossCents',cents);
end $$;

create function public.save_contact_cycle_draft(
  p_tenant uuid,p_account uuid,p_student uuid,p_actor uuid,p_period uuid,
  p_invoice uuid,p_due date,p_reviewed jsonb,p_evidence text
) returns uuid language plpgsql security invoker set search_path='' as $$
declare
  preview jsonb;
  existing public.contact_cycle_drafts;
begin
  perform public.operational_onboarding_owner(p_tenant,p_actor,'supabase');
  if p_invoice is null or not coalesce(isfinite(p_due),false) or coalesce(btrim(p_evidence),'')=''
    then raise exception 'Review due date and reconciliation evidence'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_tenant::text || p_account::text,0));
  select * into existing from public.contact_cycle_drafts where period_id=p_period
    and tenant_id=p_tenant and account_id=p_account;
  if found then
    if existing.reviewed is distinct from p_reviewed or existing.evidence<>p_evidence
      or existing.invoice_id<>p_invoice or not exists(select from public.contact_charges c
        where c.tenant_id=p_tenant and c.account_id=p_account and c.id=p_invoice
          and c.student_id=p_student and c.created_by=p_actor and c.due=p_due and c.issued_at is null)
      then raise exception 'Conflicting draft retry' using errcode='PT409'; end if;
    return existing.invoice_id;
  end if;
  preview := public.preview_contact_cycle_draft(p_tenant,p_account,p_student,p_actor,p_period);
  if preview is distinct from p_reviewed then raise exception 'Review changed tuition' using errcode='PT409'; end if;
  insert into public.contact_tuition_totals(period_id,cents,evidence,verified_by)
    values(p_period,(preview->>'grossCents')::integer,p_evidence,p_actor);
  perform public.create_contact_tuition(p_tenant,p_account,p_actor,p_student,p_invoice,array[p_period],p_due,true);
  insert into public.contact_cycle_drafts(period_id,tenant_id,account_id,invoice_id,reviewed,evidence)
    values(p_period,p_tenant,p_account,p_invoice,preview,p_evidence);
  return p_invoice;
end $$;
revoke all on function public.preview_contact_cycle_draft(uuid,uuid,uuid,uuid,uuid),
  public.save_contact_cycle_draft(uuid,uuid,uuid,uuid,uuid,uuid,date,jsonb,text)
  from public,anon,authenticated,service_role;
commit;
