begin;
-- Calendar can ask about one booking without granting table access.
create function public.booking_invoice_review(p_tenant uuid,p_booking text,p_actor uuid,p_auth_source text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  result jsonb;
  owner_access boolean;
begin
  select r.key='owner' and p_auth_source='supabase' into owner_access
  from public.tenant_memberships m join public.roles r on r.tenant_id=m.tenant_id and r.id=m.role_id
  where m.id=p_actor and m.tenant_id=p_tenant and m.status='active';
  if not found then raise exception 'No membership' using errcode='42501'; end if;

  select case when owner_access then jsonb_build_object(
      'linked',true,'amount',c.cents-c.credit,'paid',coalesce((
        select sum(a.cents) from public.contact_cash_allocations a
        where (a.tenant_id,a.account_id,a.charge_id)=(i.tenant_id,i.account_id,i.invoice_id)
      ),0))
    else jsonb_build_object('linked',true) end into result
  from public.booking_invoices i
  join public.contact_charges c on (c.tenant_id,c.account_id,c.id)=(i.tenant_id,i.account_id,i.invoice_id)
  where i.tenant_id=p_tenant and i.booking_id=p_booking;
  return coalesce(result,jsonb_build_object('linked',false));
end $$;
revoke all on function public.booking_invoice_review(uuid,text,uuid,text) from public,anon,authenticated;
grant execute on function public.booking_invoice_review(uuid,text,uuid,text) to service_role;
commit;
