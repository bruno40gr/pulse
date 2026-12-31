-- Additive idempotent install for Billing › ODE-119 (booking invoices & service orders).
-- Preserves existing service_invoice_payers, service_invoice_payer_events, and 7-argument booking_cancellation_preview.
begin;

create or replace function public.service_invoice_payer_options(p_tenant uuid, p_accounts uuid[])
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(account_id, options), '{}'::jsonb) from (
    select account_id, jsonb_agg(jsonb_build_object('id', person_id, 'name', label) order by label, person_id) options
    from (
      select r.account_id, r.person_id, nullif(btrim(concat_ws(' ', p.first_name, p.last_name)), '') label
      from public.service_invoice_payers r
      join public.accounts a on a.id = r.account_id and a.tenant_id = r.tenant_id
      join public.people p on p.id = r.person_id and p.tenant_id = r.tenant_id
      where r.tenant_id = p_tenant and r.account_id = any(p_accounts)
        and r.revoked_at is null and r.verified_at <= now()
    ) names group by account_id
  ) grouped
$$;
revoke all on function public.service_invoice_payer_options(uuid, uuid[]) from public, anon, authenticated;
grant execute on function public.service_invoice_payer_options(uuid, uuid[]) to service_role;

create or replace function public.service_invoice_recipient(p_tenant uuid, p_account uuid, p_payer text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare recipient jsonb;
begin
  perform 1 from public.service_invoice_payers
    where tenant_id = p_tenant and account_id = p_account and revoked_at is null and verified_at <= now()
    order by person_id for share;
  if not found and p_payer is null then return null; end if;
  select opt into recipient from jsonb_array_elements(
    public.service_invoice_payer_options(p_tenant, array[p_account])->(p_account::text)
  ) opt where opt->>'id' = p_payer and opt->>'name' is not null;
  if recipient is null then raise exception 'check invoice payer' using errcode = 'PT412'; end if;
  return recipient;
end $$;
revoke all on function public.service_invoice_recipient(uuid, uuid, text) from public, anon, authenticated, service_role;

create table if not exists public.booking_invoices (
  tenant_id uuid not null,
  booking_id text not null,
  service_id text not null,
  account_id uuid not null,
  invoice_id uuid not null,
  booking jsonb not null,
  primary key (tenant_id, booking_id),
  unique (tenant_id, account_id, invoice_id),
  foreign key (tenant_id, account_id, invoice_id) references public.contact_charges(tenant_id, account_id, id)
);
alter table public.booking_invoices enable row level security;
revoke all on public.booking_invoices from public, anon, authenticated;

create or replace function public.guard_invoiced_bookings() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (
    select 1 from public.booking_invoices i where i.tenant_id = old.tenant_id and
    (select count(*) <> 1 or bool_or(
      (b - array['time', 'teacherId', 'teacherName', 'notes']) is distinct from
      (i.booking - array['time', 'teacherId', 'teacherName', 'notes']))
     from jsonb_array_elements(new.state#>'{snapshot,data,calendarBookings}') b
     where b->>'id' = i.booking_id)
  ) then raise exception 'booking already invoiced' using errcode = 'PT409'; end if;
  return new;
end $$;
revoke all on function public.guard_invoiced_bookings() from public, anon, authenticated;
drop trigger if exists preserve_booking_invoices on public.academy_workspaces;
create trigger preserve_booking_invoices before update of state on public.academy_workspaces
for each row execute function public.guard_invoiced_bookings();

create or replace function public.save_invoiced_booking(
  p_tenant uuid, p_actor uuid, p_auth_source text, p_revision bigint, p_state jsonb, p_charge jsonb
)
returns jsonb language plpgsql security definer set search_path = '' as $$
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
  select state into previous from public.academy_workspaces where tenant_id = p_tenant and revision = p_revision;
  if not found then return jsonb_build_object('conflict', true); end if;
  result := public.save_authorized_academy_workspace(p_tenant, p_actor, p_auth_source, p_revision, p_state);
  if result->>'conflict' = 'true' then return result; end if;
  if (result->>'revision')::bigint is distinct from p_revision + 1 or p_auth_source is distinct from 'supabase' or not exists (
    select 1 from public.tenant_memberships m join public.roles r on r.tenant_id = m.tenant_id and r.id = m.role_id
    where m.tenant_id = p_tenant and m.id = p_actor and m.status = 'active' and r.key = 'owner'
  ) then raise exception 'owner required' using errcode = '42501'; end if;
  if previous->'setup' is distinct from p_state->'setup' or exists (
    select 1 from jsonb_array_elements(previous#>'{snapshot,data,calendarBookings}') b where b->>'id' = booking_key
  ) then raise exception 'existing booking or stale setup' using errcode = 'PT409'; end if;
  select b into strict booking from jsonb_array_elements(p_state#>'{snapshot,data,calendarBookings}') b where b->>'id' = booking_key;
  if (((booking->>'kind' in ('studio', 'rehearsal')) or (booking->>'kind' = 'service' and booking->>'serviceId' = p_charge->>'service' and length(p_charge->>'service') > 0)) and booking->>'repeat' = 'once' and booking->>'status' = 'Scheduled'
      and amount > 0 and length(label) between 1 and 120) is not true then raise exception 'invalid booking'; end if;
  perform public.contact_invoice_workspace(p_tenant, account, p_actor, jsonb_build_object(
    'kind', 'create', 'id', invoice, 'student', null, 'draft', false, 'description', label, 'cents', amount,
    'credit', 0, 'due', p_charge->>'due', 'detail', jsonb_build_object('message', '', 'serviceRecipient',
      public.service_invoice_recipient(p_tenant, account, p_charge->>'payer'), 'fields', jsonb_build_array(
      jsonb_build_object('label', 'Booking date', 'value', booking->>'date')),
      'lines', jsonb_build_array(jsonb_build_object('description', label, 'quantity', 1, 'rate', amount)))));
  insert into public.booking_invoices values (p_tenant, booking_key, p_charge->>'service', account, invoice, booking);
  return result;
end $$;
revoke all on function public.save_invoiced_booking(uuid, uuid, text, bigint, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.save_invoiced_booking(uuid, uuid, text, bigint, jsonb, jsonb) to service_role;

-- Uses the 7-argument booking_cancellation_preview and requires staff review when any earlier manual return exists.
create or replace function public.booking_invoice_review(p_tenant uuid, p_booking text, p_actor uuid, p_auth_source text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  result jsonb;
  owner_access boolean;
  service_key text;
  inv_account uuid;
  inv_id uuid;
  has_prior_return boolean := false;
begin
  select r.key = 'owner' and p_auth_source = 'supabase' into owner_access
  from public.tenant_memberships m join public.roles r on r.tenant_id = m.tenant_id and r.id = m.role_id
  where m.id = p_actor and m.tenant_id = p_tenant and m.status = 'active';
  if not found then raise exception 'No membership' using errcode = '42501'; end if;

  select case when owner_access then jsonb_build_object(
      'linked', true, 'amount', c.cents - c.credit, 'paid', coalesce((
        select sum(a.cents) from public.contact_cash_allocations a
        where (a.tenant_id, a.account_id, a.charge_id) = (i.tenant_id, i.account_id, i.invoice_id)
      ), 0))
    else jsonb_build_object('linked', true) end,
    i.service_id, i.account_id, i.invoice_id
    into result, service_key, inv_account, inv_id
  from public.booking_invoices i
  join public.contact_charges c on (c.tenant_id, c.account_id, c.id) = (i.tenant_id, i.account_id, i.invoice_id)
  where i.tenant_id = p_tenant and i.booking_id = p_booking;

  if owner_access and result->>'linked' = 'true' then
    select exists (
      select 1 from public.contact_manual_returns r
      where r.tenant_id = p_tenant and r.account_id = inv_account and r.charge_id = inv_id
    ) into has_prior_return;

    if has_prior_return then
      result := result || jsonb_build_object('cancellation', '{"action":"review"}'::jsonb);
    else
      result := result || jsonb_build_object('cancellation', public.booking_cancellation_preview(
        (select state from public.academy_workspaces where tenant_id = p_tenant),
        p_booking, service_key, (result->>'amount')::bigint, (result->>'paid')::bigint, statement_timestamp(), false));
    end if;
  end if;
  return coalesce(result, jsonb_build_object('linked', false));
end $$;
revoke all on function public.booking_invoice_review(uuid, text, uuid, text) from public, anon, authenticated;
grant execute on function public.booking_invoice_review(uuid, text, uuid, text) to service_role;

create table if not exists public.service_orders (
  tenant_id uuid not null,
  id uuid not null,
  account_id uuid not null references public.accounts(id),
  service_id text not null,
  description text not null,
  staff_id text,
  staff_name text,
  basis text not null check (basis in ('fixed', 'hour', 'day')),
  timing text not null check (timing in ('booking', 'completion', 'manual')),
  quantity integer not null check (quantity > 0),
  rate integer not null check (rate > 0),
  cents integer not null check (cents between 1 and 999999999),
  created_by uuid not null,
  created_at timestamptz not null default now(),
  payer_id uuid,
  payer_revision uuid,
  completed_by uuid,
  completed_at timestamptz,
  invoice_id uuid,
  request jsonb not null,
  primary key (tenant_id, id),
  unique (tenant_id, account_id, invoice_id),
  foreign key (tenant_id, account_id, invoice_id) references public.contact_charges(tenant_id, account_id, id)
);
alter table public.service_orders enable row level security;
revoke all on public.service_orders from public, anon, authenticated, service_role;
grant select on public.service_orders to service_role;

create table if not exists public.service_order_payer_changes (
  revision uuid primary key,
  tenant_id uuid not null,
  order_id uuid not null,
  prior_payer uuid,
  payer_id uuid not null,
  changed_by uuid not null,
  changed_at timestamptz not null default clock_timestamp(),
  foreign key (tenant_id, order_id) references public.service_orders(tenant_id, id)
);
alter table public.service_order_payer_changes enable row level security;
revoke all on public.service_order_payer_changes from public, anon, authenticated, service_role;

create or replace function public.service_order_action(p_tenant uuid, p_actor uuid, p_auth_source text, p_action jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  key_id uuid := (p_action->>'id')::uuid;
  op text := p_action->>'op';
  item public.service_orders%rowtype;
  setup jsonb;
  svc jsonb;
  staff text;
  qty integer;
  rate_cents bigint;
  total bigint;
  zone text;
  issue boolean := false;
  label text;
begin
  if p_auth_source is distinct from 'supabase' or not exists (
    select 1 from public.tenant_memberships m join public.roles r on (m.tenant_id, m.role_id) = (r.tenant_id, r.id)
    where m.id = p_actor and m.tenant_id = p_tenant and m.status = 'active' and r.key = 'owner'
  ) then raise insufficient_privilege; end if;
  if key_id is null or op is null or op not in ('create', 'complete', 'issue', 'reassign') then raise exception 'invalid action'; end if;
  perform pg_advisory_xact_lock(hashtextextended('order:' || p_tenant::text || key_id::text, 0));
  select * into item from public.service_orders where tenant_id = p_tenant and id = key_id for update;
  if found and op = 'create' then
    if item.request is distinct from p_action then raise exception 'conflicting retry' using errcode = 'PT409'; end if;
  elsif op = 'create' then
    select state->'setup' into strict setup from public.academy_workspaces where tenant_id = p_tenant for share;
    select s->'values' into strict svc from jsonb_array_elements(setup->'services') s where s->>'id' = p_action->>'service';
    if (svc->>'bookingKind' = 'order' and svc->>'enabled' is distinct from 'No'
        and length(trim(svc->>'name')) between 1 and 90 and svc->>'orderRate' ~ '^[0-9]{1,7}([.][0-9]{1,2})?$'
        and svc->>'orderBasis' in ('fixed', 'hour', 'day') and svc->>'invoiceTiming' in ('booking', 'completion', 'manual')
        and svc->>'orderBasis' = p_action->>'basis' and svc->>'invoiceTiming' = p_action->>'timing'
        and svc->>'name' = p_action->>'name' and p_action->>'quantity' ~ '^[1-9][0-9]{0,5}$') is not true
        then raise exception 'check service' using errcode = 'PT409'; end if;
    qty := (p_action->>'quantity')::integer;
    rate_cents := ((svc->>'orderRate')::numeric * 100)::bigint;
    total := case svc->>'orderBasis' when 'hour' then round(rate_cents * qty / 60.0) else rate_cents * qty end;
    if (svc->>'orderBasis' = 'fixed' and qty <> 1) or total not between 1 and 999999999
       or total::text is distinct from p_action->>'cents' or rate_cents::text is distinct from p_action->>'rate'
       then raise exception 'check price' using errcode = 'PT409'; end if;
    perform 1 from public.accounts where tenant_id = p_tenant and id = (p_action->>'account')::uuid for share;
    if not found then raise no_data_found; end if;
    if nullif(p_action->>'staff', '') is not null then
      select t#>>'{values,name}' into strict staff from jsonb_array_elements(setup->'teachers') t
        where t->>'id' = p_action->>'staff' and t#>>'{values,enabled}' is distinct from 'No';
    end if;
    perform public.service_invoice_recipient(p_tenant, (p_action->>'account')::uuid, p_action->>'payer');
    insert into public.service_orders(tenant_id, id, account_id, service_id, description, staff_id, staff_name, basis, timing, quantity, rate, cents, created_by, request, payer_id)
    values (p_tenant, key_id, (p_action->>'account')::uuid, p_action->>'service', svc->>'name', nullif(p_action->>'staff', ''), staff,
       svc->>'orderBasis', svc->>'invoiceTiming', qty, rate_cents, total, p_actor, p_action, (p_action->>'payer')::uuid) returning * into item;
    issue := item.timing = 'booking';
  elsif item.id is null then raise no_data_found;
  elsif item.payer_revision::text is distinct from p_action->>'revision' then
    raise exception 'payer changed' using errcode = 'PT409';
  elsif op = 'reassign' then
    if item.invoice_id is not null then raise exception 'already invoiced' using errcode = 'PT409'; end if;
    if p_action->>'payer' is null then raise exception 'choose a payer' using errcode = 'PT412'; end if;
    perform public.service_invoice_recipient(p_tenant, item.account_id, p_action->>'payer');
    if item.payer_id is distinct from (p_action->>'payer')::uuid then
      item.payer_revision := gen_random_uuid();
      insert into public.service_order_payer_changes(revision, tenant_id, order_id, prior_payer, payer_id, changed_by)
        values (item.payer_revision, p_tenant, key_id, item.payer_id, (p_action->>'payer')::uuid, p_actor);
      update public.service_orders set payer_id = (p_action->>'payer')::uuid, payer_revision = item.payer_revision
        where tenant_id = p_tenant and id = key_id;
    end if;
  elsif op = 'complete' and item.completed_at is null then
    update public.service_orders set completed_at = now(), completed_by = p_actor where tenant_id = p_tenant and id = key_id;
    issue := item.timing = 'completion';
  elsif op = 'issue' then
    if item.timing <> 'manual' then raise exception 'wrong timing' using errcode = 'PT409'; end if;
    issue := true;
  end if;
  if issue and item.invoice_id is null then
    select state#>>'{setup,school,0,values,timezone}' into strict zone from public.academy_workspaces where tenant_id = p_tenant;
    if not exists(select 1 from pg_timezone_names where name = zone) then raise exception 'check school timezone' using errcode = 'PT409'; end if;
    item.invoice_id := gen_random_uuid();
    label := item.description || case item.basis when 'hour' then ' · ' || item.quantity || ' min' when 'day' then ' · ' || item.quantity || case when item.quantity = 1 then ' day' else ' days' end else '' end;
    perform public.contact_invoice_workspace(p_tenant, item.account_id, p_actor, jsonb_build_object(
      'kind', 'create', 'id', item.invoice_id, 'student', null, 'draft', false, 'description', label, 'cents', item.cents,
      'credit', 0, 'due', (now() at time zone zone)::date, 'detail', jsonb_build_object('message', '', 'serviceRecipient',
       public.service_invoice_recipient(p_tenant, item.account_id, item.payer_id::text), 'fields', '[]'::jsonb,
      'lines', jsonb_build_array(jsonb_build_object('description', label, 'quantity', 1, 'rate', item.cents)))));
    update public.service_orders set invoice_id = item.invoice_id where tenant_id = p_tenant and id = key_id;
  end if;
  return jsonb_build_object('id', key_id, 'invoice', item.invoice_id);
end $$;
revoke all on function public.service_order_action(uuid, uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.service_order_action(uuid, uuid, text, jsonb) to service_role;

commit;
