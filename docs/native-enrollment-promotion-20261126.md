# Connected enrollment promotion — November 26, 2026

> Current workflow status and ordered completion gates are in
> `docs/odeon-delivery-control.md`. This file retains chronological evidence;
> earlier “unapplied” statements are superseded by the approved-installation
> section. Catalogue export source fidelity is still an open gate, despite the
> initial download tests below.

## Current status — database support installed, booking stays off

### Preserve the owner's existing catalogue before any switch

Owner explicitly confirmed the existing Services & programs configuration to
preserve is **30 and 60 minutes, private and semi-private**; do not ask them to
redefine these. Preserve levels, scheduling, plan links and curriculum too.
Added a local-only `Download catalogue backup` action to the existing Services &
programs header. It is disabled while editor/curriculum edits are unsaved. It
downloads a versioned JSON snapshot with owner-review marker, school name/zone,
service records, level labels/selections, plans and material library. It excludes
workspace contacts/students/teachers/lessons and does no upload or storage write.
This action is available on both existing browser and connected hosts once the
code is deployed; it does not depend on turning on connected onboarding.

Desktop/mobile browser acceptance downloads and inspects the file, checks exact
30/60 and private/semi values and curriculum references, and confirms zero save
requests. Export is preservation only, not an automatic live import. Do not
enable the connected route over the current browser catalogue before backing it
up and reviewing a scoped import. No deployment or connected flags were enabled.

### Exact existing onboarding URL connected locally (not deployed)

Owner identified `https://app.headlinerma.com/odeon-demo/school-setup?section=services`.
That no-tenant route currently renders DemoWorkspace; local code confirms browser
sample storage is used without an explicit tenant. This is a local code trace,
not inspection of the owner's browser storage or authenticated hosted session.

Added `ConnectedSchoolOnboarding` behind
`NEXT_PUBLIC_ENABLE_CONNECTED_SCHOOL_ONBOARDING=true` on that **same route**.
It renders the existing SchoolSetup tabs/editor in embedded layout, loads the
active tenant through the owner-only operational onboarding API, starts with
empty live setup rather than sample defaults, and saves explicitly with revision
verification. Tab-level Save changes remains a draft; the outer Save to school
account is disabled until editor changes have been accepted. Failure/conflict
locks saving until reload. Browser sample storage is never read, cleared or
uploaded. The old route remains unchanged unless that opt-in is enabled.

Independent server flag `ENABLE_CONNECTED_SCHOOL_ONBOARDING=true` permits this
settings API while enrollment and calendar corrections stay off. Owner/tenant
authorization is unchanged. No hosted environment flags, deployment or school
setup writes were performed. Existing source catalogue still needs deliberate
recovery/review; turning on this route will not magically import browser records.

SchoolSetup now honors saved school level labels and omits fictional material
library/discount seeds in live mode. This is not a claim that every onboarding
tab is production-ready: separate curriculum/material-library/discount persistence,
new-teacher native identity mapping, and unsaved-navigation handling still need
reconciliation. Do not release the entire onboarding surface as finished.

New loopback browser evidence at 1440/390px checks actual Services & programs
tabs, 30/60 lengths, mixed private/semi formats, saved custom levels, retained
curriculum references, no autosave/sample import, explicit save/reload and conflict
lockout. Existing owner-room onboarding regression also passes at both sizes.
No authenticated hosted browser acceptance is claimed.

Final checks for this connection: **1,291 security tests pass**, zero skips or
failures; TypeScript, focused lint and whitespace checks pass. Evidence:
`/private/tmp/odeon-connected-school-final2-tests.log`,
`/private/tmp/odeon-connected-school-browser.log`, and
`/private/tmp/odeon-connected-school-existing-regression.log`.
Host location: `components/calendar/ConnectedSchoolOnboarding.tsx`, outside the
Beta-independent enrollment composer directory. The public URL could not be
fetched by the web tool; hosted behavior is not inferred from local tests.

### Catalogue correction — existing owner definitions are authoritative

Owner clarified the intended surface is **School onboarding → Services & programs**.
Traced it to `SchoolSetup.tsx` / `ServiceEditor.tsx`, not the abbreviated
operational editor. Operational onboarding now reuses that exact `ServiceEditor`
for service names, durations, formats, scheduling, offered levels, curriculum
references and plan selections; the duplicate field implementation was removed.
Desktop/mobile tests exercise the shared editor's 30/60 checkboxes, two formats,
custom levels, owner save/reload and timezone persistence. Existing curriculum
references and plan fields are preserved; the operational host does not yet
provide the separate material-library data, and is not claimed to replace the
complete SchoolSetup tab/navigation.

Persistence trace: the current `/odeon-demo/school-setup` wrapper uses browser
storage (`odeon:app-sample:v2`) without a tenant and `/api/academy/workspace` with
one. Native operational enrollment uses tenant-scoped owner-reviewed setup.
Browser/sample setup is not automatically promoted to a live school. Resolving
that wrapper/save-path handoff and recovering the owner's browser-saved catalogue
remain necessary before claiming the existing tab is fully live-connected.

Owner reminded us that Headliner already defined **30/60 minute** lessons and
provided `/Users/brunowong/Downloads/B2R - Manage School Private Lesson Configuration.xlsx`.
Read that workbook locally: rows identify instrument + level, with separate
30/60-minute private and semi-private columns and material fees. Do not ask the
owner to reconstruct this catalogue or infer supported formats from prices/zeros.
Rates/material fees are source evidence only; billing remains unimplemented.

The existing school-setup model already has `durations`, `formats`, `levelIds`
and academy-level names. Main operational onboarding now preserves these
independently: editable school level names, offered service levels, separate
private/semi-private/group checkboxes and arbitrary saved lesson lengths. It no
longer replaces a multi-format service with private-only JSON. A missing native
service duration no longer falls back to software-provided 30/60 options.
Browser regression saves/reloads a 30/60 service with private + semi-private and
two custom-named school levels; nothing is auto-imported into live Odeon.

Local follow-up now carries an explicit offered `level_id` and `format=private`
through editor, strict proposal and review. The API derives named school levels
from saved onboarding and admits private selection on mixed-format services.
`202611260007_native_lesson_traits.sql` is **installed with owner approval**: its writer
checks the offered level and private format and stores level ID, current school
level label and format in enrollment custom fields. Isolated PostgreSQL confirms
rollback for unknown levels/semi-private proposals and persistence of the private
level/format; desktop/mobile browser checks pass. **1,290 security tests pass**;
TypeScript, focused lint and whitespace checks pass.

Live tracked version: `20261127000643` (November 27 UTC / November 26 Pacific).
Independent readback matches normalized tested function body MD5
`41d2323d373bccc3ba7f32cd123d3cb8`; source SQL SHA256 is
`4e4947ed138e120efd8ff9a20f007bd63256c951a98e098c33c72cbfbec16633`.
Internal writer privileges remain revoked for anon/authenticated/service_role;
only the owner-checking service gateway is callable by the trusted server.
All school counts are unchanged and setup, draft, receipt, native identity,
series and occurrence tables remain empty. No catalogue import or booking.

**Release blocker:** shared semi-private roster/capacity/
ownership is still not implemented. Keep booking off; do not flatten a mixed-format
service, erase its levels, or represent semi-private as a private booking. The
existing shared setup editor is the model to reconcile, not another abbreviated
catalogue. Earlier duration-only/private-only descriptions are historical.

### Approved live schema installation — November 26, 2026

Owner approved installation in **live Odeon** with booking disabled and no
family/booking creation. Eight support migrations and one read-function source
alignment were applied through tracked Supabase migrations and independently
read back. No staging project was used.

| Source migration / purpose | Live history version |
| --- | --- |
| `202611140001` academy workspace | `20261126234031` |
| `202611240002` calendar corrections | `20261126234205` |
| `202611240003` calendar preview | `20261126234256` |
| `202611240004` calendar gateway / DST checks | `20261126234332` |
| `202611260002` settings safety gate | `20261126234356` |
| `202611260003` owner resource policy | `20261126234608` |
| `202611260005` native enrollment | `20261126235027` |
| `202611260004` existing-subscription provisioning | `20261126235146` |
| read-function source alignment | `20261126235300` |

Provisioning has no dependency on native enrollment and was installed after it;
both depend on the earlier owner policy. Band-removal and family-invitation/
terms migrations were **not** installed by this approval.

Verification: all ten new tables are empty; RLS is enabled; anonymous and
authenticated roles have no direct table access or function execution. Only
narrow gateway functions are granted to service role; workspace table retains
its reviewed existing service-role grant. All three schools' people, account,
student, instructor and enrollment counts match the pre-install baseline.
Headliner remains 316 / 264 / 296 / 22 / 523 respectively. No setup, binding,
draft, receipt, family, enrollment or lesson was created.

Local ignored `.env.local` previously had three misleading enabled flags with
empty Supabase credentials. The native server/browser enrollment flags and
calendar correction flag are now explicitly `false`. No credentials were copied,
printed or requested. Hosted app environment/deployment was not changed or
verified by this installation; running-app connection remains a separate gate.

Known owner definitions: Headliner timezone is America/Los_Angeles; catalogue
includes 30/60 minutes, private/semi-private and levels. Do not request these
again. Remaining review concerns actual native instructor/resource mappings,
room/all-person capacity and current commitment window before live booking.
Historical exports do not certify current free time.

Owner subsequently confirmed Headliner uses `America/Los_Angeles`, explicitly
requiring this to remain a school-onboarding setting rather than a hardcoded
default. The live setup remains unsaved. New schools start with a blank timezone;
onboarding copy now explains its per-school authority. Regression coverage checks
four different zones and missing/invalid values, and desktop/mobile onboarding
save/reload switches from Pacific to London through saved settings. **1,289**
security tests, TypeScript, focused lint and onboarding browser checks pass.

Source archive and approved scope: `odeon-enrollment-schema-install-20261126T234006Z/`
under both private backup roots. This is a migration-source archive, **not** a
claimed production data backup. Earlier sections below are historical checkpoints;
their "unapplied/no hosted writes" statements are superseded by this section.

Application code remains local/unreleased. The earlier read-only inspection below
predated the approved live schema installation documented above. Deployment and
feature enablement remain separate gates; older no-schema-write claims describe
only their historical checkpoints.

The approved direction is to promote the connected enrollment experience into
the main app and implement account-holder registration/T&C there, not develop
another Beta flow. Teacher Day follows enrollment; other booking types follow
Teacher Day. Shared/group/band UX is separate future work. Payments are last;
tenant isolation and authorization remain prerequisites for every release.

## Native enrollment slice in this checkpoint

### Live Odeon readiness inspection — November 26, 2026

The existing connected Supabase account successfully read the **Odeon** project
(`jbrntsxmibfldocsuslt`), not Odeon-staging. Headliner tenant `…0001` contains
316 people, 264 accounts, 296 students, 22 instructors (20 active by the current
lifecycle rule), and 523 enrollments. Aggregate checks found no orphaned
enrollment/student links, duplicate student-person rows, or people holding
multiple accounts. These are read-only findings, not enrollment acceptance.

Live database blockers:

- `academy_workspaces`, operational calendar/resource tables, native enrollment
  tables and their functions are absent. None of the new save gateways is live.
- There are 268 active private enrollments, including 180 with source subscription
  evidence, but zero have both a usable weekly day and time in either the main
  columns or the checked custom fields. Do not infer free time from this absence.
- Prior private calendar reconciliation/export evidence exists, dated November 19,
  with unresolved ownership/room/schedule cases. It is not a current confirmed
  schedule or permission to import it automatically.

Local readiness corrections:

- Owner onboarding now exposes explicit private service format and durations,
  plus the shared instructor qualification checkbox. This fixes a name-only
  service editor that could not configure what native enrollment requires.
- Contacts distinguishes BroadcastChannel `data` from window-event `detail`,
  requires the matching tenant, rejects stale responses, aborts on cleanup and
  refreshes permissions with the roster. A behavioral regression executes the
  actual effect and covers foreign/missing tenant, stale ordering and unmount.

Validation after these edits: **1,288 security tests**, TypeScript and whitespace
checks pass; focused lint has only the existing Contacts `optionsFor` warning.
Onboarding, native enrollment, shared editor and subscription correction/card
browser rehearsals pass at 1440/390px. The isolated PostgreSQL enrollment
rehearsal passes. These write/browser checks remain synthetic, not live saves.

**Awaiting owner approval:** install the reviewed prerequisite database changes
in live Odeon, with enrollment/calendar booking gates kept off. No live booking,
family creation, schema change, terms publication, invitation or deployment was
performed. Current local `.env.local` still has empty Supabase values; connected
management access is verified but does not by itself configure the running app.

Before-edit checksum backups: `odeon-live-readiness-before-20261126T233459Z/`
under both private backup roots. Test evidence: `/private/tmp/odeon-readiness-*`
and `/private/tmp/odeon-enrollment-readiness-*`.

The connected editor is now the only enrollment composer, and a new owner-only
host owns authority and persistence:

- `components/enrollment/NativeEnrollmentHost.tsx` loads tenant-scoped inputs,
  supplies the editor, shows an owner-reviewed preview, applies it, then reads
  the immutable operation receipt before treating the enrollment as saved. It
  publishes `pulse:native-enrollment-changed` and
  `pulse:subscription-schedule-changed` only after that confirmed read, and the
  Contacts roster/subscription cards refresh from those events. A preview,
  rejection or unverified apply dispatches nothing.
- `app/dashboard/enrollment/page.tsx` is the native host page (opt-in through
  `NEXT_PUBLIC_ENABLE_NATIVE_ENROLLMENT`). Contacts "Enroll new student" now
  points here instead of the standalone prototype; `/content-studio-prototype/
  enrollment` remains only as the Beta compatibility surface.
- `app/api/academy/enrollments/route.ts` is owner-only, tenant-scoped, no-store
  and same-origin. It serves school inputs, draft read/save, reviewed preview,
  apply and operation status. Requests are strictly parsed; SQL errors are never
  echoed; malformed RPC output never yields a usable review token.
- `supabase/migrations/202611260005_native_enrollment.sql` (installed later as
  live history `20261126235027`) adds
  explicit native ownership. `operational_calendar_source_valid` accepts either
  verified imported evidence or a native `native_enrollment_identities` row, so
  corrections, previews and reads keep their existing imported-record checks
  while native series need no fabricated external IDs.
- Atomic, single-transaction enrollment + subscription + bounded weekly schedule
  with policy validation, resource availability, owner-reviewed preview
  (rollback + fingerprinted token), durable per-operation receipt, replay
  idempotency, and a status read for ambiguous writes. Drafts are stored per
  tenant/owner with monotonic revisions.
- Plans are person → account holder → account → students, with no name/email
  merging: existing people are matched by UUID and snapshot fields, new people
  are always inserted. Multiple holder accounts for one person fail closed for
  explicit review.

Native identity rules enforced by SQL and the API:

- Native service must be a `lesson`-kind, private-only service whose saved
  durations include the requested length (custom catalogues are supported; the
  sample instrument list is not used).
- The instructor must be an active native `instructors` row with an explicit
  saved service assignment and saved availability; blank availability is never
  treated as unrestricted.
- Rooms come from owner-reviewed bindings with exact capacity, and the total
  occupancy defaults to 2 (student + teacher) with no shared-roster inference.
- Enrollment rows are `origin=native_enrollment_v1` and carry no
  `subscription_id`/`source_*` fields. Series use `native:enrollment:<id>` /
  `native:person:<id>` identifiers plus `source_evidence.kind=native_enrollment_v1`
  and an `operation_id`.

Still deliberately absent: pricing, payment collection, invitation/registration
delivery, T&C presentation and acceptance, and any group/shared enrollment. The
native editor hides price, discount, payer, card and paid-status surfaces and
shows that billing and account-holder terms are separate. An unverified apply is
never rendered as booked; the review stays open with a receipt-verification
action.

## Shared-code promotion (earlier checkpoint)

- The callback-capable enrollment editor, scheduling grid, slot/block/toolbar
  components, card preview and stylesheet now have one implementation under
  `components/enrollment/`.
- The connected enrollment draft, selection, validation, schedule and pricing
  models now have one implementation under `lib/enrollment/`.
- Old Beta imports delegate to these implementations. Beta's enrollment wrapper
  injects its service context; main-app enrollment does not import the Beta
  calendar context, sample workspace, queue or booking engine. Sample defaults
  remain for Beta compatibility only and are **not** reachable from the native
  host.
- Completion and Save & close can return promises. The editor awaits them,
  catches synchronous/asynchronous errors, keeps entries on rejection and
  disables editing/navigation during saves. A synchronous single-flight guard
  prevents two same-render submissions. Completion-only hosts are supported.
- Save & close remains distinct from completion. A host callback resolving does
  not cause the editor to fabricate local booking/payment success; the host must
  verify its result and manage confirmed state.
- An explicitly empty instructor directory stays empty instead of falling back
  to fictional teachers. Schedule errors retain a common class across both
  import paths and return to the affected lesson.


## Real-data rehearsal against the staging Supabase project (November 26, 2026)

The provisioned project reachable from `pulse/.env.local` is **staging**, not
production: three schools named `STAGING — Synthetic Music School`,
`STAGING — Second Synthetic School` and `Staging School 3`. The school used was
the first (`…0001`). No production data was read or written.

What that school contains today:

| | |
| --- | --- |
| People / accounts / students | 248 / 194 / 223 |
| Instructors | 5 (including a real staff identity) |
| Services, locations, rooms | **0, 0, 0** |
| Saved school timezone | **none** |
| Calendar commitment review | **none** |
| Teacher service assignments / availability | **none** (one teacher record, empty hours) |
| Enrollments / imported external IDs | 0 / 0 |

All 248 people, 194 accounts, 223 students, the school settings and the five
instructors were copied read-only into a disposable PostgreSQL instance with the
migrations applied, and the native writer was run against them:

- With the school settings **exactly as they are**, the writer refuses
  (`Invalid setup section`) and writes zero enrollments — correct, because there
  is no timezone, service, room, teacher qualification or commitment window.
- After the setup an owner would save in the onboarding screen (timezone, one
  private service, one room with capacity, one qualified instructor, a reviewed
  commitment window), the same proposal lands using the **real instructor row**:
  1 enrollment, 1 series, 5 weekly occurrences, 1 receipt, 1 native identity and
  **0 fabricated import fields**.
- Replaying the identical proposal returns the stored receipt and creates no
  duplicate family, student or lesson.

Not yet done: the schema has **not** been applied to that staging project. The
machine has no database password or Supabase access token (only the project URL,
anon key and service-role key), and `exec_sql` does not exist, so hosted DDL is
not possible from here. Until `202611240002`–`202611260006` are applied there,
the hosted API and browser path cannot be exercised against staging data.

## Account-holder invitations and versioned terms (November 26, 2026)

`202611260006_account_holder_invitations.sql` (unapplied) adds immutable
`terms_versions` and `account_invitations`, plus four owner/service functions:
publish terms, issue an invitation, read it, accept it.

- Terms are published once per version and can never be edited; a change is a
  new version. Acceptance records the exact version and the SHA-256 of the text
  the family saw, plus the browser signature and timestamp.
- Invitations are single-use, expire in 1–720 hours (default 7 days), are stored
  only as a SHA-256 of the token, and are withdrawn automatically when a newer
  invitation is issued for the same person and account.
- Only an account holder or one of that account's students can be invited; staff
  cannot be invited as a family, and no invitee is matched by name or email.
- Acceptance updates only the invited family's native enrollments
  (`registration_status: accepted`, `terms_version`, `terms_accepted_at`). It
  never touches imported enrollments.
- Staff can issue the link but never accept it: acceptance takes no membership
  and is recorded by whoever holds the link.

UI: `components/enrollment/InviteAccountHolder.tsx` on the enrollment success
panel (publish terms inline, then create a copyable single-use link) and a public
`/register/accept` page that shows the exact terms version.

Limits, deliberately: no email is sent (the owner copies the link), the link is
possession-based until family logins exist, and no payment is collected.

## Remaining implementation

1. ~~Define explicit native enrollment identity/ownership~~ — done for
   read/correction/preview/apply with a preserved imported branch. Extend the
   same evidence model when imported schedules are migrated or merged.
2. ~~Supply tenant-scoped people/account/student relationships, native instructor
   IDs, services, room bindings and school settings~~ — done for the enrollment
   host. Owner onboarding now stores instructor service qualifications; review
   that UI copy/capability with the Teacher Day slice.
3. ~~Owner-reviewed atomic enrollment/subscription + schedule saving with stale
   review checks, rollback, audit and durable reconciliation~~ — done, including
   a PostgreSQL two-client replay race.
4. ~~Explicit native editor boundary: no fictional people, prices, availability,
   simulated card/paid status, or automatic local completion~~ — done. Sample
   fallbacks remain reachable only from the Beta compatibility surfaces.
5. Wire remaining entry points. Contacts now opens the native host, but the Beta
   demo/calendar deep links, the parent/family queue and any other "new booking"
   affordances still need a coordinated replacement. Family continuation needs
   authenticated server-owned account/student grants; the browser queue is still
   only a sample projection.
6. Implement versioned T&C presentation and account-holder acceptance in the
   main app, plus the invitation/registration handoff. Staff must not record
   acceptance on another person's behalf; the saved result currently reports
   `registration_status=required` and `payment_status=not_collected` only.
7. Add authenticated desktop/mobile browser-to-database tests against a real
   tenant (not an API double) before any release gate is turned on, and revisit
   payment readiness last.

## Explicit non-goals of this slice

- No pricing, deposit, discount, proration or payment intent is computed or
  stored. No card fields, paid status or "due today" amount is shown natively.
- No invitation email, portal account, T&C version or signature is created.
- No group, semi-private, band, room-rental or event enrollment.
- No import/merge of existing BandOS subscriptions into native ownership, and no
  weakening of the imported-record evidence checks.
- No migration application, deployment, enablement, commit or push.

## Validation

- `scripts/security/native-enrollment-api.test.cjs` (9 contracts): strict proposal
  parsing, anonymous/demo/foreign/suspended/non-owner/disabled denial before
  storage, body/query/origin/content-type/size rejection, preview–apply token
  binding, reviewer/tenant/source/proposal-scoped tokens, scrubbed SQL denials,
  malformed RPC output refused, no sample people or unqualified instructors, and
  fail-closed saved-result/draft reads.
- `scripts/security/check-native-enrollment-postgres.cjs` (isolated PostgreSQL):
  rollback preview with no writes, atomic enrollment + policy + schedule, native
  ownership without imported fields, bounded service/availability/room policy,
  durable replay idempotency, two-client concurrent replay with exactly one
  receipt, instructor-qualification and multi-holder-account denials, fabricated
  imported fields never certifying a native series, identity tampering revoking
  ownership, and closed table/function grants.
- `scripts/security/check-native-enrollment-browser.cjs` at 1440/390px with an
  in-memory API double: no sample roster/pricing/card surfaces, five bounded
  weekly lessons in the review, save disabled until the review checkbox, success
  only after an independent receipt read, and an unverified apply never shown as
  booked. Screenshots: `/private/tmp/native-enrollment-{saved,unconfirmed}-*.png`.
- The earlier shared-editor browser check still passes at 1440/390px:
  `/private/tmp/enrollment-promotion-{1440,390}.png`.
- **1,287 security tests pass**, zero failures/skips. TypeScript and focused lint
  are clean (one pre-existing unused-variable warning in `contacts/page.tsx`).
  Evidence: `/private/tmp/native-enrollment-live-*.log`.

These browser checks use an API double, not an authenticated tenant. Real
browser-to-database completion, family grants and T&C remain unverified.

## Enabling (still off)

- API: `ENABLE_NATIVE_ENROLLMENT=true` **and**
  `ENABLE_OPERATIONAL_CALENDAR_CORRECTIONS=true` (native ownership reuses the
  calendar gateway), plus `OPERATIONAL_CALENDAR_PREVIEW_SECRET` of at least 32
  bytes.
- Browser: `NEXT_PUBLIC_ENABLE_NATIVE_ENROLLMENT=true`.
- Native enrollment and its approved dependencies are installed in live Odeon;
  see the ledger above. This is not permission to enable the flags. Reviewed saved
  school settings, catalogue preservation and authenticated acceptance remain
  required. Invitation/terms and Band-removal SQL were not included in that approval.

## Recovery

The prior provisioning after-backups dated `20261126T220437Z` were verified in
both private roots (20 checksums each); all ten archived slice files matched
the working tree. Before the earlier promotion edit, both worktrees'
changed/untracked files and tracked patches were copied into checksum-verified
`native-enrollment-before-20261126T222642Z/` archives under
`/Users/brunowong/pulse-backups/` and `/Users/brunowong/odeon-private/`.

Before this native slice, the same procedure produced checksum-verified
`native-enrollment-live-before-20261126T224017Z/` in both roots, including each
worktree's `status.txt`, tracked patch and every changed/untracked file.