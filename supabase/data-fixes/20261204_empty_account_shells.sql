-- Delete the leftover shells that duplicate a real family account.
--
-- Each of these accounts has no students of its own and no account holders. They are
-- what the roster import made from an account-holder column when the family already
-- existed: the adult is a contact, or is already an account holder of the real family
-- account, and the child is enrolled on that account instead. Several still carry a
-- stale student_accounts row pointing a child at the shell — the same duplication seen
-- from the child's side, which also makes a child appear under the wrong account. Those
-- rows go with the shell.
--
-- 19 accounts. Held out for a decision, not touched here: Grayson Tallman,
-- Logan Smith, Griffin Williams, Hazel Malit (two households share each surname) and
-- Andrew Dylan Johnson (staff — Drew Johnson; a shell, but a staff record).

begin;

do $$
declare
  v_ids constant uuid[] := array[
    '1c2ccc22-5272-41b5-8334-a846bde75644',
    '693e7c27-d65a-4ba3-83d8-8745592b883e',
    '7a935f62-8570-4cc9-b3e3-95ac2e289ddd',
    '28945164-a858-4c56-85fa-d66ba2eec05b',
    'b9afa26a-bbcd-430b-8c96-68b486542fe2',
    '227b95b4-6e9b-4b33-99fb-185b56176295',
    '916528cb-f8e2-4d1c-9849-3fb68dfb5fb2',
    '62645a74-9c9b-483e-9ac7-580c9e9cdec7',
    '13879086-c030-4cca-b463-76f6f32a6b73',
    '9a8c5b0a-37e6-40d5-90a2-b9b0a0a239f0',
    'a1378143-0022-44a0-8d11-7eba69c60a2f',
    '9c9aa438-c4c0-4166-be9e-cec9a0d694de',
    'e44e2908-2a69-4346-8fad-d9e0a9b808c5',
    'b70ef5e7-ea19-4e37-bc76-a703de56d891',
    '5c072ff1-3e54-4ad8-bc4e-14d9332305c2',
    '0a95373b-9cab-4ce6-9fb2-a56f154d2faf',
    'afe43857-f80c-49eb-8921-725d0f62c9e6',
    '2c80a495-dde0-4e5c-896a-ff3b4973ff58',
    'b7fa5de5-67e8-4b65-891b-249f473dc304'
  ];
  v_account uuid;
begin
  -- Nothing is deleted unless every shell still holds nothing.
  foreach v_account in array v_ids loop
    if exists (select 1 from public.students where account_id = v_account) then
      raise exception 'account % has a student on it; refusing', v_account;
    end if;
    if exists (select 1 from public.account_holders where account_id = v_account) then
      raise exception 'account % has an account holder; refusing', v_account;
    end if;
  end loop;

  delete from public.student_accounts where account_id = any(v_ids);
  delete from public.accounts where id = any(v_ids);
end $$;

commit;

-- What is left across the tenant: accounts with nobody on them, and how many of those
-- still have students (the families that genuinely need an adult).
select count(*) filter (where not exists (select 1 from public.account_holders h where h.account_id = a.id)) as accounts_without_a_holder,
       count(*) filter (where not exists (select 1 from public.account_holders h where h.account_id = a.id)
                          and exists (select 1 from public.students s where s.account_id = a.id)) as of_those_with_students
  from public.accounts a
 where a.tenant_id = '00000000-0000-0000-0000-000000000001';
