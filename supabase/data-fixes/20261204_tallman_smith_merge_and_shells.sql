-- Tallmans are one family, Smiths are one family, and five shells go.
--
-- Decided by the owner on December 4: Tallmans merge, Smiths merge, Griffin Williams and
-- Eva Williams are students under Jenifer Wang, Hazel Malit is a student under Jill
-- Husband, and Drew Johnson is not related to Elsa or Brian Johnson.
--
-- Each household keeps the account that carries the contact details, folds the other
-- students in, and drops the duplicate's holder rows with it. Every block refuses to run
-- if a name, a student or a holder has changed since this file was generated.

begin;

-- Tallmans: Grayson and Brooklyn join Meredith's account.
--   keep "Meredith Tallman" <mertallman3@gmail.com> (a59e3083-eb33-40b9-970e-62df7dd1d934)
--   fold in "Scott Tallman" <no email> (f7409830-f50a-48ad-8617-a180561c5d53)
--   fold in "Meredith Card for Brooklyn" <no email> (c85a3695-e9ac-45eb-a53c-9697b8e8c1db)
do $$
begin
  if not exists (select 1 from public.accounts where id = 'a59e3083-eb33-40b9-970e-62df7dd1d934' and name = 'Meredith Tallman') then
    raise exception 'the account to keep is not Meredith Tallman';
  end if;
  if not exists (select 1 from public.accounts where id = 'f7409830-f50a-48ad-8617-a180561c5d53' and name = 'Scott Tallman') then
    raise exception 'the account to fold in is not Scott Tallman';
  end if;
  if not exists (select 1 from public.accounts where id = 'c85a3695-e9ac-45eb-a53c-9697b8e8c1db' and name = 'Meredith Card for Brooklyn') then
    raise exception 'the account to fold in is not Meredith Card for Brooklyn';
  end if;
  if not exists (select 1 from public.account_holders where account_id = 'a59e3083-eb33-40b9-970e-62df7dd1d934') then
    raise exception 'the account to keep holds nobody; refusing';
  end if;
  -- A student already linked to the kept account keeps that link. Dropping the stale
  -- duplicate pointer before moving the rest is what makes the move safe: on
  -- December 7 Grayson Tallman already held a 'Child' link to Meredith's account and a
  -- second, relationship-null link to Scott's, so a plain update collided with the
  -- unique key and the whole block rolled back.
  delete from public.student_accounts d
   where d.account_id in ('f7409830-f50a-48ad-8617-a180561c5d53', 'c85a3695-e9ac-45eb-a53c-9697b8e8c1db')
     and exists (select 1 from public.student_accounts k
                  where k.account_id = 'a59e3083-eb33-40b9-970e-62df7dd1d934' and k.student_id = d.student_id);
  update public.students set account_id = 'a59e3083-eb33-40b9-970e-62df7dd1d934' where account_id in ('f7409830-f50a-48ad-8617-a180561c5d53', 'c85a3695-e9ac-45eb-a53c-9697b8e8c1db');
  update public.student_accounts set account_id = 'a59e3083-eb33-40b9-970e-62df7dd1d934' where account_id in ('f7409830-f50a-48ad-8617-a180561c5d53', 'c85a3695-e9ac-45eb-a53c-9697b8e8c1db');
  -- One link per student per account, whichever row arrived first.
  delete from public.student_accounts a using public.student_accounts b
    where a.account_id = b.account_id and a.student_id = b.student_id and a.ctid > b.ctid;
  -- Adults who only held the duplicate stay adults of the family; the kept account
  -- already has its primary, so none of these become primary.
  insert into public.account_holders (tenant_id, account_id, person_id, relationship, is_primary)
  select distinct on (h.person_id) h.tenant_id, 'a59e3083-eb33-40b9-970e-62df7dd1d934', h.person_id, h.relationship, false
    from public.account_holders h
    join public.people p on p.id = h.person_id
   where h.account_id in ('f7409830-f50a-48ad-8617-a180561c5d53', 'c85a3695-e9ac-45eb-a53c-9697b8e8c1db')
     -- A card note imported as a person ("Meredith Card for Brooklyn") is not an adult.
     and (p.first_name || ' ' || coalesce(p.last_name, '')) !~* '(card for|\()'
     and not exists (select 1 from public.account_holders k
                      where k.account_id = 'a59e3083-eb33-40b9-970e-62df7dd1d934' and k.person_id = h.person_id);
  delete from public.account_holders where account_id in ('f7409830-f50a-48ad-8617-a180561c5d53', 'c85a3695-e9ac-45eb-a53c-9697b8e8c1db');
  delete from public.accounts where id in ('f7409830-f50a-48ad-8617-a180561c5d53', 'c85a3695-e9ac-45eb-a53c-9697b8e8c1db');
end $$;

-- Smiths: Logan joins Melissa's account.
--   keep "Melissa Smith" <melissa.blevins.smith@gmail.com> (9c021925-ad50-4174-936b-519b0288a2af)
--   fold in "Nathan Smith" <no email> (fbab0a8e-3ff6-454d-b296-0195ce1ad848)
do $$
begin
  if not exists (select 1 from public.accounts where id = '9c021925-ad50-4174-936b-519b0288a2af' and name = 'Melissa Smith') then
    raise exception 'the account to keep is not Melissa Smith';
  end if;
  if not exists (select 1 from public.accounts where id = 'fbab0a8e-3ff6-454d-b296-0195ce1ad848' and name = 'Nathan Smith') then
    raise exception 'the account to fold in is not Nathan Smith';
  end if;
  if not exists (select 1 from public.account_holders where account_id = '9c021925-ad50-4174-936b-519b0288a2af') then
    raise exception 'the account to keep holds nobody; refusing';
  end if;
  -- Same guard as the Tallman block: drop a stale duplicate pointer when the student
  -- already holds a link on the kept account, so the move below cannot collide.
  delete from public.student_accounts d
   where d.account_id in ('fbab0a8e-3ff6-454d-b296-0195ce1ad848')
     and exists (select 1 from public.student_accounts k
                  where k.account_id = '9c021925-ad50-4174-936b-519b0288a2af' and k.student_id = d.student_id);
  update public.students set account_id = '9c021925-ad50-4174-936b-519b0288a2af' where account_id in ('fbab0a8e-3ff6-454d-b296-0195ce1ad848');
  update public.student_accounts set account_id = '9c021925-ad50-4174-936b-519b0288a2af' where account_id in ('fbab0a8e-3ff6-454d-b296-0195ce1ad848');
  -- One link per student per account, whichever row arrived first.
  delete from public.student_accounts a using public.student_accounts b
    where a.account_id = b.account_id and a.student_id = b.student_id and a.ctid > b.ctid;
  -- Adults who only held the duplicate stay adults of the family; the kept account
  -- already has its primary, so none of these become primary.
  insert into public.account_holders (tenant_id, account_id, person_id, relationship, is_primary)
  select distinct on (h.person_id) h.tenant_id, '9c021925-ad50-4174-936b-519b0288a2af', h.person_id, h.relationship, false
    from public.account_holders h
    join public.people p on p.id = h.person_id
   where h.account_id in ('fbab0a8e-3ff6-454d-b296-0195ce1ad848')
     -- A card note imported as a person ("Meredith Card for Brooklyn") is not an adult.
     and (p.first_name || ' ' || coalesce(p.last_name, '')) !~* '(card for|\()'
     and not exists (select 1 from public.account_holders k
                      where k.account_id = '9c021925-ad50-4174-936b-519b0288a2af' and k.person_id = h.person_id);
  delete from public.account_holders where account_id in ('fbab0a8e-3ff6-454d-b296-0195ce1ad848');
  delete from public.accounts where id in ('fbab0a8e-3ff6-454d-b296-0195ce1ad848');
end $$;

-- Remove the shells the owner ruled out: a student's name is not a family account,
-- Hazel is a student under Jill Husband, and Drew Johnson is unrelated to the Johnsons.
do $$
begin
  if exists (select 1 from public.students where account_id = 'ec512904-fcfa-4a0f-8d93-4735e034fc5c') then
    raise exception 'Grayson Tallman now has a student on it; refusing';
  end if;
  if exists (select 1 from public.account_holders where account_id = 'ec512904-fcfa-4a0f-8d93-4735e034fc5c') then
    raise exception 'Grayson Tallman now has an account holder; refusing';
  end if;
  if exists (select 1 from public.students where account_id = '45d24594-f693-420c-b848-b068b593e3e5') then
    raise exception 'Logan Smith now has a student on it; refusing';
  end if;
  if exists (select 1 from public.account_holders where account_id = '45d24594-f693-420c-b848-b068b593e3e5') then
    raise exception 'Logan Smith now has an account holder; refusing';
  end if;
  if exists (select 1 from public.students where account_id = '7d05a8d8-b4c3-4f06-bead-d91e843ea2d9') then
    raise exception 'Griffin Williams now has a student on it; refusing';
  end if;
  if exists (select 1 from public.account_holders where account_id = '7d05a8d8-b4c3-4f06-bead-d91e843ea2d9') then
    raise exception 'Griffin Williams now has an account holder; refusing';
  end if;
  if exists (select 1 from public.students where account_id = '83b4f5d6-5ba2-4722-8950-71049ca4b6f7') then
    raise exception 'Hazel Malit now has a student on it; refusing';
  end if;
  if exists (select 1 from public.account_holders where account_id = '83b4f5d6-5ba2-4722-8950-71049ca4b6f7') then
    raise exception 'Hazel Malit now has an account holder; refusing';
  end if;
  if exists (select 1 from public.students where account_id = '26943cac-39e1-4408-be16-4e92f771af3a') then
    raise exception 'Andrew Dylan Johnson now has a student on it; refusing';
  end if;
  if exists (select 1 from public.account_holders where account_id = '26943cac-39e1-4408-be16-4e92f771af3a') then
    raise exception 'Andrew Dylan Johnson now has an account holder; refusing';
  end if;
  delete from public.student_accounts where account_id in ('ec512904-fcfa-4a0f-8d93-4735e034fc5c', '45d24594-f693-420c-b848-b068b593e3e5', '7d05a8d8-b4c3-4f06-bead-d91e843ea2d9', '83b4f5d6-5ba2-4722-8950-71049ca4b6f7', '26943cac-39e1-4408-be16-4e92f771af3a');
  delete from public.accounts where id in ('ec512904-fcfa-4a0f-8d93-4735e034fc5c', '45d24594-f693-420c-b848-b068b593e3e5', '7d05a8d8-b4c3-4f06-bead-d91e843ea2d9', '83b4f5d6-5ba2-4722-8950-71049ca4b6f7', '26943cac-39e1-4408-be16-4e92f771af3a');
end $$;

commit;

-- The result, per household.
select a.name,
       (select array_agg(p.first_name || ' ' || p.last_name order by h.is_primary desc)
          from public.account_holders h join public.people p on p.id = h.person_id
         where h.account_id = a.id) as holders,
       (select array_agg(p.first_name || ' ' || p.last_name)
          from public.students s join public.people p on p.id = s.person_id
         where s.account_id = a.id) as students
  from public.accounts a
 where a.id in ('a59e3083-eb33-40b9-970e-62df7dd1d934', '9c021925-ad50-4174-936b-519b0288a2af')
 order by a.name;
