-- Discarding an enrollment that will not be finished. Membership is the only requirement: any member
-- of the school may remove a draft, which is the owner's decision recorded on ODE-71.
--
-- The table is closed to the application role, so this is another security-definer function rather
-- than a grant. Deleting a draft that is already gone is not an error: the outcome is the same.

create or replace function public.native_enrollment_draft_delete(
  p_tenant uuid,
  p_actor uuid,
  p_auth_source text,
  p_draft_id uuid
) returns void
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $$
begin
  perform public.operational_enrollment_member(p_tenant, p_actor, p_auth_source);
  delete from public.native_enrollment_drafts
  where tenant_id = p_tenant and id = p_draft_id;
end;
$$;

revoke all on function public.native_enrollment_draft_delete(uuid, uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.native_enrollment_draft_delete(uuid, uuid, text, uuid) to service_role;
