-- Prepared only. No backfill, grants to issue tuition, or changes to enrollment.
begin;

-- A rate alone cannot price a partial period or prove scheduled lesson counts.
-- Only reconciled periods with an independently verified total can be invoiced.
create table public.contact_tuition_totals (
  period_id uuid primary key references public.contact_billing_periods,
  cents integer not null check (cents between 1 and 999999999),
  evidence text not null check (btrim(evidence) <> ''),
  verified_by uuid not null,
  verified_at timestamptz not null default now()
);
create table public.contact_tuition_lines (
  tenant_id uuid not null,
  account_id uuid not null,
  invoice_id uuid not null,
  position integer not null check (position between 1 and 30),
  period_id uuid not null references public.contact_tuition_totals,
  claim_id uuid not null unique default gen_random_uuid(),
  primary key (tenant_id,account_id,invoice_id,position),
  unique (tenant_id,account_id,invoice_id,period_id),
  foreign key (tenant_id,account_id,invoice_id) references public.contact_charges
);
alter table public.contact_tuition_totals enable row level security;
alter table public.contact_tuition_lines enable row level security;
revoke all on public.contact_tuition_totals,public.contact_tuition_lines
  from public,anon,authenticated,service_role;
create trigger keep_tuition_totals before update or delete on public.contact_tuition_totals
  for each row execute function public.protect_contact_billing_history();
create trigger keep_tuition_lines before update or delete on public.contact_tuition_lines
  for each row execute function public.protect_contact_billing_history();

-- Both invoice commands update issued_at. Claim only on the draft -> issued
-- transition, in the same transaction, including when issued immediately.
create function public.issue_contact_tuition() returns trigger
language plpgsql set search_path = '' as $$
declare
  item record;
  total bigint := 0;
begin
  for item in
    select l.claim_id,l.period_id,p.service_start,p.service_end,v.cents,t.student_id
    from public.contact_tuition_lines l
    join public.contact_tuition_totals v using (period_id)
    join public.contact_billing_periods p on p.id=l.period_id
    join public.contact_billing_terms t using (enrollment_id)
    where (l.tenant_id,l.account_id,l.invoice_id)=(new.tenant_id,new.account_id,new.id)
    order by l.period_id
  loop
    if new.student_id is distinct from item.student_id then
      raise exception 'Tuition student changed';
    end if;
    total := total + item.cents;
    perform public.claim_contact_tuition(item.claim_id,item.period_id,new.tenant_id,
      new.account_id,new.id,item.service_start,item.service_end);
  end loop;
  if total > 0 and (new.cents<>total or new.credit<>0) then
    raise exception 'Tuition total changed';
  end if;
  return new;
exception when exclusion_violation then
  raise exception 'Tuition already invoiced' using errcode='PT409';
end $$;
revoke all on function public.issue_contact_tuition() from public,anon,authenticated,service_role;
create trigger issue_contact_tuition after update of issued_at on public.contact_charges
  for each row when (old.issued_at is null and new.issued_at is not null)
  execute function public.issue_contact_tuition();

-- Private backend command. Never infer tuition from a manually typed description.
-- One student per invoice, many periods or subscriptions. Dates and prices come
-- from verified records, never from submitted invoice lines.
create function public.create_contact_tuition(
  p_tenant uuid,p_account uuid,p_actor uuid,p_student uuid,p_invoice uuid,
  p_periods uuid[],p_due date,p_draft boolean
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  saved public.contact_charges;
  lines jsonb;
  total bigint;
  result jsonb;
begin
  if p_actor is null or p_invoice is null or p_due is null or not isfinite(p_due)
     or p_draft is null or p_periods is null or cardinality(p_periods) not between 1 and 30
     or cardinality(p_periods)<>(select count(distinct id) from unnest(p_periods) id) then
    raise exception 'Check tuition invoice inputs';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_tenant::text || p_account::text,0));
  select * into saved from public.contact_charges
    where tenant_id=p_tenant and account_id=p_account and id=p_invoice;
  if found then
    if (saved.student_id,saved.created_by,saved.due,saved.issued_at is null)
       is distinct from (p_student,p_actor,p_due,p_draft)
       or p_periods is distinct from (select array_agg(period_id order by position)
         from public.contact_tuition_lines where tenant_id=p_tenant and account_id=p_account and invoice_id=p_invoice)
    then raise exception 'Conflicting tuition invoice retry'; end if;
    return public.contact_invoice_workspace(p_tenant,p_account,p_actor,null);
  end if;

  select jsonb_agg(jsonb_build_object('quantity',1,'rate',v.cents,'description',
           'Tuition · ' || to_char(p.service_start,'YYYY-MM-DD') || ' through ' ||
           to_char(p.service_end-1,'YYYY-MM-DD')) order by request.pos),sum(v.cents)
    into lines,total
    from unnest(p_periods) with ordinality request(id,pos)
    join public.contact_billing_periods p on p.id=request.id
    join public.contact_billing_terms t using (enrollment_id)
    join public.contact_tuition_totals v on v.period_id=p.id
    where t.tenant_id=p_tenant and t.account_id=p_account and t.student_id=p_student
      and p.issue_date<=p_due;
  if jsonb_array_length(lines) is distinct from cardinality(p_periods) or total>999999999 then
    raise exception 'Check verified tuition periods, account and due date';
  end if;
  result := public.contact_invoice_workspace(p_tenant,p_account,p_actor,jsonb_build_object(
    'kind','create','id',p_invoice,'student',p_student,'draft',true,'due',p_due,
    'cents',total,'credit',0,'description',lines->0->>'description',
    'detail',jsonb_build_object('lines',lines,'fields','[]'::jsonb,'message','')));
  insert into public.contact_tuition_lines(tenant_id,account_id,invoice_id,position,period_id)
    select p_tenant,p_account,p_invoice,pos,id from unnest(p_periods) with ordinality request(id,pos);
  if not p_draft then
    result := public.contact_invoice_workspace(p_tenant,p_account,p_actor,
      jsonb_build_object('kind','issue','id',p_invoice));
  end if;
  return result;
end $$;
revoke all on function public.create_contact_tuition(uuid,uuid,uuid,uuid,uuid,uuid[],date,boolean)
  from public,anon,authenticated,service_role;

-- Read the last day of the old terms, including future periods already
-- recorded. The result describes evidence only and never authorizes a change.
create function public.review_contact_migration(
  p_tenant uuid,p_account uuid,p_student uuid,p_enrollment uuid,p_effective date
) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('effectiveFrom',p_effective,'serviceStart',r.service_start,
    'serviceEndExclusive',r.service_end,'issueDate',r.issue_date,'anchor',r.cycle_anchor,
    'currentPlan',r.plan_id,'currentRateCents',r.rate_cents,'currentBasis',r.basis,
    'currentCadence',r.cadence,'currentRevision',r.setup_revision,
    'blockingInvoices',array(select distinct c.invoice_id from public.contact_tuition_coverage c
      join public.contact_billing_periods p on p.id=c.period_id
      where p.enrollment_id=p_enrollment and c.service_end>p_effective order by c.invoice_id),
    'periodReviewRequired',exists(select from public.contact_billing_periods p
      where p.enrollment_id=p_enrollment and p.service_end>p_effective))
  from public.review_contact_period(p_tenant,p_account,p_student,p_enrollment,p_effective-1) r
  join public.contact_billing_terms t on t.enrollment_id=p_enrollment
  where t.ends_before is null and isfinite(p_effective)
$$;
revoke all on function public.review_contact_migration(uuid,uuid,uuid,uuid,date)
  from public,anon,authenticated;
grant execute on function public.review_contact_migration(uuid,uuid,uuid,uuid,date) to service_role;
commit;
