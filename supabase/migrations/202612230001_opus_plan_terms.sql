-- Display evidence only. Keep the previous financial reader and all its checks intact.
begin;
create table public.opus_plan_terms (
  tenant_id uuid not null, account_id uuid not null, as_of date not null,
  enrollment_id uuid not null, student_id uuid not null, person_id uuid not null,
  payer_id text not null, subscription_ref text not null check (btrim(subscription_ref) <> ''),
  client_ref text not null check (btrim(client_ref) <> ''),
  price_cents integer check (price_cents between 0 and 999999999), monthly_plan boolean not null,
  primary key (tenant_id,as_of,enrollment_id), unique (tenant_id,as_of,subscription_ref),
  foreign key (tenant_id,account_id,as_of,payer_id)
    references public.opus_billing_payers(tenant_id,account_id,as_of,payer_id)
);
alter table public.opus_plan_terms enable row level security;
revoke all on public.opus_plan_terms from public,anon,authenticated,service_role;

alter function public.read_opus_billing(uuid,uuid,date) rename to read_opus_financial_snapshot;
revoke all on function public.read_opus_financial_snapshot(uuid,uuid,date) from public,anon,authenticated,service_role;
create function public.read_opus_billing(p_tenant uuid,p_account uuid,p_as_of date)
returns jsonb language sql stable security definer set search_path = '' as $$
  with base as materialized (
    select public.read_opus_financial_snapshot(p_tenant,p_account,p_as_of) as doc
  ), terms as (
    select f.enrollment_id, f.student_id, f.price_cents, f.monthly_plan,
      nullif(btrim(concat_ws(' ',h.first_name,h.last_name)),'') as payer_name
    from public.opus_plan_terms f
    join public.enrollments e on e.tenant_id=f.tenant_id and e.id=f.enrollment_id
      and e.student_id=f.student_id and e.status='active' and e.custom_fields->>'subscription_id'=f.subscription_ref
    join public.students st on st.tenant_id=f.tenant_id and st.account_id=f.account_id and st.id=f.student_id
    join public.people p on p.tenant_id=f.tenant_id and p.id=st.person_id and p.custom_fields->>'external_id'=f.client_ref
    join public.people h on h.tenant_id=f.tenant_id and h.id=f.person_id
    where (f.tenant_id,f.account_id,f.as_of)=(p_tenant,p_account,p_as_of)
      and exists (select from public.account_holders a where a.tenant_id=f.tenant_id
        and a.account_id=f.account_id and a.person_id=f.person_id)
      and not exists (select from public.enrollments other where other.tenant_id=f.tenant_id
        and other.id<>e.id and other.custom_fields->>'subscription_id'=f.subscription_ref)
  )
  select doc || jsonb_build_object('reviewedPlans',coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
    'enrollment',enrollment_id,'student',student_id,'payerName',payer_name,'priceCents',price_cents,
    'frequency',case when monthly_plan then 'Monthly plan' end)) order by enrollment_id)
    from terms where payer_name is not null),'[]'::jsonb)) from base where doc is not null
$$;
revoke all on function public.read_opus_billing(uuid,uuid,date) from public,anon,authenticated;
grant execute on function public.read_opus_billing(uuid,uuid,date) to service_role;
commit;