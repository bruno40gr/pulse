# Family merge decisions — 12 December 2026

Owner decisions for the duplicate household containers found on 12 December.
This list is the authority: the repair script executes these pairs and refuses to
infer any others (`scripts/merge-duplicate-households.mjs --pair=<keep>:<drop>`).

## Applied 12 Dec (after review)

Every pair below was merged with an explicit `--pair`; nothing was inferred.

| Household | Kept | Result |
|---|---|---|
| Quach | Binh | Karen co-holder; Bryson, Aidan and Binh on one account; Aidan's container deleted |
| Berns | Sam | Jonathan and Arya both students of Sam's account |
| Cassada | Anna | David co-holder; Dawson and Evie together |
| Manalo | Christina | Jonathan co-holder; Calista and Mathis together |
| Metivier | Inga | John co-holder; Mantas and Amanda together |

Smeja/Gaskey was listed as a candidate and **deliberately skipped** (owner: one
family, two accounts). Accounts went from 243 to **239**; students stay at 307;
holder rows keep every adult.

`scripts/report-duplicate-households.mjs` now passes: 0 split households, 0
accounts with students and no holder.

## Why duplicates exist

Every duplicate was created **after** the household already existed:

| Duplicate container | Created | Household already existed since |
|---|---|---|
| Jonathan Manalo | 3 Oct | 24 Sep (Christina Manalo) |
| David Cassada | 3 Oct | 24 Sep (Anna Cassada) |
| Shyrel Gaskey | 3 Oct | 24 Sep (Rachel Smeja) |
| Aidan Quach | 18 Nov | 24 Sep (Binh Quach) |
| Jonathan Berns | 18 Nov | 24 Sep (Sam Berns) |
| John Grigg | 18 Nov | 24 Sep (Inga Metivier) |

The enrolment flow creates an account named for the new student and copies the
adults onto it instead of attaching the student to the household that already has
them. Cleanup is therefore recurring until that write path changes.

## Decisions

Keeper = the original 24 September household. The later container is dropped.

| Household | Keep | Drop | Notes |
|---|---|---|---|
| Quach | `2874b90c-7db1-467d-a282-91f4288c3da5` Binh | `fb69b874-d84e-480a-aeec-5195f6e014c9` Aidan | Karen is co-holder; Bryson stays; Aidan moves |
| Berns | `1a3111aa-e588-4169-8c7e-212784ebd4ad` Sam | `6771e198-5c51-4c7c-829c-d177e60bc3b7` Jonathan | Owner: Sam holds Arya **and** Jonathan |
| Cassada | `94dd0f17-9c67-4925-b892-ae0d26da114d` Anna | `3a32dd36-ab5b-40cf-b954-c6f462db503c` David | Both accounts name both adults; Dawson and Evie join |
| Manalo | `c08d1b03-5594-4ba4-b3b3-fb4a0b88d7c0` Christina | `f72bf609-fd09-4026-8962-181ee6b3b67a` Jonathan | Jonathan's container copied both adults; Calista moves |
| Metivier | `2209e9ac-0bef-4bc8-8631-28c60f8f493c` Inga | `29e7f55c-7e78-4f68-9546-e343a065048c` John Grigg | Amanda moves; John becomes co-holder |

**Not merged, by owner decision:**

- **Smeja / Gaskey is one family.** Rachel Smeja holds her own account and is a
  co-holder on Shyrel Gaskey's account; the family view already shows one family
  with Rachel as account holder and Anastasia enrolled. Both accounts stay.
- **Crystal Quach** (`4100d379-eba1-43a8-bf41-cbc8dd05bb43`) is a separate
  household; untouched.
- **Burns** (Tanya / Michael) is an unrelated family. Not in scope, and never a
  match for Berns.

## What must change so this stops recurring

1. **Creation joins, never clones.** Adding a student looks up the household by
   holder (person/email) and attaches the student; it must not create a second
   account naming adults who already hold one.
2. **A guard flags the pattern.** Any new account naming a person who already
   holds an account fails review instead of waiting for the next cleanup pass.
3. **Decisions, not inference.** Identity is never derived from a surname, a
   shared phone or a holder set. This list is the record; the script executes it.

## Learnings recorded for future passes

- A holder-set match is not proof: it wrongly swept in Smeja/Gaskey, which is one
  family with two accounts that must both stay.
- Similar surnames are not identity: Berns and Burns are unrelated.
- Dates prove the cause: every duplicate is newer than the household it copied.
  Check `created_at` before proposing a merge.
- Reporting candidates as findings is not analysis. Verify each pair against the
  household links and the owner's decision before proposing it.
