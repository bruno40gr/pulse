-- ODE-113. Resolve issued tuition line claims within the authorized school.
begin;
create or replace function public.read_reporting_enrollment_links(p_tenant uuid)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'tenantId', c.tenant_id, 'accountId', c.account_id,
    'invoiceId', c.invoice_id, 'claimId', c.claim_id,
    'enrollmentId', p.enrollment_id
  )), '[]'::jsonb)
  from public.contact_tuition_coverage c
  join public.contact_billing_periods p on p.id = c.period_id
  join public.contact_billing_terms t on t.enrollment_id = p.enrollment_id
    and t.tenant_id = c.tenant_id and t.account_id = c.account_id
  where c.tenant_id = p_tenant
$$;
revoke all on function public.read_reporting_enrollment_links(uuid) from public, anon, authenticated;
grant execute on function public.read_reporting_enrollment_links(uuid) to service_role;
commit;
