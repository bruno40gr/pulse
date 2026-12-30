-- Contacts › ODE-120. Incremental installation after verified manual payments.
-- Keep the deployed payments, terms and tuition checks in the call path.
begin;
set local lock_timeout='5s';
do $$
begin
  if to_regprocedure('public.write_verified_invoice(uuid,uuid,uuid,jsonb)') is null
    or to_regclass('public.contact_manual_returns') is null
    or to_regclass('public.service_invoice_payers') is null
    then raise exception 'Verified billing prerequisites missing'; end if;
end $$;
alter table public.contact_charges add column invoice_recipient jsonb;
alter function public.contact_invoice_workspace(uuid,uuid,uuid,jsonb) rename to contact_invoice_before_recipients;
revoke all on function public.contact_invoice_before_recipients(uuid,uuid,uuid,jsonb) from public,anon,authenticated,service_role;

create or replace function public.contact_invoice_workspace(p_tenant uuid, p_account uuid, p_actor uuid, p_action jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  result jsonb;
  target uuid := (p_action->>'id')::uuid;
  prior public.contact_charges;
  selected uuid;
  recipient jsonb;
begin
  if p_action->>'kind' in ('create','issue') then
    perform public.operational_onboarding_owner(p_tenant,p_actor,'supabase');
    perform pg_advisory_xact_lock(hashtextextended(p_tenant::text || p_account::text, 0));
    select * into prior from public.contact_charges
      where tenant_id=p_tenant and account_id=p_account and id=target for update;
    selected:=(p_action->>'payerId')::uuid;
    if prior.id is not null and (p_action->>'kind'='create' or (prior.issued_at is not null and selected is not null)) and
        (prior.invoice_recipient->>'id') is distinct from selected::text then
      raise exception 'Conflicting invoice recipient' using errcode='P0001';
    end if;
    if prior.invoice_recipient is not null then
      if selected is not null and selected::text is distinct from prior.invoice_recipient->>'id' then
        raise exception 'Conflicting invoice recipient' using errcode='P0001';
      end if;
      selected:=(prior.invoice_recipient->>'id')::uuid;
    end if;
    if selected is not null then
      if prior.invoice_detail#>>'{serviceRecipient,id}' is not null or p_action#>>'{detail,serviceRecipient,id}' is not null
        then raise exception 'Conflicting invoice recipient' using errcode='P0001'; end if;
      select jsonb_build_object('id',v.person_id,'name',btrim(concat_ws(' ',p.first_name,p.last_name)))
        into recipient from public.service_invoice_payers v
        join public.account_holders h using(tenant_id,account_id,person_id)
        join public.people p on p.tenant_id=v.tenant_id and p.id=v.person_id
        where v.tenant_id=p_tenant and v.account_id=p_account and v.person_id=selected
          and v.revoked_at is null and v.verified_at<=now() for share of v,h,p;
      if not found or recipient->>'name'='' then raise exception 'Verified recipient required' using errcode='PT403'; end if;
    end if;
  end if;
  result:=public.contact_invoice_before_recipients(p_tenant,p_account,p_actor,p_action);
  if recipient is not null and prior.invoice_recipient is null then
    update public.contact_charges set invoice_recipient=recipient where tenant_id=p_tenant and account_id=p_account
      and id=target and invoice_recipient is null;
    if not found then raise exception 'Invoice recipient changed' using errcode='P0001'; end if;
  end if;
  return result || jsonb_build_object('canBillTo',true,'charges',coalesce((
    select jsonb_agg(entry || case when c.invoice_recipient is null then '{}'::jsonb else jsonb_build_object(
      'payerId',c.invoice_recipient->>'id','recipient',c.invoice_recipient->>'name') end order by pos)
    from jsonb_array_elements(result->'charges') with ordinality as lines(entry,pos)
    join public.contact_charges c on (c.tenant_id,c.account_id,c.id)=(p_tenant,p_account,(entry->>'id')::uuid)
  ),'[]'::jsonb));
end $$;
revoke all on function public.contact_invoice_workspace(uuid,uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.contact_invoice_workspace(uuid,uuid,uuid,jsonb) to service_role;

-- A server running older billing SQL must never silently drop a selected recipient.
create function public.write_addressed_invoice(p_tenant uuid,p_account uuid,p_actor uuid,p_action jsonb)
returns jsonb language sql security definer set search_path='' as $$
  select public.write_verified_invoice(p_tenant,p_account,p_actor,p_action)
$$;
revoke all on function public.write_addressed_invoice(uuid,uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.write_addressed_invoice(uuid,uuid,uuid,jsonb) to service_role;
commit;
