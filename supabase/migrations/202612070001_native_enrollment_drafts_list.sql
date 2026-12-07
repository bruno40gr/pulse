-- The enrolments in progress, for the school that owns them.
--
-- native_enrollment_drafts is closed to the application role on purpose: the gateway owns every read
-- and write. This follows the same rule rather than widening the grants - the caller is authorised with
-- the same helper the gateway uses, so the list can never show a school it did not prove membership of.
create or replace function public.native_enrollment_drafts_list(
  p_tenant uuid,
  p_actor uuid,
  p_auth_source text,
  p_limit integer default 100
) returns table (id uuid, revision bigint, updated_at timestamptz, record jsonb)
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $$
begin
  if current_setting('transaction_isolation') <> 'read committed' then
    raise exception 'Enrollment requires read committed isolation';
  end if;
  perform public.operational_onboarding_owner(p_tenant, p_actor, p_auth_source);
  return query
    select d.id, d.revision, d.updated_at, d.record
    from public.native_enrollment_drafts d
    where d.tenant_id = p_tenant
    order by d.updated_at desc
    limit greatest(1, least(coalesce(p_limit, 100), 200));
end;
$$;

revoke all on function public.native_enrollment_drafts_list(uuid, uuid, text, integer) from public, anon, authenticated;
grant execute on function public.native_enrollment_drafts_list(uuid, uuid, text, integer) to service_role;
