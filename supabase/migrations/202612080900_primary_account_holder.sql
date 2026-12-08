-- Move the primary flag to another existing holder, and follow it with their contact details.
--
-- Until now `is_primary` was set once: the first holder linked to an account became primary,
-- the primary row has no menu, and `change_account_manager` only supports link, create and
-- unlink. So a school could never correct it, even when the wrong adult was recorded first.
--
-- Owner decision, 8 December 2026: promoting a holder also moves that person's phone and
-- email onto the account, because the account's stored contact is what the family card and
-- messaging destinations read. A blank person field never erases a stored value.
--
-- Guarantees: only an existing holder on that account can be promoted, a minor is refused
-- (the table trigger refuses it too), and the swap is atomic so an account is never left
-- without a primary.
begin;

create or replace function public.set_primary_account_holder(
  p_tenant uuid,
  p_actor uuid,
  p_operation uuid,
  p_account uuid,
  p_person uuid
) returns jsonb
language plpgsql
set search_path = public
as $$
declare
  previous contact_family_operations;
  target people;
  v_phone text;
  v_email text;
  answer jsonb;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_tenant::text, 210005));

  select * into previous from contact_family_operations
   where tenant_id = p_tenant and operation_id = p_operation;
  if found then
    if previous.actor_id <> p_actor then raise exception 'Operation changed'; end if;
    return previous.result;
  end if;

  if not exists (select 1 from accounts where tenant_id = p_tenant and id = p_account) then
    raise exception 'Account unavailable';
  end if;
  select * into target from people where tenant_id = p_tenant and id = p_person;
  if not found then raise exception 'Person unavailable'; end if;
  if not exists (select 1 from account_holders where account_id = p_account and person_id = p_person) then
    raise exception 'Not an account holder';
  end if;
  if exists (select 1 from students where person_id = p_person and is_minor is true) then
    raise exception 'Only an adult can be an account holder';
  end if;

  -- One statement so the account never sits without a primary, even if this fails midway.
  update account_holders set is_primary = (person_id = p_person) where account_id = p_account;

  v_phone := nullif(btrim(coalesce(target.phone, '')), '');
  v_email := nullif(btrim(coalesce(target.email, '')), '');
  update accounts
     set phone = coalesce(v_phone, phone),
         email = coalesce(v_email, email),
         updated_at = now()
   where tenant_id = p_tenant and id = p_account;

  answer := jsonb_build_object('saved', true, 'personId', p_person,
    'phoneCopied', v_phone is not null, 'emailCopied', v_email is not null);
  insert into contact_family_operations
    values (p_tenant, p_operation, p_actor,
      jsonb_build_object('kind', 'manager-primary', 'account_id', p_account, 'person_id', p_person),
      answer, now());
  return answer;
end;
$$;

revoke all on function public.set_primary_account_holder(uuid, uuid, uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.set_primary_account_holder(uuid, uuid, uuid, uuid, uuid) to service_role;

commit;
