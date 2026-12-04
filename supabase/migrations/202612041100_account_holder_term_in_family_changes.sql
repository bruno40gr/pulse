-- One term: the adult on an account is the account holder. This function still wrote
-- 'Account manager' into account_holders.relationship, so every holder added from the
-- family panel carried the retired label.
--
-- Nothing else changes: an existing person is linked non-primary, the primary holder
-- cannot be unlinked here, and each operation id stays idempotent.
create or replace function public.change_account_manager(p_tenant uuid, p_actor uuid, p_operation uuid, p_change jsonb)
returns jsonb
language plpgsql
set search_path to 'public'
as $function$
DECLARE previous contact_family_operations; account uuid := (p_change->>'account_id')::uuid;
  person uuid := (p_change->>'person_id')::uuid; action text := p_change->>'kind';
  fields jsonb := p_change->'fields'; answer jsonb;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(p_tenant::text,210004));
  SELECT * INTO previous FROM contact_family_operations WHERE tenant_id=p_tenant AND operation_id=p_operation;
  IF FOUND THEN
    IF previous.actor_id<>p_actor OR previous.change<>p_change THEN RAISE EXCEPTION 'Operation changed'; END IF;
    RETURN previous.result;
  END IF;
  IF NOT EXISTS(SELECT 1 FROM accounts WHERE tenant_id=p_tenant AND id=account) THEN RAISE EXCEPTION 'Account unavailable'; END IF;
  IF action IS NULL OR action NOT IN ('manager-link','manager-create','manager-unlink') THEN RAISE EXCEPTION 'Invalid manager action'; END IF;
  IF action='manager-create' THEN
    IF coalesce(trim(fields->>'first_name'),'')='' OR coalesce(trim(fields->>'last_name'),'')='' THEN RAISE EXCEPTION 'Name required'; END IF;
    INSERT INTO people(tenant_id,first_name,last_name,email,phone,date_of_birth)
      VALUES(p_tenant,fields->>'first_name',fields->>'last_name',nullif(fields->>'email',''),nullif(fields->>'phone',''),nullif(fields->>'date_of_birth','')::date)
      RETURNING id INTO person;
  END IF;
  IF person IS NULL OR NOT EXISTS(SELECT 1 FROM people WHERE tenant_id=p_tenant AND id=person) THEN RAISE EXCEPTION 'Person unavailable'; END IF;
  IF action='manager-unlink' THEN
    IF EXISTS(SELECT 1 FROM account_holders WHERE tenant_id=p_tenant AND account_id=account AND person_id=person AND is_primary) THEN
      RAISE EXCEPTION 'Primary account holder cannot be removed here';
    END IF;
    DELETE FROM account_holders WHERE tenant_id=p_tenant AND account_id=account AND person_id=person AND NOT coalesce(is_primary,false);
  ELSE
    IF NOT EXISTS(SELECT 1 FROM account_holders WHERE tenant_id=p_tenant AND account_id=account AND person_id=person) THEN
      INSERT INTO account_holders(tenant_id,account_id,person_id,relationship,is_primary)
        VALUES(p_tenant,account,person,'Account holder',false);
    END IF;
  END IF;
  answer := jsonb_build_object('saved',true,'accountId',account,'personId',person);
  INSERT INTO contact_family_operations VALUES(p_tenant,p_operation,p_actor,p_change,answer,now());
  RETURN answer;
END;
$function$;
