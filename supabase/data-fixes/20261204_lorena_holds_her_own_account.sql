-- Lorena holds the account and also takes lessons on it. Her own student link read
-- 'Dependent', which is the one thing she is not: the account is hers.
-- Guarded: it only runs while she really is a holder there, and only changes a value
-- that is not already 'Self'. Nothing else on the row is touched.
begin;

do $$
declare
  v_account constant uuid := 'fb977f17-2a77-4a2a-a55b-bba177cf9e16';
  v_student constant uuid := '04c7e6c4-fe54-4aa4-808f-aaa615537c29';
  v_lorena constant uuid := 'f6e72f5e-ddb4-4773-8ac7-1bed0f8b2f54';
begin
  if not exists (select 1 from public.account_holders
                  where account_id = v_account and person_id = v_lorena) then
    raise exception 'Lorena does not hold this account; refusing';
  end if;
  if not exists (select 1 from public.students
                  where id = v_student and account_id = v_account and person_id = v_lorena) then
    raise exception 'that student row is not Lorena on her own account; refusing';
  end if;

  update public.student_accounts
     set relationship = 'Self'
   where account_id = v_account
     and student_id = v_student
     and relationship is distinct from 'Self';
end $$;

commit;

-- The family's links as they now read.
select p.first_name || ' ' || p.last_name as person,
       coalesce(sa.relationship, '(no relationship)') as relationship,
       (h.person_id is not null) as holds_the_account,
       s.is_minor
  from public.students s
  join public.people p on p.id = s.person_id
  left join public.student_accounts sa on sa.student_id = s.id and sa.account_id = s.account_id
  left join public.account_holders h on h.account_id = s.account_id and h.person_id = s.person_id
 where s.account_id = 'fb977f17-2a77-4a2a-a55b-bba177cf9e16'
 order by holds_the_account desc, person;
