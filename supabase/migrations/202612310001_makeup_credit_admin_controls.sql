-- Admin makeup credit cleanup controls: set expiration date or remove an unused credit.
-- Staff-only (owner or admin with calendar.correct). Preserves closed table posture and audit history.
begin;

create table if not exists public.makeup_credit_admin_events (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  credit_id uuid not null references public.makeup_credits(id) on delete cascade,
  account_id uuid references public.accounts(id) on delete set null,
  actor_membership_id uuid not null,
  actor_source text not null check (actor_source in ('supabase', 'legacy')),
  action text not null check (action in ('set_expiry', 'remove')),
  previous_status text not null,
  new_status text not null,
  previous_expires_at timestamptz,
  new_expires_at timestamptz,
  note text check (note is null or length(btrim(note)) between 1 and 400),
  recorded_at timestamptz not null default clock_timestamp()
);

create index if not exists makeup_credit_admin_events_credit_idx
  on public.makeup_credit_admin_events (tenant_id, credit_id, recorded_at desc);

alter table public.makeup_credit_admin_events enable row level security;
revoke all on public.makeup_credit_admin_events from public, anon, authenticated, service_role;

create or replace function public.manage_makeup_credit(
  p_tenant uuid,
  p_member uuid,
  p_source text,
  p_login uuid,
  p_credit uuid,
  p_action text,
  p_expires_date date default null,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role_key text;
  v_credit public.makeup_credits%rowtype;
  v_account_id uuid;
  v_timezone text;
  v_today date;
  v_new_expires timestamptz;
  v_new_status text;
  v_clean_note text;
begin
  if p_source is null or p_source not in ('supabase', 'legacy')
     or p_action is null or p_action not in ('set_expiry', 'remove')
     or p_credit is null then
    raise insufficient_privilege;
  end if;

  select r.key
    into v_role_key
  from public.tenant_memberships m
  join public.roles r on r.id = m.role_id and r.tenant_id = m.tenant_id
  where m.tenant_id = p_tenant
    and m.id = p_member
    and (
      (p_source = 'supabase' and m.status = 'active' and p_login = m.auth_user_id)
      or (p_source = 'legacy' and m.legacy_access_enabled and m.status in ('active', 'invited', 'unclaimed'))
    )
  for share of m, r;

  if not found or v_role_key not in ('owner', 'admin') then
    raise insufficient_privilege;
  end if;

  perform public.operational_calendar_corrector(p_tenant, p_member, p_source);

  select c.*, st.account_id, coalesce(nullif(btrim(s.timezone), ''), 'America/Los_Angeles')
    into v_credit.id, v_credit.tenant_id, v_credit.student_id, v_credit.enrollment_id,
         v_credit.source_occurrence_id, v_credit.source_series_id, v_credit.source_change_id,
         v_credit.reason, v_credit.policy_source, v_credit.notice_hours, v_credit.status,
         v_credit.earned_at, v_credit.expires_at, v_credit.booked_occurrence_id,
         v_account_id, v_timezone
  from public.makeup_credits c
  join public.students st on st.tenant_id = c.tenant_id and st.id = c.student_id
  left join public.operational_calendar_series s
    on s.tenant_id = c.tenant_id and s.id = c.source_series_id
  where c.tenant_id = p_tenant
    and c.id = p_credit
  for update of c;

  if not found then
    raise exception 'Makeup credit not found' using errcode = 'P0002';
  end if;

  if v_credit.status <> 'available' or v_credit.booked_occurrence_id is not null then
    raise exception 'Only unused makeup credits can be changed here' using errcode = 'PT409';
  end if;

  v_clean_note := nullif(left(btrim(coalesce(p_note, '')), 400), '');

  if p_action = 'set_expiry' then
    if p_expires_date is null then
      raise exception 'Choose an expiration date' using errcode = '22007';
    end if;
    if not exists (select 1 from pg_catalog.pg_timezone_names where name = v_timezone) then
      v_timezone := 'America/Los_Angeles';
    end if;
    v_today := (now() at time zone v_timezone)::date;
    if p_expires_date < v_today then
      raise exception 'Expiration date must be today or later' using errcode = '22007';
    end if;

    v_new_expires := ((p_expires_date::text || ' 23:59:59')::timestamp at time zone v_timezone);
    v_new_status := 'available';

    update public.makeup_credits
       set expires_at = v_new_expires
     where tenant_id = p_tenant and id = p_credit;
  else
    v_new_expires := v_credit.expires_at;
    v_new_status := 'forfeited';

    update public.makeup_credits
       set status = 'forfeited',
           reason = case
             when v_clean_note is not null then left('Removed by admin: ' || v_clean_note, 2000)
             else 'Removed by admin'
           end
     where tenant_id = p_tenant and id = p_credit;
  end if;

  insert into public.makeup_credit_admin_events (
    tenant_id, credit_id, account_id, actor_membership_id, actor_source, action,
    previous_status, new_status, previous_expires_at, new_expires_at, note
  ) values (
    p_tenant, p_credit, v_account_id, p_member, p_source, p_action,
    v_credit.status, v_new_status, v_credit.expires_at, v_new_expires, v_clean_note
  );

  return jsonb_build_object(
    'credit', p_credit,
    'action', p_action,
    'status', v_new_status,
    'expires', v_new_expires
  );
end;
$$;

revoke all on function public.manage_makeup_credit(uuid, uuid, text, uuid, uuid, text, date, text)
  from public, anon, authenticated;
grant execute on function public.manage_makeup_credit(uuid, uuid, text, uuid, uuid, text, date, text)
  to service_role;

commit;
