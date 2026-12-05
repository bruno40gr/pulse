begin;

-- One vocabulary for a student's membership of a family account: 'Self' when the person
-- holds the account themselves, 'Dependent' when someone else holds it for them.
--
-- Three vocabularies had grown up: the family panel offered Child/Spouse/Sibling/Other/
-- Parent/guardian/Other responsible adult, enrolment wrote Self/Dependent, and every
-- import wrote nothing at all (222 nulls). The field answers one question, so it gets one
-- answer: is this person the account's own adult, or a dependent on it? A spouse is a
-- dependent of the account in that sense — if they paid, they would hold it. Finer
-- relationship types belong to a person-to-person model, not to the account membership.
--
-- The rule lives on the table, so the panel, the enrolment path, the importers and
-- hand-written SQL all land on the same two values.
create or replace function public.normalise_student_account_relationship()
returns trigger language plpgsql set search_path to 'pg_catalog', 'public' as $function$
declare
  v_person uuid;
  v_holds boolean;
begin
  select s.person_id into v_person from public.students s where s.id = new.student_id;
  select exists (
    select 1 from public.account_holders h
     where h.account_id = new.account_id and h.person_id = v_person
  ) into v_holds;
  new.relationship := case when v_holds then 'Self' else 'Dependent' end;
  return new;
end;
$function$;

drop trigger if exists student_account_relationship_vocabulary on public.student_accounts;
create trigger student_account_relationship_vocabulary
  before insert or update on public.student_accounts
  for each row execute function public.normalise_student_account_relationship();

-- Existing rows, by the same rule.
update public.student_accounts sa
   set relationship = case when exists (
         select 1
           from public.students s
           join public.account_holders h on h.person_id = s.person_id and h.account_id = sa.account_id
          where s.id = sa.student_id) then 'Self' else 'Dependent' end;

-- Any older check on this column would now be lying; replace it with the new vocabulary.
do $$
declare
  constraint_row record;
begin
  for constraint_row in
    select conname from pg_constraint
     where conrelid = 'public.student_accounts'::regclass
       and contype = 'c'
       and pg_get_constraintdef(oid) ilike '%relationship%'
  loop
    execute format('alter table public.student_accounts drop constraint %I', constraint_row.conname);
  end loop;
end $$;

alter table public.student_accounts alter column relationship set not null;
alter table public.student_accounts
  add constraint student_account_relationship_vocabulary
  check (relationship in ('Self', 'Dependent'));

revoke all on function public.normalise_student_account_relationship() from public;

comment on function public.normalise_student_account_relationship()
  is 'A student on an account is either its own adult (Self) or a dependent on it (Dependent). Never a third word.';

commit;

-- The distribution afterwards: exactly two values.
select relationship, count(*) from public.student_accounts group by relationship order by relationship;
