begin;

-- `student_accounts.relationship` is how a dependent relates to the account holder:
-- Child, Spouse, Grandson, Friend, Adopted child — whatever the school is told. Whether
-- that person is a dependent is not stored, because it follows from the account: the
-- holder is Self, everyone else on it is a dependent of the holder. Nothing in the code
-- branches on this word; it is read aloud in the family panel and travels as family_links.
--
-- An earlier draft of this migration collapsed the column to Self/Dependent behind a
-- trigger and a check constraint. That was wrong: it would have thrown away the
-- description staff rely on, and made the panel's dropdown a control that silently
-- discarded its own value. This version only tidies the spellings that already exist.

-- One spelling per known word: trimmed, single-spaced, first letter capitalised. No value
-- is remapped, merged or blanked.
update public.student_accounts sa
   set relationship = initcap(btrim(regexp_replace(sa.relationship, '\s+', ' ', 'g')))
 where sa.relationship is not null
   and sa.relationship is distinct from initcap(btrim(regexp_replace(sa.relationship, '\s+', ' ', 'g')));

commit;

-- What is recorded today. 'Dependent' rows describe the class rather than the person;
-- they are left alone rather than guessed at, and the panel can be corrected as each
-- family is opened.
select coalesce(relationship, '(not recorded)') as relationship, count(*)
  from public.student_accounts
 group by relationship
 order by count(*) desc;
