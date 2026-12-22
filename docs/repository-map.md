# Pulse repository and documentation map

Owner clarification, local Git verification and content refresh:
December 5, 2026 (Pacific). Amended the same day to record `pulse-main` as a
legacy worktree rather than an active line.

This file is referenced by `AGENTS.md`, which tells agents to read it first. If
you move or rename it, update that reference in the same commit.

## Product principles — easy starting point

Read `docs/product-principles/README.md` and
`docs/product-principles/product-intent.md` for durable owner-agreed principles.
That folder deliberately excludes delivery logs, release evidence and dated
handoffs. Current decisions and implementation status remain in
`docs/odeon-delivery-control.md`.

## One repository, one shared history

| Location | Role | Branch at verification |
| --- | --- | --- |
| `/Users/brunowong/pulse` | Canonical repository and owner's working location; contains the shared `.git` directory | `main` at `3a491eac` |
| `/Users/brunowong/pulse-main` | **Legacy worktree — do not start work here.** Its uncommitted contents are archived and drill-verified, its branches are on origin, and the worktree itself is still present with removal pending | `release/odeon-consolidation-20261126` at `08550de7` |
| `/private/tmp/pulse-agent-check` | Scratch comparison checkout, detached | `5ed472ef` |
| `/private/tmp/pulse-normalized-check` | Scratch comparison checkout, detached | `eaedc8b8` |

Every folder's `.git` points into the first repository's `.git/worktrees/…`;
they share Git objects and branch history. A worktree is a folder for a
checked-out branch, not a second repository or a "sub-branch". The folder name
`pulse-main` does not mean its branch is `main`.

At verification, `main...release/odeon-consolidation-20261126` was `317 21` —
317 commits on `main` the release line does not have, and 21 on the release line
`main` does not have. The `pulse-main` worktree had 216 changed paths
uncommitted. The locally cached `origin/main` matched `main`. These are dated
observations, not instructions to reset, merge or delete anything.

## Environments

Four places the app can talk to, with different rules. Check this before running anything that
writes.

| Where | Holds | Safe to write? |
| --- | --- | --- |
| `.env.local` | Odeon **production** - `jbrntsxmibfldocsuslt` | Only when you mean to change production. A local write is a production write. |
| `.env.local.staging-backup` | **Odeon staging** - `xpnygavujqmzkdmcktdm`. Holds the seeded demo academies (Cobra Kai, Kumon) served by the showcase environments that point at the owner's portfolio. | **Populated on purpose.** Rebuilding or deleting it destroys the showcases. It is not production evidence. |
| Docker Postgres | An isolated rehearsal database: migrations, restores, synthetic data | **Yes - this is the only safe place to try schema changes.** See the Docker execution path in `docs/admin-workflow-rollout.md`. |
| Vercel Preview env | Demo credentials carried into preview deployments | Changing or removing them needs explicit owner approval. |

The old rule "`.env.local` points at dormant staging" is superseded: `.env.local` now reaches
production, and **Odeon staging** - the seeded demo academies behind the portfolio showcases - moved
to the backup file. That inversion is recorded with its date in
`docs/odeon-delivery-control.md` item 8.

## Schema baseline and rehearsal

The repository holds migration history, not a starting schema. Replaying only
`supabase/migrations` into an empty database fails on the first file, because the base tables
(`tenants`, `people`, `students`, `enrollments`, the band tables and the rest) were created in the
hosted project and never captured here.

```sh
bash scripts/security/rehearse-migrations.sh <path-to-schema-baseline.sql>
```

That starts a throwaway `supabase/postgres` container, applies the baseline, then every migration in
order, and fails only when a migration needs a `public` object that is absent. Platform-schema noise
(`auth`, `storage`, `realtime` grants) is expected when replaying a `--no-owner` dump and is not a
failure. A clean run reports the public table and function counts and `PASS`.

**Current baseline:** `main-schema-20261221.sql` in
`/Users/brunowong/odeon-private/staging/baseline/` - schema-only, 165 tables, exported read-only
from production on 21 December 2026 by `export-main-schema-20261221.sh` in the same folder.

It lives outside this repository on purpose: it describes production and must not ship with the
code. Refresh it whenever the base schema moves, or the rehearsal starts reporting live tables as
missing. Plain Postgres cannot replay it - the dump needs `supabase_vault` and friends - which is
why the script uses the Supabase image rather than the stock one.

## The enrolment schema

`supabase/migrations/202612070002_native_enrollment_schema.sql` builds the enrolment schema:
`native_enrollment_drafts`, `native_enrollment_identities`, `native_enrollment_operations`, the
seven functions that serve them, and the three helpers they call that had no migration
(`operational_onboarding_gateway`, `validate_operational_reservations`, `validate_operational_setup`).

The definitions were taken from the live database with `pg_get_functiondef` and
`pg_dump --table`, so they match production rather than a retyped approximation. Every statement
is re-runnable, which means the file is safe on a database that already has these objects and
also builds them from nothing. Both directions were checked in a rehearsal container by dropping
the objects and applying this file alone.

The tables carry no grant for `anon`, `authenticated` or `service_role`, and every function in the
file is revoked from those first two roles and granted to `service_role` alone. `native_enrollment_gateway`
is `SECURITY DEFINER`, so the role calls it and never touches the tables, and an `anon` call is refused
with `permission denied for function`. Every caller in the app is a route handler using `supabaseAdmin`,
so this matches what the code does. The rehearsal's dump grants those tables to all three roles because
that is the Supabase image default; production does not, and the migration states the closed posture
explicitly instead of copying the dump.

## Who may enrol

`202612070003_enrollment_member_access.sql` makes enrolment ordinary operational work: any active
member of the school may open it. `operational_enrollment_member()` accepts any active membership, and
the file swaps it into the six enrolment functions that authorise, reading each one with
`pg_get_functiondef()` so a definition that changed since the baseline is carried over rather than
reverted. `operational_onboarding_owner()` is untouched, because invitations, calendar provisioning,
terms and setup writes depend on it.

The enrolment picker reads services, teachers and rooms through `operational_onboarding_gateway`, so
that function now runs the member check for `p_action='read'` and the owner check for everything else:
members read the setup, the owner still writes it.

A caller with no membership of the school is refused with `Enrolment requires a membership of this school`.

## Applying a migration to MAIN

`supabase/.temp/linked-project.json` points the CLI at Odeon-staging (`xpnygavujqmzkdmcktdm`,
us-west-2), so `npx supabase db push --remote` run from this repository migrates staging. Migrations
reach MAIN through `scripts/apply-migration.sh` instead:

```sh
bash scripts/apply-migration.sh supabase/migrations/<file>.sql
```

It asks for the MAIN database password (Supabase -> project settings -> Database), applies the file in
one transaction, and writes nothing if a statement fails. MAIN is `postgres.jbrntsxmibfldocsuslt` on
`aws-1-us-west-1.pooler.supabase.com`, with the CA certificate at
`/Users/brunowong/Downloads/odeon-main-ca.crt`. The script refuses a staging user, refuses to run
without the certificate, and prints the target and the file's sha256 before connecting.
`PGPASSWORD`, `PGHOST`, `PGPORT`, `PGUSER` and `PGDATABASE` override the target, which is how it was
checked against a local container: a clean apply, a re-run, and a failing file that left no table
behind.

The dashboard SQL editor does the same job for the same two files if a password is not to hand.

Production holds no `supabase_migrations` history for these files, so the CLI would offer to replay
every migration it cannot account for. Applying the file that changed is the smaller step.

## Authority and safe working rules

1. Open and work in `/Users/brunowong/pulse`. It is not a frozen recovery copy.
2. Read the actual `AGENTS.md` and referenced guidelines at task start. Do not
   infer working location, production state or owner approval from folder or
   branch names.
3. Keep the release worktree as evidence and WIP. Read specific files there when
   comparison is relevant, but do not silently develop there or merge/copy its
   entire application tree. Reconcile bounded changes against the original UI.
4. The scratch checkouts under `/private/tmp` are comparisons, not active lines.
   They are detached and disposable, but removing them still requires the backup
   and recovery gate in `branch-and-worktree-rules.md` — the rules do not carve
   out an exception for `/tmp`.
5. Future consolidation requires reviewed scope and the backup/recovery gates in
   `branch-and-worktree-rules.md`. Preserve the protected vision branches
   (`integration/odeon-release-20261030`,
   `backup/odeon-before-integration-20261030-105257`).

Read-only verification (from any shell):

```sh
git -C /Users/brunowong/pulse worktree list --porcelain
git -C /Users/brunowong/pulse status --short --branch
git -C /Users/brunowong/pulse-main status --short --branch
git -C /Users/brunowong/pulse rev-list --left-right --count main...release/odeon-consolidation-20261126
```

## Documentation responsibilities

- `/Users/brunowong/pulse/AGENTS.md`: working, implementation and UI approval rules.
- `/Users/brunowong/pulse/docs/odeon-delivery-control.md`: canonical current
  delivery index. Update this rather than creating another next-session handoff.
- `/Users/brunowong/pulse/docs/staging-and-release-workflow.md`: standing release
  policy; local development does not authorize production or configuration writes.
- `/Users/brunowong/pulse/docs/branch-and-worktree-rules.md`: branch, worktree and
  backup gates.
- `/Users/brunowong/pulse/docs/linear-blocks.md`: how Linear issues are titled,
  routed and referenced.
- `/Users/brunowong/pulse-main/docs/odeon-delivery-control.md`: retained historical
  release/WIP evidence. Its chronological "current/latest" labels are not the
  canonical current queue. Consult the canonical index first.
- Linear: outcome and status tracker, not independent proof of release acceptance.

Historical proposals, rejected interfaces, dated test counts and temporary
artifacts must remain labelled as such. Restored browser autosave does not prove
complete configuration recovery, account persistence or signed-in acceptance.
