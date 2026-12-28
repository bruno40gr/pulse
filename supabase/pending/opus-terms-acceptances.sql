-- Onboarding › ODE-118. Preserve subscription-specific Opus evidence separately
-- from account invitations. An import timestamp never represents a signing date.
create table public.opus_terms_acceptances (
  tenant_id uuid not null,
  account_id uuid not null,
  student_id uuid not null,
  enrollment_id uuid not null,
  source_subscription_id text not null,
  source_client_id text not null,
  source_payer_id text not null,
  source_version text not null,
  source_row_id uuid not null,
  imported_at timestamptz not null default now(),
  primary key (tenant_id,source_subscription_id,source_version),
  unique(tenant_id,source_row_id),
  check (length(trim(source_version))>0 and length(trim(source_payer_id))>0)
);
alter table public.opus_terms_acceptances enable row level security;
revoke all on public.opus_terms_acceptances from public,anon,authenticated,service_role;

-- Owners see only their school's historical evidence and current subscription matches.
create function public.school_opus_terms(p_tenant uuid,p_actor uuid,p_auth_source text)
returns table(account_name text,student_name text,service text,source_version text,accepted boolean)
language plpgsql stable security definer set search_path='' as $$
begin
  perform public.operational_onboarding_owner(p_tenant,p_actor,p_auth_source);
  return query
  select a.name::text,concat_ws(' ',p.first_name,p.last_name),coalesce(e.instrument,e.plan_name,'')::text,
    v.source_version, v.source_row_id is not null
  from public.contact_billing_terms t
  join public.accounts a on a.id=t.account_id and a.tenant_id=t.tenant_id
  join public.students s on (s.tenant_id,s.account_id,s.id)=(t.tenant_id,t.account_id,t.student_id)
  join public.people p on p.tenant_id=t.tenant_id and p.id=s.person_id
  join public.enrollments e on (e.tenant_id,e.student_id,e.id)=(t.tenant_id,t.student_id,t.enrollment_id)
  left join public.opus_terms_acceptances v on
    (v.tenant_id,v.account_id,v.student_id,v.enrollment_id)=(t.tenant_id,t.account_id,t.student_id,t.enrollment_id)
    and v.source_subscription_id=e.custom_fields->>'subscription_id'
    and v.source_client_id=e.custom_fields->>'source_client_id'
  where t.tenant_id=p_tenant and e.custom_fields->>'subscription_id' is not null
  order by 1,2,3,t.enrollment_id;
end $$;
revoke all on function public.school_opus_terms(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.school_opus_terms(uuid,uuid,text) to service_role;
