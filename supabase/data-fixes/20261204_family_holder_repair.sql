-- Family holder repair, 2026-12-04.
--
-- Findings (read-only, verified):
--   * Account f4755c9e "Nichole Vasquez" holds Catalina and Santi Vasquez and has NO holder.
--   * Account 04c23e6a "Catalina Vasquez" holds Daniel and Ignacio DELGADO, and its only
--     holder is Catalina Vasquez - a 5-year-old from a different family. The importer named
--     the account after the payer, so one family's payer became another family's holder.
--   * Adam Dreuth and Kimalea Gonzalez are adults; their students.is_minor flags were wrong
--     and have already been corrected (not repeated here).
--
-- Effect: the Vasquez family gets its parent as primary holder; the Delgado account gets an
-- adult holder and loses the unrelated child. No student moves account, nothing is deleted
-- except the wrong holder row.
--
-- Reviewed before running. Idempotent: every insert is guarded, the delete is targeted.

BEGIN;

-- 1. Nichole Vasquez exists as a person (she was only an account name).
INSERT INTO public.people (tenant_id, first_name, last_name, email, phone, custom_fields)
SELECT a.tenant_id, 'Nichole', 'Vasquez', a.email, a.phone, '{"source": "family-holder-repair"}'::jsonb
  FROM public.accounts a
 WHERE a.id = 'f4755c9e-342a-4afd-8221-3a7796730be7'
   AND NOT EXISTS (
     SELECT 1 FROM public.people p
      WHERE p.tenant_id = a.tenant_id AND lower(btrim(coalesce(p.email, ''))) = lower(btrim(coalesce(a.email, '')))
   );

-- 2. She holds her own family account, primary because it has no holder.
INSERT INTO public.account_holders (tenant_id, account_id, person_id, relationship, is_primary)
SELECT p.tenant_id, 'f4755c9e-342a-4afd-8221-3a7796730be7', p.id, 'Parent / guardian',
       NOT EXISTS (SELECT 1 FROM public.account_holders h WHERE h.account_id = 'f4755c9e-342a-4afd-8221-3a7796730be7')
  FROM public.people p
 WHERE p.tenant_id = '00000000-0000-0000-0000-000000000001'
   AND lower(btrim(coalesce(p.email, ''))) = 'nicholemvasquez@gmail.com'
   AND NOT EXISTS (
     SELECT 1 FROM public.account_holders h
      WHERE h.account_id = 'f4755c9e-342a-4afd-8221-3a7796730be7' AND h.person_id = p.id
   );

-- 3. The Delgado account gets its own adult. The export names Noel Delgado for this account.
INSERT INTO public.people (tenant_id, first_name, last_name, email, phone, custom_fields)
SELECT '00000000-0000-0000-0000-000000000001', 'Noel', 'Delgado', NULL, NULL,
       '{"source": "family-holder-repair", "slot": 2}'::jsonb
 WHERE NOT EXISTS (
   SELECT 1 FROM public.people p
    WHERE p.tenant_id = '00000000-0000-0000-0000-000000000001'
      AND lower(btrim(p.first_name || ' ' || coalesce(p.last_name, ''))) = 'noel delgado'
 );

INSERT INTO public.account_holders (tenant_id, account_id, person_id, relationship, is_primary)
SELECT p.tenant_id, '04c23e6a-963e-4443-a794-b34e1076bcb6', p.id, 'Parent / guardian',
       NOT EXISTS (SELECT 1 FROM public.account_holders h WHERE h.account_id = '04c23e6a-963e-4443-a794-b34e1076bcb6')
  FROM public.people p
 WHERE p.tenant_id = '00000000-0000-0000-0000-000000000001'
   AND lower(btrim(p.first_name || ' ' || coalesce(p.last_name, ''))) = 'noel delgado'
   AND NOT EXISTS (
     SELECT 1 FROM public.account_holders h
      WHERE h.account_id = '04c23e6a-963e-4443-a794-b34e1076bcb6' AND h.person_id = p.id
   );

-- 4. Remove the unrelated child as holder of the Delgado account, only after the adult is in.
DELETE FROM public.account_holders
 WHERE account_id = '04c23e6a-963e-4443-a794-b34e1076bcb6'
   AND person_id = 'be3b5ab5-990a-4fa1-850d-eb7121cae9ef'
   AND EXISTS (
     SELECT 1 FROM public.account_holders h
      WHERE h.account_id = '04c23e6a-963e-4443-a794-b34e1076bcb6'
        AND h.person_id <> 'be3b5ab5-990a-4fa1-850d-eb7121cae9ef'
   );

-- 5. Step 3 inserted the adult while the child still held the account, so it landed as a
--    secondary holder. Once the child is gone, the sole remaining holder must be primary.
UPDATE public.account_holders
   SET is_primary = true
 WHERE account_id = '04c23e6a-963e-4443-a794-b34e1076bcb6'
   AND person_id = (SELECT id FROM public.people WHERE tenant_id = '00000000-0000-0000-0000-000000000001' AND lower(btrim(first_name || ' ' || coalesce(last_name, ''))) = 'noel delgado')
   AND NOT EXISTS (SELECT 1 FROM public.account_holders h2 WHERE h2.account_id = '04c23e6a-963e-4443-a794-b34e1076bcb6' AND h2.is_primary);

COMMIT;
