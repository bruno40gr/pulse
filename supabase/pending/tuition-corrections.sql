-- Apply after cycle drafts. Private owner correction only. No historical backfill.
begin;
create table public.contact_tuition_voids (
  tenant_id uuid not null, account_id uuid not null, invoice_id uuid not null,
  actor uuid not null, reason text not null check(length(btrim(reason)) between 1 and 500),
  voided_at timestamptz not null default clock_timestamp(),
  original jsonb not null, claims jsonb not null check(jsonb_array_length(claims)>0),
  primary key(tenant_id,account_id,invoice_id),
  foreign key(tenant_id,account_id,invoice_id) references public.contact_charges
);
alter table public.contact_tuition_voids enable row level security;
revoke all on public.contact_tuition_voids from public,anon,authenticated,service_role;
create trigger keep_void before update or delete on public.contact_tuition_voids
  for each row execute function public.protect_contact_billing_history();

-- An active claim can leave the exclusion index only after its exact contents
-- are recorded permanently. Updates and unarchived deletes remain forbidden.
create function public.release_archived_tuition() returns trigger
language plpgsql set search_path='' as $$
begin
  if tg_op='DELETE' and exists(select from public.contact_tuition_voids v
    where (v.tenant_id,v.account_id,v.invoice_id)=(old.tenant_id,old.account_id,old.invoice_id)
      and v.claims @> jsonb_build_array(to_jsonb(old))) then return old; end if;
  raise exception 'Billing history is immutable';
end $$;
create or replace trigger keep_tuition_coverage before update or delete on public.contact_tuition_coverage
  for each row execute function public.release_archived_tuition();

create function public.void_contact_tuition(p_tenant uuid,p_account uuid,p_actor uuid,p_invoice uuid,p_reason text)
returns void language plpgsql security invoker set search_path='' as $$
declare
  saved public.contact_charges;
  prior public.contact_tuition_voids;
  snapshot jsonb;
begin
  perform public.operational_onboarding_owner(p_tenant,p_actor,'supabase');
  perform pg_advisory_xact_lock(hashtextextended(p_tenant::text || p_account::text,0));
  select * into prior from public.contact_tuition_voids
    where (tenant_id,account_id,invoice_id)=(p_tenant,p_account,p_invoice);
  if found then
    if (prior.actor,prior.reason) is distinct from (p_actor,btrim(p_reason)) then
      raise exception 'Conflicting void retry' using errcode='PT409';
    end if;
    return;
  end if;
  select * into saved from public.contact_charges
    where (tenant_id,account_id,id)=(p_tenant,p_account,p_invoice) for update;
  if saved.issued_at is null or saved.credit<>0 or exists(select from public.contact_cash_allocations
      where (tenant_id,account_id,charge_id)=(p_tenant,p_account,p_invoice)) then
    raise exception 'Only an unpaid issued invoice can be voided' using errcode='PT409';
  end if;
  select jsonb_agg(to_jsonb(c) order by c.claim_id) into snapshot
    from public.contact_tuition_coverage c
    where (c.tenant_id,c.account_id,c.invoice_id)=(p_tenant,p_account,p_invoice);
  if snapshot is null or jsonb_array_length(snapshot)<>(select count(*) from public.contact_tuition_lines
      where (tenant_id,account_id,invoice_id)=(p_tenant,p_account,p_invoice))
    or exists(select from public.contact_tuition_coverage c
      where (c.tenant_id,c.account_id,c.invoice_id)=(p_tenant,p_account,p_invoice)
        and not exists(select from public.contact_tuition_lines l
          where (l.tenant_id,l.account_id,l.invoice_id,l.period_id,l.claim_id)=
            (p_tenant,p_account,p_invoice,c.period_id,c.claim_id))) then
    raise exception 'Check tuition claims' using errcode='PT409';
  end if;
  insert into public.contact_tuition_voids(tenant_id,account_id,invoice_id,actor,reason,original,claims)
    values(p_tenant,p_account,p_invoice,p_actor,btrim(p_reason),to_jsonb(saved),snapshot);
  -- Both receipt paths and the coverage guard require a non-null issuance.
  update public.contact_charges set issued_at=null,issued_by=null
    where (tenant_id,account_id,id)=(p_tenant,p_account,p_invoice);
  delete from public.contact_tuition_coverage
    where (tenant_id,account_id,invoice_id)=(p_tenant,p_account,p_invoice);
end $$;
revoke all on function public.void_contact_tuition(uuid,uuid,uuid,uuid,text),
  public.release_archived_tuition() from public,anon,authenticated,service_role;

-- A replacement draft must pass the original cycle checks. Resolve reviewed
-- terms by period so a fresh invoice ID cannot bypass those checks.
create or replace function public.recheck_contact_cycle_issue() returns trigger
language plpgsql security invoker set search_path='' as $$
declare
  draft public.contact_cycle_drafts;
  current_terms jsonb;
  zone text;
  planned date;
begin
  if exists(select from public.contact_tuition_voids where
    (tenant_id,account_id,invoice_id)=(old.tenant_id,old.account_id,old.id)) then
    raise exception 'Invoice was voided' using errcode='PT409';
  end if;
  select d.* into draft from public.contact_cycle_drafts d
    join public.contact_tuition_lines l using (tenant_id,account_id,period_id)
    where (l.tenant_id,l.account_id,l.invoice_id)=(old.tenant_id,old.account_id,old.id);
  if not found then return new; end if;
  if (select count(*) from public.contact_tuition_lines where
      (tenant_id,account_id,invoice_id)=(old.tenant_id,old.account_id,old.id))<>1 then
    raise exception 'Keep reviewed cycle invoices separate' using errcode='PT409';
  end if;
  if (new.tenant_id,new.account_id,new.id,new.student_id,new.due,new.cents,new.credit)
    is distinct from (old.tenant_id,old.account_id,old.id,old.student_id,old.due,old.cents,old.credit)
    or new.issued_by is null or not isfinite(new.issued_at) then
    raise exception 'Review invoice before issuing' using errcode='PT409';
  end if;
  current_terms:=public.calculate_contact_cycle_draft(new.tenant_id,new.account_id,new.student_id,new.issued_by,draft.period_id);
  -- Unrelated edits also increment the workspace revision. Compare the actual rules and results.
  if (current_terms-'discountRevision') is distinct from (draft.reviewed-'discountRevision')
    or new.cents is distinct from (current_terms->>'netCents')::integer then
    raise exception 'Review changed tuition' using errcode='PT409';
  end if;
  select state#>>'{setup,school,0,values,timezone}' into strict zone
    from public.academy_workspaces where tenant_id=new.tenant_id;
  planned:=(current_terms->>'issueDate')::date;
  if planned is null or not exists(select from pg_timezone_names where name=zone)
     or (new.issued_at at time zone zone)::date<planned then
    raise exception 'Check the scheduled issue date' using errcode='PT409';
  end if;
  return new;
end $$;

create index contact_tuition_period_links on public.contact_tuition_lines(tenant_id,account_id,period_id,invoice_id);

-- Extend the scheduler's one-period rule to the lower-level tuition command.
-- The account lock also serializes this with voiding and issuing.
create function public.check_tuition_draft() returns trigger
language plpgsql set search_path='' as $$
declare existing uuid;
begin
  perform pg_advisory_xact_lock(hashtextextended(new.tenant_id::text || new.account_id::text,0));
  select invoice_id into existing from (
    select l.invoice_id from public.contact_tuition_lines l
      where (l.tenant_id,l.account_id,l.period_id)=(new.tenant_id,new.account_id,new.period_id)
        and not exists(select from public.contact_tuition_voids v where
          (v.tenant_id,v.account_id,v.invoice_id)=(l.tenant_id,l.account_id,l.invoice_id))
    union
    select c.invoice_id from public.contact_tuition_coverage c
      where (c.tenant_id,c.account_id,c.period_id)=(new.tenant_id,new.account_id,new.period_id)
  ) active order by invoice_id limit 1;
  if found then
    raise exception 'Tuition already included' using errcode='PT409',detail=existing::text;
  end if;
  return new;
end $$;
revoke all on function public.check_tuition_draft() from public,anon,authenticated,service_role;
create trigger one_tuition_draft before insert on public.contact_tuition_lines
  for each row execute function public.check_tuition_draft();

-- For conflicts predating this guard, return only links within the same family. Compare period IDs, never item
-- descriptions or prices. A claim remains blocking after settlement.
alter function public.contact_billing(uuid,uuid,uuid,jsonb) rename to contact_billing_core;
revoke all on function public.contact_billing_core(uuid,uuid,uuid,jsonb) from public,anon,authenticated,service_role;
create function public.contact_billing(p_tenant uuid,p_account uuid,p_actor uuid,p_action jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
  if p_action->>'kind' in ('create','issue') then
    perform pg_advisory_xact_lock(hashtextextended(p_tenant::text || p_account::text,0));
    if exists(select from public.contact_tuition_voids where
      (tenant_id,account_id,invoice_id)=(p_tenant,p_account,(p_action->>'id')::uuid)) then
      raise exception 'Invoice was voided' using errcode='PT409';
    end if;
  end if;
  result:=public.contact_billing_core(p_tenant,p_account,p_actor,p_action);
  return result || jsonb_build_object('charges',coalesce((
    select jsonb_agg(case when links.items is null then entry
      else entry || jsonb_build_object('tuitionConflicts',links.items) end order by pos)
    from jsonb_array_elements(result->'charges') with ordinality as rows(entry,pos)
    left join lateral (
      select jsonb_agg(jsonb_build_object('line',l.position-1,'invoice',c.id,'draft',c.issued_at is null)
        order by l.position,c.issued_at nulls last,c.id) as items
      from public.contact_tuition_lines l
      join lateral (
        select invoice_id from public.contact_tuition_lines
          where tenant_id=p_tenant and account_id=p_account and period_id=l.period_id
        union
        select invoice_id from public.contact_tuition_coverage
          where tenant_id=p_tenant and account_id=p_account and period_id=l.period_id
      ) other on other.invoice_id<>l.invoice_id
      join public.contact_charges c on (c.tenant_id,c.account_id,c.id)=(p_tenant,p_account,other.invoice_id)
      where (entry->>'draft')::boolean and (l.tenant_id,l.account_id,l.invoice_id)=(p_tenant,p_account,(entry->>'id')::uuid)
        and not exists(select from public.contact_tuition_voids v where
          (v.tenant_id,v.account_id,v.invoice_id)=(p_tenant,p_account,c.id))
    ) links on true
    where not exists(select from public.contact_tuition_voids v where
      (v.tenant_id,v.account_id,v.invoice_id)=(p_tenant,p_account,(entry->>'id')::uuid))
  ),'[]'::jsonb));
end $$;
revoke all on function public.contact_billing(uuid,uuid,uuid,jsonb) from public,anon,authenticated;
-- Preserve the manual-payment boundary when replacing the legacy function.
do $$
begin
  if to_regprocedure('public.write_verified_invoice(uuid,uuid,uuid,jsonb)') is null then
    grant execute on function public.contact_billing(uuid,uuid,uuid,jsonb) to service_role;
  else
    revoke all on function public.contact_billing(uuid,uuid,uuid,jsonb) from service_role;
  end if;
end $$;
commit;
