-- Isolated OAuth grant storage. Only the server's service role can access these tables.
-- Do not apply to production until release approval and independent security review.
create table public.mcp_oauth_grants (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  subject uuid not null references auth.users(id) on delete cascade,
  client_id text not null,
  redirect_uri text not null,
  challenge text not null,
  code_hash text unique,
  code_expires_at timestamptz not null,
  access_hash text unique,
  access_issued_at timestamptz,
  access_expires_at timestamptz,
  refresh_hash text unique,
  grant_expires_at timestamptz not null default now() + interval '24 hours',
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);
create table public.mcp_oauth_used_refresh (
  hash text primary key,
  grant_id uuid not null references public.mcp_oauth_grants(id) on delete cascade
);
create table public.mcp_oauth_limits (
  bucket text not null,
  minute timestamptz not null,
  count integer not null,
  primary key (bucket, minute)
);
create table public.mcp_read_audit (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  membership_id uuid not null references public.tenant_memberships(id) on delete cascade,
  request_id uuid not null,
  tool text not null,
  outcome text not null,
  occurred_at timestamptz not null default now()
);
alter table public.mcp_oauth_grants enable row level security;
alter table public.mcp_oauth_used_refresh enable row level security;
alter table public.mcp_oauth_limits enable row level security;
alter table public.mcp_read_audit enable row level security;
revoke all on public.mcp_oauth_grants,public.mcp_oauth_used_refresh,public.mcp_oauth_limits,public.mcp_read_audit from public,anon,authenticated;
grant select,insert,update,delete on public.mcp_oauth_grants,public.mcp_oauth_used_refresh,public.mcp_oauth_limits to service_role;
grant insert on public.mcp_read_audit to service_role;
create index mcp_oauth_grants_expiry on public.mcp_oauth_grants(grant_expires_at);
create index mcp_read_audit_tenant_time on public.mcp_read_audit(tenant_id,occurred_at);

create function public.mcp_oauth_limit(p_bucket text,p_limit integer)
returns boolean language sql security invoker set search_path = '' as $$
  insert into public.mcp_oauth_limits as l(bucket,minute,count)
  values(p_bucket,date_trunc('minute',now()),1)
  on conflict(bucket,minute) do update set count=l.count+1
  returning count<=p_limit;
$$;
revoke all on function public.mcp_oauth_limit(text,integer) from public,anon,authenticated;
grant execute on function public.mcp_oauth_limit(text,integer) to service_role;

-- Row-level lock makes code redemption and refresh rotation single-use, including concurrent requests.
create function public.mcp_oauth_exchange(p_tenant uuid,p_client text,p_kind text,p_hash text,p_challenge text,p_redirect text,p_access text,p_refresh text)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare g public.mcp_oauth_grants%rowtype;
begin
  if p_kind='authorization_code' then
    select * into g from public.mcp_oauth_grants
      where tenant_id=p_tenant and client_id=p_client and code_hash=p_hash
      and challenge=p_challenge and redirect_uri=p_redirect and code_expires_at>now()
      and revoked_at is null and grant_expires_at>now() for update;
  elsif p_kind='refresh_token' then
    select * into g from public.mcp_oauth_grants
      where tenant_id=p_tenant and client_id=p_client and refresh_hash=p_hash
      and revoked_at is null and grant_expires_at>now() for update;
    if not found then
      update public.mcp_oauth_grants set revoked_at=now()
      where tenant_id=p_tenant and client_id=p_client and revoked_at is null
      and id in(select grant_id from public.mcp_oauth_used_refresh where hash=p_hash);
      return null;
    end if;
  else return null;
  end if;
  if not found then return null; end if;
  if p_kind='refresh_token' then
    insert into public.mcp_oauth_used_refresh(hash,grant_id) values(p_hash,g.id);
  end if;
  update public.mcp_oauth_grants set code_hash=null,access_hash=p_access,refresh_hash=p_refresh,
    access_issued_at=now(),access_expires_at=least(now()+interval '10 minutes',g.grant_expires_at)
    where id=g.id;
  return g.subject;
end;
$$;
revoke all on function public.mcp_oauth_exchange(uuid,text,text,text,text,text,text,text) from public,anon,authenticated;
grant execute on function public.mcp_oauth_exchange(uuid,text,text,text,text,text,text,text) to service_role;
