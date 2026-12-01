BEGIN;

-- Existing-account payer support. A proposal may identify an account payer as
-- account:<uuid>; the writer uses that existing account and never creates a
-- person, account, family link or student contact value from an account summary.
DO $p$
DECLARE d text; o text;
BEGIN
  d := pg_get_functiondef('public.create_native_enrollment(uuid,uuid,text,jsonb)'::regprocedure);
  IF d LIKE '%Account payer requires an existing school account%' THEN RETURN; END IF;
  o := d;
  d := replace(d,
    'contact:=public.native_enrollment_person(p_tenant,p_proposal->''contact'');',
    'IF p_proposal#>>''{contact,id}'' LIKE ''account:%'' THEN account:=substring(p_proposal#>>''{contact,id}'' from 9)::uuid; IF NOT EXISTS(SELECT 1 FROM public.accounts WHERE tenant_id=p_tenant AND id=account) THEN RAISE EXCEPTION ''Account payer requires an existing school account''; END IF; contact:=NULL; ELSE contact:=public.native_enrollment_person(p_tenant,p_proposal->''contact''); END IF;');
  d := replace(d,
    'SELECT h.account_id INTO account FROM public.account_holders h JOIN public.accounts a ON a.id=h.account_id AND a.tenant_id=h.tenant_id WHERE h.tenant_id=p_tenant AND h.person_id=contact;',
    'IF account IS NULL THEN SELECT h.account_id INTO account FROM public.account_holders h JOIN public.accounts a ON a.id=h.account_id AND a.tenant_id=h.tenant_id WHERE h.tenant_id=p_tenant AND h.person_id=contact; END IF;');
  IF d = o THEN RAISE EXCEPTION 'Expected native enrollment contact block not found'; END IF;
  EXECUTE d;
END;
$p$;

COMMIT;
