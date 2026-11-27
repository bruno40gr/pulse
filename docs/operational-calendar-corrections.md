# November 26: live onboarding connection (local implementation, not deployed)

> Current status: calendar, preview, gateway, settings gate and owner-policy
> support were installed in live Odeon under the approval recorded in
> `docs/native-enrollment-promotion-20261126.md`. Application deployment and
> enablement remain pending; Band-removal SQL was not installed. Use
> `docs/odeon-delivery-control.md` for the source-to-live ledger. Sections marked
> historical below describe earlier checkpoints, not today's installed state.

The additive `202611260003_operational_onboarding_policy.sql` upgrade replaces
the blanket checkpoint with server/database resource validation. Apply it only
after its workspace/calendar prerequisites. It is now installed under the
recorded live approval; do not reapply this source file as a new migration.

When the operational-calendar flag is enabled, School onboarding points to
`/dashboard/calendar/setup`. This is an owner-authorized tenant workflow, not the
sample onboarding screen. It reads native instructor IDs and operational series,
preserves unrelated workspace state, and saves with revision checks. An empty
account stays empty until the owner explicitly adds the reviewed Headliner room
list to a draft and saves. No fictional students, instructors or hours are seeded.

Owner review creates immutable room-ID/calendar-label bindings in a private
table. Mutable setup flags or matching display names alone are not identity
verification. The ordinary workspace save cannot edit policy-protected setup or
promote a policy. Only the authenticated owner onboarding gateway can do that.

Correction previews, actual applies and reversals invoke the same audited writer
and then validate its resulting confirmed reservations in the same transaction:

- Saved timezone and active native instructor identity.
- Exact room capacity and explicitly reviewed total people, including staff.
- Session service compatibility; no implicit all-services default.
- Monday-based baseline hours, effective-from weeks, date overrides and full or
  partial time off, using existing onboarding field names.
- Explicit external room/teacher reservations and reviewed commitment horizon.
- Existing teacher, student and exclusive-room overlap checks in the writer.
- Workspace revision/content changes invalidate preview approval.

Explicit cancellations remain possible without complete policy. Denied changes
roll back occurrences, revisions and audit records atomically. Existing room
bindings cannot be silently redirected by renaming editable fields.

## Historical onboarding checkpoint blockers (superseded where noted above)

- There is still no owner-reviewed native operational schedule provisioning or
  new-lesson creation flow. The correction calendar cannot populate an empty
  account. Hosted inspections previously found no operational calendar tables.
- Owner confirmation of the actual timezone, native room/instructor mappings,
  commitment horizon, service assignments, headcounts and capacity interpretation
  must occur in the intended tenant. An unchecked draft is not that confirmation.
- The four unknown room capacities remain blank. No minimum was promoted to an
  exact capacity. Those rooms cannot schedule until confirmed.
- Operational series are one-student lessons; exclusive room reservations remain
  conservative. This does not implement shared-session/group roster capacity.
- Availability and external commitment editing currently use structured JSON
  controls, with database validation. This is not the complete existing school
  onboarding experience or a finished nontechnical-owner editor.
- Production/staging migration, configuration, deployment and enablement remain
  unapproved and were not performed. Full hosted release verification is pending.

# Operational calendar — release-baseline integration

## Status — November 26, 2026

Local, uncommitted integration onto release `78004b9`. No production query,
migration application, data population, configuration, deployment or enablement.
This document describes the narrow operational slice now present in
`/Users/brunowong/pulse-main`, not every older calendar experiment.

## Preserved release behavior

The released BandOS enrollment/membership mapping, Contacts/family profiles,
retired production contact panel, full-width SMS/email composer, School Setup
email template management, mentions, notifications and follow-ups are retained.
Their source files are not copied from the older integrated release worktree.
Shared drawer components remain the versions from `78004b9`.

Only the operational API/model/UI and their tests/migrations are carried over.
The page is `/dashboard/calendar`; page and navigation require the exact public
opt-in `NEXT_PUBLIC_ENABLE_OPERATIONAL_CALENDAR=true`. API access separately
requires `ENABLE_OPERATIONAL_CALENDAR_CORRECTIONS=true`, a dedicated
`OPERATIONAL_CALENDAR_PREVIEW_SECRET` of at least 32 bytes, verified owner identity
and a non-demo account. No flag or secret was configured by this integration.

There is no historical loader fallback, attendance import, sample workspace
mutation, shared-session population, Services reader change or old Contacts UI.
The older source-calendar wrapper and its historical snapshot migration are not
included. Navigation adds only the default-off operational link.

## Storage and correction boundary

Installed source migrations `202611240002`, `202611240003` and `202611240004` add separate
series, effective-date segments, occurrences and audit records. They reference
existing tenant, enrollment, student, person, instructor and membership identity.
The runtime does not require subscription-reconciliation staging tables.

A series supports one weekly source-linked commitment and an explicit timezone
and bounded horizon. Corrections require a reason and expected revision:

- Change a series from an effective date, preserving earlier occurrences and all
  exceptions. A retained ordinary occurrence before that date, or any preserved
  exception, consumes its original Sunday-based week. Same-date ordinary rows
  remain editable. No backfill before the effective date is generated.
- Move/cancel an individual occurrence, preserving its original date and identity.
- End a schedule from an explicit local date/time in its verified series zone.
  Confirmed lessons with actual scheduled starts at or after the boundary are
  cancelled, including moved exceptions. Earlier starts, prior cancellations,
  occurrence IDs and source evidence are preserved. No boundary is prefilled.
- Reverse only the audited revision head whose after-image still matches. The
  reversal is a new audited change and rechecks current constraints.

Preview executes the correction in a rollback-only subtransaction. A five-minute
HMAC approval binds tenant, reviewer, authentication source, exact correction and
preview fingerprint. Apply revalidates the preview under retained database locks.
The gateway alone is security-definer/service-role executable; operational tables
and internal functions remain denied to browser and service roles directly.

Database checks revalidate source ownership and lifecycle, tenant-local teacher identity,
stored operational resource overlaps, horizon and timezone transitions. DST gaps,
folds and transition-crossing lessons are rejected. Conservative table locks may
temporarily block enrollment/person/membership writes; this is not a high-volume
booking architecture. Weekday regeneration may replace ordinary occurrence IDs;
attendance/billing/external references are not supported yet.

## Important unresolved behavior

BandOS remains authoritative for its membership mapping. In operational-calendar
mode removal now requires reviewed cancellation first, as detailed in the latest
BandOS section below; it never silently chooses a cancellation boundary.
Ordinary calendar reads reject sources that are not explicitly active in both status
fields, or whose tenant/student/source identity is missing, changed or ambiguous.
The explicit owner-only lifecycle review may also read a source ended in both
status fields; mixed/unknown status and missing/ambiguous source identity remain
denied. The page marks this mode as stored-history review, not active enrollment.
The directory remains a list of stored series,
not a certification that each source remains active. Already-loaded browser data
is a snapshot, not a live membership subscription. Further corrections and fresh
ordinary reads fail lifecycle checks after removal. The owner can now preview and
apply `end_schedule` from lifecycle review. Its boundary is part of the audited
before/after image, blocks all ordinary series/occurrence edits until reviewed
reversal, and is included in preview identity. Reversal requires an active source
and reruns teacher/resource/horizon checks. Rejoining never restores lessons
automatically. Enrollment evidence changes invalidate outstanding previews.

The local BandOS require-review workflow now closes that orchestration gap.
Cancellation and removal remain two deliberate operations, not one atomic action.
The later membership/enrollment removal itself is transactional. This has not
been migrated, deployed or enabled; released production behavior is unchanged.

Teacher lifecycle authority, seven pending subscriptions, shared sessions,
verified room identities/capacities and complete relevant occupancy remain gates.
Timezone is now configurable per school; Headliner confirmed Pacific, but live
setup remains unsaved per the latest record. Effective start/horizon and source evidence still
need approval. All 221 private worksheet records remain unreviewed.

No population/recovery writer is included. Historical private audit artifacts
are not fresh production proof; their reconciliation-table prerequisites must be
checked before reuse. Migration application, population, deployment and
enablement each require separate explicit approval.

## Backup and recovery

Verified backup:
`/Users/brunowong/pulse-backups/calendar-integration-20261126T175529Z/`.
Second local private copy:
`/Users/brunowong/odeon-private/calendar-integration-backup-20261126T175529Z/`.

The drill recovered 1,257 refs from the bundle, replayed staged/unstaged patches,
restored untracked/ignored source/configuration files and compared file hashes,
permissions and Git status for both worktrees. Dependencies/generated output are
excluded. Both copies are on the same machine, not an offsite backup.
The initial drill caught POSIX permission differences caused by the private
umask; the corrected drill restored recorded permissions and passed before any
integration edit. No source data or ref was discarded.

The original `/Users/brunowong/pulse` mixed worktree remains unchanged and is not
the calendar integration target. No merge, branch rewrite, reset, stash, deletion,
commit or push occurred. Continue this bounded integration in
`/Users/brunowong/pulse-main`; do not deploy it until the stated gates clear.

## Validation commands

Run from `/Users/brunowong/pulse-main`:

```sh
./node_modules/.bin/tsc --noEmit --incremental false
HEADLINER_REVIEW_ROOT=/Users/brunowong/headliner-app node --test scripts/security/*.test.cjs
node scripts/security/check-operational-calendar-postgres.cjs
```

The PostgreSQL rehearsal uses a disposable network-isolated PostgreSQL 17 Docker
container with synthetic identities and no project environment or live data.
The browser rehearsal uses a loopback synthetic transport at 1440/390px and
externally cached esbuild/Playwright tooling. It is not a deployed browser-to-API-
database acceptance test. See the integration validation section below for actual
results; commands alone do not establish a pass.

## Historical integration validation — November 26, 2026

- Untouched `78004b9` baseline: 1,204 security tests passed.
- Integrated release: 1,225 security tests passed (the existing release suite,
  18 calendar tests and three new page/navigation/integration contracts).
- TypeScript, focused ESLint and diff whitespace checks passed.
- Docker PostgreSQL rehearsal passed 56 atomic-denial cases, nine weekly-boundary
  preview/apply/reversal scenarios and its two-client stale-apply race.
- Browser rehearsal passed at 1440/390px using released drawer components:
  delayed skeletons, move/cancel, effective-date correction, exception preservation,
  preview invalidation, audited reversal, stale-save reload, Escape and no page
  overflow/runtime errors. Transport is synthetic; API and database were tested
  separately, not as one deployed end-to-end flow.

At that checkpoint only two existing tracked release files were edited: navigation adds the exact
public opt-in link; the synthetic harness adds an optional RPC-result callback
without replacing released JSON loading or range-filter behavior. No environment
files, flags, dependencies or release feature components were changed.

## Historical lifecycle read guard — November 26, 2026

- Full security suite: 1,226 passed, none failed or skipped.
- TypeScript, focused ESLint and diff whitespace checks passed. The initial
  combined check exceeded the command time limit; separate reruns passed.
- Isolated PostgreSQL: 67 atomic-denial cases, including 11 new read denials
  covering ended/unknown source statuses, missing source fields, tenant mismatch,
  changed person identity and duplicate source identities; nine weekly-boundary
  scenarios and the existing stale-apply race also passed.
- Each new denied read preserved stored occurrences, revision and audit; restoring
  the active synthetic source restored readability.
- No released BandOS endpoint, runtime settings, dependencies or UI were changed.
- Changes remain local/uncommitted; no production migration or enablement.

## Reviewed schedule ending validation — November 26, 2026

- Full security suite: 1,228 passed, none failed or skipped.
- TypeScript, focused ESLint and diff whitespace checks passed.
- Isolated PostgreSQL: 73 atomic-denial cases and nine weekly-boundary scenarios;
  cancellation preview/apply/reversal checks additionally cover moved exceptions
  on either side of the boundary, exact-boundary inclusion, prior cancellations,
  unchanged subscription state/history, active-only reversal, ordinary-edit and
  regeneration denial, source-evidence staleness, DST folds/gaps and new conflicts
  blocking restoration. Two-client stale-apply races passed for both ordinary
  correction and schedule cancellation: one winner and one audit receipt each.
- Synthetic browser rehearsal passed at 1440/390px, including explicit lifecycle
  review, empty initial boundary, cancellation preview/apply, changed-boundary
  approval invalidation, existing editing/reversal and keyboard/overflow checks.
  It is not a deployed browser-to-API-to-database acceptance test.
- No production migration, settings, population, deployment or enablement. The
  three migration files were then local source (now installed); this is not a patch
  procedure for a database where earlier versions have already been applied.
- Original mixed worktree contents, modes and Git status match the verified
  backup; 1,411 existing release files remain byte-identical to `78004b9`.

## Next Beta promotion candidate (recommendation, not approval)

After the calendar, assess a narrow **Enroll & Book** slice against the verified
operational calendar and released Contacts identities. Do not copy the entire
sample academy store or promote sample completion as live booking/payment.
Prerequisites include verified staff/rooms/availability, canonical enrollment and
booking writes, permissions, stale/duplicate booking protection and recoverable
completion. This is sequencing advice, not a completed readiness audit.

Teacher Day should follow, not precede, this foundation: the existing
`docs/beta-integration-progress.md` records missing live staff-to-teacher identity
and unsent attendance/notes/message state. School Setup timezone and rooms are
dependencies for calendar/booking, not authority to promote the entire prototype.

## Shared onboarding settings reader — November 26, 2026

The user confirmed that room capacity belongs in school onboarding and must be
readable by the main app; actual room capacity and current staff availability
are still awaited. This is required before live booking/population/enablement,
not before local implementation with synthetic fixtures.

An additive, default-off `GET /api/academy/operational-settings` now projects
the saved tenant's `academy_workspaces.state.setup` at its saved revision. It
requires `staff.read` (or owner), denies demo accounts, uses private/no-store
responses and shares the existing server calendar flag. It has no writer,
sample fallback or new table. No flag was enabled.

- Rooms retain location/room IDs and configured services; missing/invalid
  positive integer capacity is returned as null with a configuration issue.
- Explicit teacher availability, effective weeks, date overrides and time off
  are projected without private notes or unrelated staff fields. Malformed or
  missing availability returns null, never legacy/default working hours.
- Onboarding uses Monday=0 through Sunday=6 and minutes from midnight. The
  existing editor's 06:00–22:00 validation is preserved, not silently broadened.
- Teacher setup IDs are not verified native instructor/person IDs. The reader
  reports that mapping as unverified and always returns `booking_ready: false`.
- No calendar writer or booking consumer uses these settings yet. Server-side
  capacity/availability enforcement and source identity mapping remain required.
- The current onboarding route is a sandbox without a tenant-selected live
  workspace; tenant mode requires an already-provisioned non-sample workspace.
  This change does not provision storage or make browser-local edits live.
- Existing onboarding capacity/availability editors and their save endpoint were
  not changed. Their defaults are not proof of reviewed real configuration.

Current validation: all 1,236 security tests passed, including eight new reader
and authorization contracts; TypeScript, focused ESLint and diff whitespace
checks passed.
API reads/revision refresh were exercised with synthetic transport, not a live
onboarding-to-database-to-calendar browser flow. BandOS removal orchestration was
still unresolved at that checkpoint; the subsequent section records its integration.

## BandOS required cancellation review — November 26, 2026

Local/default-off implementation now uses **require review**, not a background queue:

- With `ENABLE_OPERATIONAL_CALENDAR_CORRECTIONS=true`, DELETE requires the owner,
  rejects cross-origin requests and uses service-only `remove_band_member_with_calendar`.
  It inspects saved enrollments, resolves the existing reconciled Band mapping on
  the server, then passes exact targets and a saved-state fingerprint to removal.
- Under the same calendar/source table locks as correction apply, removal checks
  fresh ownership, tenant/person/student identity, unchanged enrollment/membership
  state, and **every** linked series. Missing cancellation boundary or confirmed
  occurrences whose actual start is at/after it returns review-required with no writes.
  Pre-boundary lessons/history are preserved. No selected date/time is inferred.
- The removal dialog stays open on denial, shows a tenant-bound link to the exact
  series in lifecycle review, and instructs the owner to apply cancellation and
  return/retry. Calendar rejects missing series or wrong-school links instead of
  selecting another schedule. Every retry rechecks saved state.
- Only after review does one database transaction end the matching enrollments
  and remove membership. Failure rolls both back. Concurrent removals have one
  winner; changes between inspect/remove invalidate the fingerprint.
- Separate database triggers prevent unresolved calendar-linked enrollment ending
  and unresolved band-linked membership deletion through other paths, including
  the legacy delete-first endpoint if its runtime flag is later disabled. The
  membership guard is deliberately conservative for ambiguous reconciled Band
  identity; it does not require cancelling unrelated private lessons.
- Cancellation is already audited by the calendar operation. It is saved first,
  separately from removal: failed removal leaves membership intact and cancellation
  visible for retry or reviewed reversal. There is no combined rollback, automatic
  re-enrollment, automatic restoration or claim of deployed end-to-end atomicity.
- The gateway trusts the service-only caller to resolve Band target identity with
  `currentBandEnrollments`; browser clients cannot supply enrollment targets or call
  the function. Direct service-role misuse is not an untrusted-client boundary.
- New prerequisite migration: `supabase/migrations/202611260001_band_calendar_removal.sql`
  (repository-relative). Band-removal SQL remains uninstalled under the recorded
  approval; its calendar prerequisites are now installed. Resolve it before
  enabling the calendar-linked BandOS removal path.

Validation:
- Full security suite: **1,239 passed**, none failed/skipped.
- TypeScript, focused ESLint and whitespace checks passed.
- Disposable PostgreSQL: **80 atomic-denial cases**, nine weekly-boundary scenarios,
  correction/cancellation races, and new removal stale/auth/target/trigger denials,
  injected delete-failure rollback and two-client removal race passed.
- Synthetic transport browser rehearsals at **1440/390px** passed both actual
  BandOS removal dialog denial/review/retry and actual Calendar tenant/series
  lifecycle deep-link plus existing correction/cancellation regressions. These
  exercise actual components, not a deployed end-to-end application/database.
- Scope intentionally expands from two to **five tracked release modifications**:
  existing navigation/harness plus BandOS member route, workspace and route tests.
  No dependencies, environment files or feature flags changed; original mixed
  worktree remains untouched. Onboarding enforcement and real configuration
  verification are still separate unfinished gates.

Data still needed: confirmed IANA timezone; location and room name/identity,
capacity and whether it counts students or everyone in the room; permitted
services; each current teacher's recurring hours with effective dates, locations,
breaks, dated overrides and time off. Existing lessons, room bookings and other
blocking duties must also be reconciled—availability alone does not prove a slot
is free. No private roster or capacity was inferred from sample records.

## Saved-settings scheduling safety checkpoint — November 26, 2026

**The complete local migration set now intentionally blocks confirmed scheduling
and all reversals.** Earlier positive move/regeneration/restoration rehearsals
describe the underlying correction engine before this final checkpoint. They
are not evidence that live booking is enabled or that onboarding resource policy
has been implemented.

- Added `supabase/migrations/202611260002_operational_calendar_settings_gate.sql`
  (installed later under the recorded approval)
  (repository-relative), after the BandOS removal prerequisite. It wraps the
  internal correction entry point, keeping both it and the renamed underlying
  writer inaccessible to browser and service roles. Only the existing
  owner-authenticated gateway can invoke the wrapper as its function owner.
- Saved `academy_workspaces` state must exist, be non-sample, and provide one valid
  school timezone matching the selected series. Otherwise scheduling fails with
  an actionable configuration-required response. Even valid saved timezone/setup
  does not bypass the final unverified-resource denial. No name match, supplied
  native UUID, editable readiness field or sample default is treated as evidence.
- Until native teacher/person, room/location and service mappings plus occupancy
  policy are implemented and reviewed, confirmed occurrence changes,
  series regeneration and **every reversal** remain blocked. This deliberately
  includes reversals that might only release reservations; there is no partial
  classification of reversal safety yet.
- Owner-reviewed `end_schedule` and explicit occurrence cancellation remain
  available, subject to their existing strict lifecycle/source/revision/audit
  checks. BandOS can still finish the require-cancellation removal flow. No
  automatic restoration follows rejoining.
- Preview/apply lock saved workspaces alongside calendar/source state, including
  the absent-workspace case. Preview identity now includes saved workspace revision
  and a hash of setup content; neither private setup fields nor notes are exposed.
  Any workspace revision change (even unrelated snapshot changes) deliberately
  invalidates approval conservatively. Direct setup-content changes without a
  revision increment also invalidate approval. Missing workspace has an explicit
  null identity, so provisioning changes it too.
- At that historical checkpoint this modified the preview source, which requires the
  existing academy-workspace migration before it. It is **not** an upgrade recipe
  for a database with earlier calendar migrations already applied. No production
  migration, provisioning, save, deployment or enablement was performed.

Validation at this checkpoint:
- Full security suite: **1,241 passed**, no failures/skips.
- TypeScript, focused ESLint and whitespace checks passed.
- Disposable PostgreSQL: **95 atomic-denial cases**, nine weekly-boundary cases,
  existing correction/cancellation/removal races and rollback rehearsals passed.
  The final tests apply the safety checkpoint after engine regressions and prove
  missing/sample/malformed settings, timezone mismatch, forged readiness,
  restoration and direct underlying-writer access all fail. Cancellation with
  missing settings, absent-to-provisioned workspace approval invalidation and
  stale settings revision/content rejection also passed.
- Actual Calendar UI at 1440/390px passed configuration-denial rendering without
  an Apply action, alongside existing lifecycle/deep-link/cancellation checks.
  Transport is synthetic; successful scheduling fixtures intentionally exercise
  the underlying engine contract, **not** the gated live configuration.
- The tracked release allowlist remains five files; new work stays within the
  previously untracked operational integration files plus the new gate migration.

Still unfinished: live onboarding provisioning/save workflow, durable reviewed
identity mappings, capacity semantics/service compatibility, effective staff
availability and exceptions, existing reservations, and enforcement that permits
verified bookings. The safety checkpoint prevents accidental scheduling while
these are incomplete; it does not claim to implement them.

## Owner room capacities in sample onboarding — November 26, 2026

- Owner confirmed Kids n Keys is the Tiny Keys room: capacity 10. Named capacities
  are Performance Room 30, Recording Studio 6, Control Room 4. Historical review
  connects the owner drum/semi-private rule to Green Day, Maroon 5, Rolling Stones
  and Pink Floyd: 6 each. Minimum 3 remains a lower bound, not an exact value for
  other unconfirmed rooms. Teacher/other-occupant inclusion is still unconfirmed.
- Read-only hosted inspection found no academy workspace or operational calendar
  table in production. Staging has one revision-4 non-sample workspace, but no
  location records. No hosted data/schema writes were attempted.
- The current browser sample onboarding seed now uses the confirmed values. A
  versioned one-time retrofit changes only capacities of exact reviewed room
  names at the Headliner Music Academy sample location, preserving stable IDs,
  services, private data, unknown rooms and all edits made after that retrofit.
  Tenant loading never invokes this retrofit. No sample-to-live promotion occurs.
- Existing browser sample workspaces get the update on next load of this local
  version and use their existing local persistence. New samples get it immediately.
  This is NOT an update to a deployed browser, a live settings backfill, or a
  global change to shared onboarding minimum-capacity validation.
- Sample booking reads these same room records; a test proves Kids n Keys rejects
  requested capacity 11 and accepts 10 with other checks satisfied. That existing
  check measures required participant capacity, not proven total physical people.
  Operational scheduling remains blocked by the unverified-resource gate; this
  sample update does not complete or enable production capacity enforcement.
- Validation: 1,453 combined security/academy tests passed; TypeScript, focused
  ESLint and whitespace checks passed. Actual onboarding table and editable
  capacity browser checks passed at 1440/390px using synthetic sample data, with
  no runtime errors or writes. Scope adds two intentional tracked modifications:
  sample seed adapter and DemoWorkspace sample-load integration, for seven total.