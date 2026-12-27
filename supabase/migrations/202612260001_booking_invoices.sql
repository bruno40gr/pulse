-- Apply separately before enabling CONTACT_BOOKING_INVOICES_ENABLED.
begin;
-- A verified invoice recipient is not permission to debit a payment method.
-- No automatic enrolment from household membership or historical payments.
create table public.service_invoice_payers (
  tenant_id uuid not null,
  account_id uuid not null references public.accounts(id),
  person_id uuid not null references public.people(id),
  verified_at timestamptz not null,
  verified_by uuid not null,
  revoked_at timestamptz,
  primary key(tenant_id,account_id,person_id)
);
alter table public.service_invoice_payers enable row level security;
revoke all on public.service_invoice_payers from public,anon,authenticated,service_role;

create function public.service_invoice_payer_options(p_tenant uuid,p_accounts uuid[])
returns jsonb language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_object_agg(account_id,options),'{}'::jsonb) from (
    select account_id,jsonb_agg(jsonb_build_object('id',person_id,'name',label) order by label,person_id) options
    from (
      select r.account_id,r.person_id,nullif(btrim(concat_ws(' ',p.first_name,p.last_name)),'') label
      from public.service_invoice_payers r
      join public.accounts a on a.id=r.account_id and a.tenant_id=r.tenant_id
      join public.people p on p.id=r.person_id and p.tenant_id=r.tenant_id
      where r.tenant_id=p_tenant and r.account_id=any(p_accounts)
        and r.revoked_at is null and r.verified_at<=now()
    ) names group by account_id
  ) grouped
$$;
revoke all on function public.service_invoice_payer_options(uuid,uuid[]) from public,anon,authenticated;
grant execute on function public.service_invoice_payer_options(uuid,uuid[]) to service_role;

create function public.service_invoice_recipient(p_tenant uuid,p_account uuid,p_payer text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare recipient jsonb;
begin
  perform 1 from public.service_invoice_payers
    where tenant_id=p_tenant and account_id=p_account and revoked_at is null and verified_at<=now()
    order by person_id for share;
  if not found and p_payer is null then return null; end if;
  select opt into recipient from jsonb_array_elements(
    public.service_invoice_payer_options(p_tenant,array[p_account])->(p_account::text)
  ) opt where opt->>'id'=p_payer and opt->>'name' is not null;
  if recipient is null then raise exception 'check invoice payer' using errcode='PT412'; end if;
  return recipient;
end $$;
revoke all on function public.service_invoice_recipient(uuid,uuid,text) from public,anon,authenticated,service_role;

create table public.booking_invoices (
  tenant_id uuid not null,
  booking_id text not null,
  service_id text not null,
  account_id uuid not null,
  invoice_id uuid not null,
  booking jsonb not null,
  primary key (tenant_id,booking_id),
  unique (tenant_id,account_id,invoice_id),
  foreign key (tenant_id,account_id,invoice_id) references public.contact_charges(tenant_id,account_id,id)
);
alter table public.booking_invoices enable row level security;
revoke all on public.booking_invoices from public,anon,authenticated;

-- All workspace writers must preserve billed bookings. Moving the time or
-- changing the engineer is safe. Financial changes need a separate reversal.
create function public.guard_invoiced_bookings() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if exists (
    select 1 from public.booking_invoices i where i.tenant_id=old.tenant_id and
    (select count(*)<>1 or bool_or(
      (b - array['time','teacherId','teacherName','notes']) is distinct from
      (i.booking - array['time','teacherId','teacherName','notes']))
     from jsonb_array_elements(new.state#>'{snapshot,data,calendarBookings}') b
     where b->>'id'=i.booking_id)
  ) then raise exception 'booking already invoiced' using errcode='PT409'; end if;
  return new;
end $$;
revoke all on function public.guard_invoiced_bookings() from public,anon,authenticated;
create trigger preserve_booking_invoices before update of state on public.academy_workspaces
for each row execute function public.guard_invoiced_bookings();

create function public.save_invoiced_booking(p_tenant uuid,p_actor uuid,p_auth_source text,p_revision bigint,p_state jsonb,p_charge jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  previous jsonb;
  booking jsonb;
  booking_key text := p_charge->>'booking';
  account uuid := (p_charge->>'account')::uuid;
  invoice uuid := gen_random_uuid();
  amount integer := (p_charge->>'cents')::integer;
  label text := p_charge->>'description';
  result jsonb;
begin
  -- The ordinary writer takes the calendar/identity locks in its established
  -- order and performs the revision check. Any later error rolls it back.
  select state into previous from public.academy_workspaces where tenant_id=p_tenant and revision=p_revision;
  if not found then return jsonb_build_object('conflict',true); end if;
  result := public.save_authorized_academy_workspace(p_tenant,p_actor,p_auth_source,p_revision,p_state);
  if result->>'conflict'='true' then return result; end if;
  if (result->>'revision')::bigint is distinct from p_revision+1 or p_auth_source is distinct from 'supabase' or not exists (
    select 1 from public.tenant_memberships m join public.roles r on r.tenant_id=m.tenant_id and r.id=m.role_id
    where m.tenant_id=p_tenant and m.id=p_actor and m.status='active' and r.key='owner'
  ) then raise exception 'owner required' using errcode='42501'; end if;
  if previous->'setup' is distinct from p_state->'setup' or exists (
    select 1 from jsonb_array_elements(previous#>'{snapshot,data,calendarBookings}') b where b->>'id'=booking_key
  ) then raise exception 'existing booking or stale setup' using errcode='PT409'; end if;
  select b into strict booking from jsonb_array_elements(p_state#>'{snapshot,data,calendarBookings}') b where b->>'id'=booking_key;
  if (((booking->>'kind' in ('studio','rehearsal')) or (booking->>'kind'='service' and booking->>'serviceId'=p_charge->>'service' and length(p_charge->>'service')>0)) and booking->>'repeat'='once' and booking->>'status'='Scheduled'
      and amount>0 and length(label) between 1 and 120) is not true then raise exception 'invalid booking'; end if;
  perform public.contact_invoice_workspace(p_tenant,account,p_actor,jsonb_build_object(
    'kind','create','id',invoice,'student',null,'draft',false,'description',label,'cents',amount,
    'credit',0,'due',p_charge->>'due','detail',jsonb_build_object('message','','serviceRecipient',
      public.service_invoice_recipient(p_tenant,account,p_charge->>'payer'),'fields',jsonb_build_array(
      jsonb_build_object('label','Booking date','value',booking->>'date')),
      'lines',jsonb_build_array(jsonb_build_object('description',label,'quantity',1,'rate',amount)))));
  insert into public.booking_invoices values(p_tenant,booking_key,p_charge->>'service',account,invoice,booking);
  return result;
end $$;
revoke all on function public.save_invoiced_booking(uuid,uuid,text,bigint,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.save_invoiced_booking(uuid,uuid,text,bigint,jsonb,jsonb) to service_role;
commit;
