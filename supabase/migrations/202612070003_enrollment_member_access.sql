-- Enrolment is everyday operational work, so any active member of the school may use it. Until now
-- every enrolment function authorised through operational_onboarding_owner(), which requires
-- roles.key = 'owner'.
--
-- That function is left alone: invitations, calendar provisioning, terms and the school-setup
-- gateway all depend on the owner rule, and widening it would open those too. Enrolment gets its own
-- authoriser and the enrolment functions are pointed at it.
--
-- create_native_enrollment is not in that list: it authorises through the group and private
-- functions it delegates to, so it inherits the change.
--
-- The bodies are not retyped. Each function is read from the database with pg_get_functiondef() and
-- the authorisation call is swapped, so a definition that changed since the baseline is carried over
-- rather than reverted.

create or replace function public.operational_enrollment_member(p_tenant uuid, p_actor uuid, p_auth_source text)
returns void
language plpgsql
set search_path to 'pg_catalog', 'public'
as $$
begin
  if p_auth_source is null or p_auth_source not in ('supabase', 'legacy') or not exists (
    select 1
    from public.tenant_memberships m
    where m.id = p_actor
      and m.tenant_id = p_tenant
      and (
        (p_auth_source = 'supabase' and m.status = 'active')
        or (p_auth_source = 'legacy' and m.legacy_access_enabled is true and m.status in ('unclaimed', 'invited', 'active'))
      )
  ) then
    raise exception 'Enrolment requires a membership of this school';
  end if;
end;
$$;

revoke all on function public.operational_enrollment_member(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.operational_enrollment_member(uuid, uuid, text) to service_role;

do $$
declare
  target record;
  source text;
begin
  for target in
    select p.oid, p.proname, pg_get_function_identity_arguments(p.oid) as args
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in (
        'native_enrollment_gateway',
        'native_enrollment_inputs',
        'preview_native_enrollment',
        'create_native_group_enrollment',
        'create_native_private_enrollment',
        'native_enrollment_drafts_list'
      )
  loop
    source := pg_get_functiondef(target.oid);
    if position('public.operational_onboarding_owner(' in source) > 0 then
      execute replace(source, 'public.operational_onboarding_owner(', 'public.operational_enrollment_member(');
    elsif position('public.operational_enrollment_member(' in source) = 0 then
      raise exception 'no enrolment authorisation found in %.%', target.proname, target.args;
    end if;
  end loop;
end;
$$;

-- The enrolment picker reads the school's setup through the onboarding gateway, which was owner-only.
-- Reading setup is now a member action; writing it stays the owner's. One function, two checks.
do $$
declare
  target record;
  source text;
  original constant text := 'PERFORM public.operational_onboarding_owner(p_tenant,p_actor,p_auth_source)';
  replacement constant text :=
    'IF p_action = ''read'' THEN PERFORM public.operational_enrollment_member(p_tenant,p_actor,p_auth_source); ' ||
    'ELSE PERFORM public.operational_onboarding_owner(p_tenant,p_actor,p_auth_source); END IF';
  checks int;
begin
  for target in
    select p.oid, p.proname, pg_get_function_identity_arguments(p.oid) as args
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'operational_onboarding_gateway'
  loop
    source := pg_get_functiondef(target.oid);
    if position('public.operational_enrollment_member(' in source) > 0 then
      continue;
    end if;
    checks := (length(source) - length(replace(source, original, ''))) / length(original);
    if checks = 0 then
      raise exception 'the setup gateway no longer authorises where this migration expects';
    end if;
    execute replace(source, original, replacement);
  end loop;
end;
$$;
