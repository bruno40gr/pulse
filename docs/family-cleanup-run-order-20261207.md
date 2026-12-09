# Family cleanup: what to run, in what order

Prepared December 7, 2026. Run these in the Supabase SQL editor against the
production project, one file at a time, and read the output before starting the
next. Each file is a single transaction with its own guards: if the data has moved
on since the file was generated, it raises and rolls back instead of guessing.

Nothing here needs a deploy. The first item is a migration the app already expects;
the rest repair existing family records.

## 1. The relationship list (run this first)

`supabase/migrations/202612041300_one_relationship_list.sql`

Replaces `change_contact_family` so the panel's list is one list: Self, Child,
Spouse, Sibling, Grandchild, Friend, Parent, Guardian, Other, with older spellings
folded onto it. Until this runs, saving a student as Grandchild or Friend is
refused by the function still installed.

A stray `$$;` was removed from this file on December 7 after it failed to apply.
It was then applied to an empty Postgres 16 with stub tables: the function is
created, a save sending `grandchild` stores `Grandchild`, and an unknown value is
still refused.

Check it took:

```sql
select proname, position('Grandchild' in prosrc) > 0 as has_grandchild
  from pg_proc where proname = 'change_contact_family';
```

## 2. Empty account shells

`supabase/data-fixes/20261204_empty_account_shells.sql`

Deletes 19 accounts that have no students and no account holders: leftovers from
the roster import creating a second account for a family that already existed.
Stale `student_accounts` rows pointing at them go too.

Before running, confirm all 19 are still empty. This must return 19; a smaller
number means something changed and the file will refuse:

```sql
select count(*) as still_empty
  from public.accounts a
 where a.id = any(array[
   '1c2ccc22-5272-41b5-8334-a846bde75644','693e7c27-d65a-4ba3-83d8-8745592b883e',
   '7a935f62-8570-4cc9-b3e3-95ac2e289ddd','28945164-a858-4c56-85fa-d66ba2eec05b',
   'b9afa26a-bbcd-430b-8c96-68b486542fe2','227b95b4-6e9b-4b33-99fb-185b56176295',
   '916528cb-f8e2-4d1c-9849-3fb68dfb5fb2','62645a74-9c9b-483e-9ac7-580c9e9cdec7',
   '13879086-c030-4cca-b463-76f6f32a6b73','9a8c5b0a-37e6-40d5-90a2-b9b0a0a239f0',
   'a1378143-0022-44a0-8d11-7eba69c60a2f','9c9aa438-c4c0-4166-be9e-cec9a0d694de',
   'e44e2908-2a69-4346-8fad-d9e0a9b808c5','b70ef5e7-ea19-4e37-bc76-a703de56d891',
   '5c072ff1-3e54-4ad8-bc4e-14d9332305c2','0a95373b-9cab-4ce6-9fb2-a56f154d2faf',
   'afe43857-f80c-49eb-8921-725d0f62c9e6','2c80a495-dde0-4e5c-896a-ff3b4973ff58',
   'b7fa5de5-67e8-4b65-891b-249f473dc304'])
   and not exists (select 1 from public.students s where s.account_id = a.id)
   and not exists (select 1 from public.account_holders h where h.account_id = a.id);
```

The file ends with a count of accounts that hold nobody, split by whether they
still have students. Keep that number; step 3 will change it.

## 3. Tallman and Smith merges, and five shells

`supabase/data-fixes/20261204_tallman_smith_merge_and_shells.sql`

Applies the decisions made on December 4: Tallmans become one family under
Meredith, Smiths become one family, Griffin and Eva Williams sit under Jenifer
Wang, Hazel Malit sits under Jill Husband, Drew Johnson is not related to Elsa or
Brian Johnson. Eight accounts are removed, their students and adults folded into
the household that carries the contact details.

Each block checks the names it expects and refuses if an account has gained a
holder since. Before running, confirm the eight are still where the file expects:

```sql
select id, name from public.accounts
 where id in ('a59e3083-eb33-40b9-970e-62df7dd1d934','f7409830-f50a-48ad-8617-a180561c5d53',
              'c85a3695-e9ac-45eb-a53c-9697b8e8c1db','fbab0a8e-3ff6-454d-b296-0195ce1ad848',
              'ec512904-fcfa-4a0f-8d93-4735e034fc5c','45d24594-f693-420c-b848-b068b593e3e5',
              '7d05a8d8-b4c3-4f06-bead-d91e843ea2d9','83b4f5d6-5ba2-4722-8950-71049ca4b6f7',
              '26943cac-39e1-4408-be16-4e92f771af3a')
 order by name;
```

The file ends by listing both households' holders and students, so the result can
be read directly rather than assumed.

## 4. Lorena holds her own account

`supabase/data-fixes/20261204_lorena_holds_her_own_account.sql`

Her own student link read `Dependent` on December 4, which is the one thing she is
not. **Checked on December 7: it already reads `Self` and `is_primary` true**, so
this file currently changes nothing. It is kept for the record and is safe to run
or skip. Re-run the query below if you want to confirm before deciding:

```sql
select relationship, is_primary from public.student_accounts
 where account_id = 'fb977f17-2a77-4a2a-a55b-bba177cf9e16'
   and student_id = '04c7e6c4-fe54-4aa4-808f-aaa615537c29';
```

## Run log: applied to production, December 7, 2026

Applied with the Supabase SQL tools against `jbrntsxmibfldocsuslt`, one block at a
time, verifying between each.

| Step | Result |
| --- | --- |
| 1. Relationship list | Function replaced, grants reapplied. Live proof: `grandchild` and `friend` reach the person check, `cousin` still raises `Invalid relationship operation` |
| 2. Empty shells | 19 removed, 0 students and 0 holders among them. Headless accounts 45 → 26 |
| 3. Tallman merge | First attempt **rolled back**: Grayson Tallman already held a `Child` link to Meredith's account plus a stale relationship-null link to Scott's, so moving that link violated the unique key. Fixed in the file by deleting stale duplicate pointers before the move; then applied. Holders now Meredith (primary) and Scott, students Brooklyn, Grayson and Taylor |
| 3. Smith merge | Applied with the same guard. Holders Nathan Smith (primary, pre-existing account manager) and Melissa, students Aaron and Logan |
| 3. Five ruled-out shells | Removed. Headless accounts 26 → 21 |
| 4. Lorena | Ran; guards passed and nothing changed, because the value was already `Self` |

After the run: 0 of the 27 deleted accounts remain, 0 students or links point at a
missing account, and 0 students in those families were left without a link.

The merge collision is worth remembering: the file's original order updated
`student_accounts` and deduplicated afterwards, which cannot help when the update
itself is what collides. Both merge blocks now remove a stale duplicate pointer
first, then move what is left.

## Still open: 86 students have no relationship row

Not touched, and not caused by this cleanup: 0 of them belong to any family whose
duplicate account was deleted today. They are ordinary families (Hill, Cruz,
Payne and so on) created before December 7 with a student row and no
`student_accounts` row at all, so the panel has no relationship to show. This is
the larger cousin of the 222 links that carry no relationship value, and it wants
its own file rather than a quick update here.


## Follow-up: 27 dependent links, December 7

The 86 students with no relationship row were classified before anything was written,
because a relationship is a description staff read and must not be guessed:

| Case | Count | Action |
| --- | --- | --- |
| Minor on an account whose holder is an adult | 27 | Written as `Child`, `is_primary` true, `communication_enabled` true (the convention 215 of 217 existing links already use) |
| Adult on an account with a holder | 46 | Left unrecorded. An adult student under a payer is not a fact we can infer |
| Account whose students are all linkless and named after the student | 11 | Left alone; these are the import giving a student their own account, five of them carrying the student's own email on both sides |
| Student with no account at all | 1 | Drew Johnson, active since 23 November, decided unrelated to the Johnson household earlier |

Checked before writing, for the three whose account carries the student's own name
(Nathan Abutin, Phoenix Llamas, Sureen Thiara): each is a child born 2010 or 2013,
held by a different adult (Cynthia Abutin, Janeen Llamas, Rita Thiara). The account is
simply named after the child, so `Child` was right for all 27.

Two more, decided by the owner the same day, both `Self` because the student is the
account holder rather than someone's dependent:

- **Drew Johnson** (`Andrew Dylan Johnson`) is an admin instructor and also a student,
  and had no account at all since 23 November. Created `Drew Johnson` with his email and
  phone, made him its primary holder through `ensure_family_guardian`, pointed his student
  row at it and recorded `Self`. Account `940b26ed-e0dc-44a3-964d-58ca789c40d6`.
- **Kimalea Gonzalez** was misread by me as a self-pay student. She is a parent: her
  account carries Breannah (2011) and Steevie (2016), both minors, and Alea (`member
  lost`), plus her own student row, which reads `member lost`. Her own link is `Self`
  because she holds the account; the two children now read `Child`; Alea is left
  unrecorded.

That last case opened the wider question, and the answer was not a new number but the
same rule applied to rows that already existed: of the 208 links with no relationship,
**137 are minors on a different holder's account** and **6 are the student who holds the
account**. Both are established facts, so they were recorded:

| | Before | After |
| --- | --- | --- |
| `Child` | 29 | 166 |
| `Self` | 3 | 9 |
| No relationship | 208 | 65 |
| `Dependent` (old spelling) | 6 | 6 |

The 65 left are adults on someone else's account: a payer arrangement, not a
relationship anyone stated. Snapshot of every row changed is at
`/Users/brunowong/pulse-backups/family-linkless-20261207/unrecorded-links-pre-update.json`,
and setting `relationship` back to null restores it.

Result: linkless students 86 → 57, all of it deliberate — 46 adults under a holder and
11 accounts where the import gave a student their own account. Links now read 208 with
no relationship, 29 `Child`, 6 `Dependent` (the old spelling `create_native_group_enrollment`
still writes, pending its replacement) and 3 `Self`. No orphaned links or students, and
no student is left without an account.

Still open, and not decided here: the family panel renders an unrecorded relationship as
`Child` (`savedRelationship` in `components/contacts/LiveFamilyManagement.tsx`), while the
leads editor offers an explicit "Not confirmed". The panel should show "Not confirmed"
for an unrecorded relationship rather than asserting one.


## Correction: six deleted accounts were the only record of an adult

The 19-shell pass tested "no students, no holders" and called that empty. That test was
wrong. An account row can carry the only copy of an adult's name, email and phone, and
deleting it destroys that record. Six were in exactly that position, restored verbatim
on December 7 with their original ids, timestamps and details:

| Account | Email | Phone |
| --- | --- | --- |
| Alexandra Laustsen | usher2015@yahoo.com | +19162571078 |
| Donna Wierzbowski | dlwierz@earthlink.net | none |
| Gabriela Rojo | gabrielamrojo@icloud.com | +14085157654 |
| John Cozen | johncozen@gmail.com | +19162596895 |
| Michele Todman | mtodman1@hotmail.com | +16174613187 |
| Swetha Chenna | chenna.swetha@gmail.com | none |

The other 15 adults from those deleted accounts survive as people records, matched by
email and name, so nothing was lost for them. Verified afterwards: no contact detail
from the twenty accounts now exists nowhere.

The lesson for any future "empty" cleanup: empty of relationships is not empty. Check
whether the adult exists elsewhere (a person record, a holder elsewhere, a contact) before
deleting the row that names them, and snapshot every column, not just the id.

## Alexandra Laustsen: a co-holder, not a shell

The owner's correction: she was a co-account holder. In Opus she shared the Aguilar family
account with Rob Aguilar. The import turned each holder into its own account, so she arrived
as an account named after herself, with her email and phone, and no person, no holder row and
no link to the family. The shells pass tested "no students, no holders", saw nothing attached,
and deleted her only record. That was the wrong test and the wrong operation: the row should
have been attached to the family, never removed.

Repaired on December 7: person `Alexandra Laustsen` (usher2015@yahoo.com, +19162571078), then
`account_holders` on the Aguilar account as `Account holder`, not primary, so Rob Aguilar stays
primary. Account `693e7c27` remains in place.

**ODE-80 follow-up — phone attribution is unresolved in Pulse.** The September 25 Opus client
export lists the number ending in 1078 for Rob, including on Trik's account-manager entry;
Alexandra's personal and account-manager phone fields are blank. The October 2 and December 2
transaction exports also list that number for Rob as payer. The pre-cleanup snapshot already
shows the number on Alexandra's imported account, and the repair carried it onto her person
record. A read-only check confirmed the single household and both holder links are intact,
but both adult person records store Rob's number. Keep household membership intact and verify
phone provenance for each adult before restoring or backfilling a number. A reachable household
does not establish whose phone it is. The SMS picker should group by family account membership
and deduplicate by phone only when resolving delivery.

**Rule for every future cleanup:** a row is only removable when the same adult provably exists
elsewhere, matched by email or person record. Empty of relationships is not duplicate. Where a
named adult has no person record and no holder row, the repair is to attach them to the family
they belong to, not to delete the row that names them.

Five more restored rows are in exactly her position, with likely families visible by surname:

| Adult | Likely family | Evidence |
| --- | --- | --- |
| Gabriela Rojo | Ella Rojo, or Linda Acker (Danny Rojo, Madi Acker) | student surname Rojo |
| John Cozen | Eli Hardy Cozen | account and student named after him |
| Swetha Chenna | none obvious | no student or account with that surname |
| Donna Wierzbowski | none obvious | no student or account with that surname |
| Michele Todman | none obvious | no student or account with that surname |

The last three need the owner's knowledge; the first two can be attached on evidence.

Also on December 7: three UI edits were made to `ContactList.tsx`,
`AccountFamilyPanel.tsx` and `BulkEditPanel.tsx`, none of which is imported anywhere in the
app. They were reverted. Confirm a component is mounted before changing it.


## The macro mistake, and the macro repair

The pattern behind every one of these cases, stated once:

1. The Opus import turns each adult named on an account into **its own account** instead of
   adding a second holder to the family. One family with two parents becomes two accounts,
   one of which carries no students.
2. A cleanup pass then looked for accounts with no students and no holders and **deleted**
   them, which removed the only record of that adult.
3. A different pass looked for students whose account had no adult and created a **new**
   guardian person instead of matching the adult that already existed.

Two passes fixing opposite halves of the same broken pair, neither ever joining them. Every
individual repair was correct by its own rule and the family was still wrong afterwards.

The repair, applied on December 7 by rule rather than one row at a time:

| Repaired | How |
| --- | --- |
| Alexandra Laustsen | person created, co-holder of the Aguilar family |
| Michele Todman | person created, primary holder of Hana Goldman's account |
| Donna Wierzbowski | person created, co-holder of Charles Mrizek's account |
| Gabriela Rojo | person created, primary holder of Ella Rojo's account |
| John Cozen | person created, primary holder of Eli Hardy Cozen's account |
| 18 adult students whose own name is the account | made primary holder of their own account, link recorded `Self` |

Result: 248 accounts, 204 with one holder, 37 with co-holders, and no student account
without an adult except one.

Still open, and not fixable from this database:

- **Aidan Quach** (born 18 December 2016) sits alone on his account. Two unlinked adults share
  his surname, Crystal Quach and Karen Quach; one of them is his holder.
- **Akshaj and Saanvi**, Swetha Chenna's students, are absent from the database entirely. They
  are not in `opus_import_rows` either, and Swetha's account carried no students when the
  snapshot was taken before the shell deletion, so they left the CRM in an earlier pass. They
  can only be restored from the Opus export itself.

The check that would have caught all of this, worth running after any cleanup:

```sql
select count(*) from public.accounts a
 where exists (select 1 from public.students s where s.account_id = a.id)
   and not exists (select 1 from public.account_holders h where h.account_id = a.id);
```

It must be zero. It was 21 before this repair and is 1 now.


## Restore point

Taken before any of this ran:
`/Users/brunowong/pulse-backups/family-cleanup-pre-20261207/snapshot.json` (0600).

It holds every row these files can change: 29 accounts (27 to delete, 2 kept), 8
account holders, 5 students, 6 student links and 10 people, plus Lorena's link.
Nothing here is a substitute for Supabase's own backups, but it does mean a wrong
merge can be read back and reversed by hand.

Checked against production on December 7: all 27 delete targets still exist, the
19 shells hold 0 students and 0 holders, and the 8 merge accounts carry the names
the file expects (5 holders, 3 students between them).

## Afterwards

The tenant-wide count after the run:

```sql
select count(*) as accounts_without_a_holder,
       count(*) filter (where exists (select 1 from public.students s where s.account_id = a.id)) as of_those_with_students
  from public.accounts a
 where a.tenant_id = '00000000-0000-0000-0000-000000000001'
   and not exists (select 1 from public.account_holders h where h.account_id = a.id);
```

On December 7 this returned 21, down from the 45 recorded on December 4: 19 shells
plus 8 from the merges removed, as expected. What remains is the decision list
still owed by the owner, plus families that genuinely have students and no adult,
which the repair scripts and the roster import handle rather than the owner.

The 222 student links with no relationship, and the panel showing `Child` for
them, are untouched by all of the above.
