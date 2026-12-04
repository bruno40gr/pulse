-- Merge the duplicate "Lorena Rudha" accounts into one family.
--
--   keep  fb977f17  Lorena (primary) + Bruno Wong (co-holder), students: Lorena
--   drop  f5bb2f31  Lorena only,                               students: Noah (minor)
--
-- Nothing else references the duplicate: one student row, its student_accounts link and
-- one holder row. The kept account already has Lorena and Bruno, so no adult is invented
-- or removed; the dropped account's phone moves over because the kept one has none.
-- The whole block is one transaction: any guarded assumption that fails aborts it.
begin;

do $$
declare
  v_keep constant uuid := 'fb977f17-2a77-4a2a-a55b-bba177cf9e16';
  v_drop constant uuid := 'f5bb2f31-aed0-4ce7-8a24-ad4aa40bfdd3';
  v_lorena constant uuid := 'f6e72f5e-ddb4-4773-8ac7-1bed0f8b2f54';
  v_noah constant uuid := 'b4bd4038-4fee-406c-a258-476518715705';
  v_noah_student constant uuid := '6e1cb7e0-728f-4091-9538-2e4200ae15dc';
begin
  if not exists (select 1 from public.accounts where id = v_keep and name = 'Lorena Rudha') then
    raise exception 'the account to keep is not the expected Lorena Rudha account';
  end if;
  if not exists (select 1 from public.accounts where id = v_drop and name = 'Lorena Rudha') then
    raise exception 'the duplicate is not the expected Lorena Rudha account';
  end if;
  -- The kept account must already hold both adults, or this merge would lose one.
  if (select count(*) from public.account_holders where account_id = v_keep) <> 2 then
    raise exception 'the account to keep does not hold exactly two adults; refusing';
  end if;
  if not exists (select 1 from public.account_holders where account_id = v_keep and person_id = v_lorena) then
    raise exception 'Lorena does not hold the account to keep; refusing';
  end if;
  -- The duplicate must hold nothing but Noah's family.
  if (select count(*) from public.students where account_id = v_drop) <> 1
     or not exists (select 1 from public.students where account_id = v_drop and person_id = v_noah) then
    raise exception 'the duplicate does not hold exactly Noah; refusing';
  end if;

  -- Noah moves into the family that already has both adults.
  update public.students set account_id = v_keep where account_id = v_drop;
  update public.student_accounts set account_id = v_keep where account_id = v_drop;

  -- Noah is a dependent student on the family account, not one of its adults.
  update public.student_accounts set relationship = 'Dependent'
   where account_id = v_keep and student_id = v_noah_student;

  -- Lorena already holds the kept account; this row only existed for the duplicate.
  delete from public.account_holders where account_id = v_drop and person_id = v_lorena;

  -- The kept account has no phone; the duplicate carried the family's number.
  update public.accounts
     set phone = coalesce(nullif(btrim(phone), ''), (select phone from public.accounts where id = v_drop)),
         updated_at = now()
   where id = v_keep;

  delete from public.accounts where id = v_drop;
end $$;

commit;

-- What the family looks like now: one account, two adults, two students.
select a.id, a.name, a.email, a.phone,
       (select array_agg(p.first_name || ' ' || p.last_name order by h.is_primary desc)
          from public.account_holders h join public.people p on p.id = h.person_id
         where h.account_id = a.id) as holders,
       (select array_agg(p.first_name || ' ' || p.last_name || coalesce(' (' || sa.relationship || ')', ''))
          from public.students s
          join public.people p on p.id = s.person_id
          left join public.student_accounts sa on sa.student_id = s.id and sa.account_id = a.id
         where s.account_id = a.id) as students
  from public.accounts a
 where a.id = 'fb977f17-2a77-4a2a-a55b-bba177cf9e16';
