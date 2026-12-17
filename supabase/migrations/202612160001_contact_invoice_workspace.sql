begin;
alter table public.contact_charges add column invoice_detail jsonb;

-- Keep the original account lock, validation, cash allocation and retry rules.
create function public.contact_invoice_workspace(p_tenant uuid, p_account uuid, p_actor uuid, p_action jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  result jsonb;
  existing jsonb;
  target uuid := (p_action->>'id')::uuid;
begin
  if p_action->>'kind' = 'create' then
    perform pg_advisory_xact_lock(hashtextextended(p_tenant::text || p_account::text, 0));
    select invoice_detail into existing from public.contact_charges
      where tenant_id=p_tenant and account_id=p_account and id=target;
    if found and existing is distinct from p_action->'detail' then
      raise exception 'conflicting invoice retry' using errcode='P0001';
    end if;
  end if;
  result := public.contact_billing(p_tenant,p_account,p_actor,p_action);
  if p_action->>'kind' = 'create' and p_action ? 'detail' then
    update public.contact_charges set invoice_detail=p_action->'detail'
      where tenant_id=p_tenant and account_id=p_account and id=target and invoice_detail is null;
  end if;
  return result || jsonb_build_object('detailed',true,
    'charges',coalesce((select jsonb_agg(case when c.invoice_detail is null then entry else
      entry || jsonb_build_object('detail',c.invoice_detail) end order by pos)
      from jsonb_array_elements(result->'charges') with ordinality as lines(entry,pos)
      join public.contact_charges c on c.tenant_id=p_tenant and c.account_id=p_account and c.id=(entry->>'id')::uuid),'[]'::jsonb),
    'transactions',coalesce((select jsonb_agg(jsonb_build_object('id',a.receipt_id,'charge',a.charge_id,
      'date',r.received_at,'cents',a.cents) order by r.received_at desc,a.charge_id)
      from public.contact_cash_allocations a join public.contact_cash_receipts r
      on (r.tenant_id,r.account_id,r.id)=(a.tenant_id,a.account_id,a.receipt_id)
      where a.tenant_id=p_tenant and a.account_id=p_account),'[]'::jsonb));
end $$;
revoke all on function public.contact_invoice_workspace(uuid,uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.contact_invoice_workspace(uuid,uuid,uuid,jsonb) to service_role;
commit;
