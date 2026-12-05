# Saved school settings — bounded release proposal

> Scope correction (November 29, 2026): this document accumulated a mixed
> settings/Staff/Calendar proposal. It is retained as engineering evidence, not
> authority to expand ODE-18. Follow ODE-18's corrected Linear acceptance boundary
> and the current priority at the top of `/Users/brunowong/pulse/docs/odeon-delivery-control.md`.
> Do not require recurring schedule integration, pupil-review placement, migration
> 016 provisioning or new Staff qualification/assignment work to close school-settings
> persistence. Existing safety protections and explicit production approvals remain.

When the owner saves school setup, Calendar, Staff and subscriptions should show
the same choices without replacing the original editor or changing booked work.

## Current local result

**Owner rejection supersedes the customer-readiness claims below:** the exposed
Calendar/approval review screens are not the agreed customer experience. Their
technical copy, source identifiers and extra controls were not owner-approved.
Port 3318 is stopped; do not offer or relaunch this screen as customer acceptance.
The persistence results below are engineering evidence only. The approved
customer journey remains incomplete and must be connected through its actual
chosen compositions and existing actions, not a renamed replacement screen.

**Historical engineering preview (stopped):** loopback port 3318 used a single committed,
network-isolated disposable PostgreSQL database through actual API handlers.
Original room Save/reopen → Calendar preview/apply/reopen and pupil approval
preview/apply/history/reopen pass at 1440/390px; Staff qualifications/availability
opens from the same saved setup. Run the disposable runner with
`--connected-review`; see `docs/odeon-delivery-control.md` for launch instructions
and current test address. Identity/contact lists remain synthetic and the server
is a loopback component/API adapter, not full authenticated Next/hosted acceptance.
Reloads retain saves while the server/database run; restarting the runner creates
a fresh school. This supersedes the persistent local journey gap below, not the
hosted release, initial provisioning or post-use recovery limits. Existing UI and
prototype copy are unchanged. No live-school operations.

Calendar setup now has an offline install/recovery package builder at
`/Users/brunowong/pulse/scripts/releases/calendar-school-package.cjs`.
It assembles owner choices and pupil approvals without 014's administrator
permission expansion or 016 initial provisioning, and never seeds records.
Disposable committed installation preserves settings/assignments; exact recovery
restores functions/owners/permissions and refuses unexpected dependencies.
Recovery also refuses saved approval/history rows: a history-preserving forward
recovery after real use remains required. Artifacts under
`/private/tmp/pulse-calendar-school-package/` are bound to the synthetic local
predecessor, not hosted compatibility or release approval. No live changes.
This is not yet integrated with the wider school-settings release selection.

Runtime follow-through: the existing pupil-approval panel now notifies Calendar
after an apply, including an uncertain response. Calendar discards an old
correction preview and reloads the schedule and any open scheduling choices.
Duplicate panel submissions are synchronously blocked. Existing UI/workflow is
unchanged. Focused 1440/390px panel browser check confirms parent notification
with simulated responses; TypeScript and focused lint/whitespace pass. Evidence:
`/private/tmp/pulse-review-connection-browser.log` and
`/private/tmp/pulse-review-connection-types.log`. Not persistent database/browser
acceptance or deployment. Database prerequisites below remain unreleased.

Pupil-review API/database contract now passes using actual GET/POST handlers and
retained 015's operator with 010–013 dependencies, all inside rolled-back
disposable transactions. Signed rereview/revoke preview/apply preserve lessons
and school settings, confirm exact review audit/binding, reject edited requests,
stale school/source identities and revocation needed by outside-hours lessons.
Anon/authenticated calls are refused; exact function definitions/owners/ACLs and
absence of fictional lessons/review tables are restored after each call.
No 014 permission expansion or 016 provisioning path. This is per-call fictional
seeding, not persistent/browser pupil-review or hosted compatibility acceptance.
Fixture: `/Users/brunowong/pulse/scripts/security/fixtures/pupil-review-contract.cjs`;
runner option `--pupil-review-contract`; `/private/tmp/pulse-pupil-contract.log`
and `.exit` confirm exit 0. Seven focused tests, lint, syntax/whitespace pass;
no full-suite/browser rerun for this fixture-only addition. Prior UI-style failure
and inventory exit-2 blocker remain open. No runtime/UI/release SQL changes.

The bounded original room Save → Calendar preview/apply → reopen journey now
passes at 1440/390px on the SAME persistent disposable PostgreSQL database.
Actual existing GET/POST handlers and service-role gateway are used. Preview
rolls back all proposed lesson/revision/audit writes; editing invalidates approval;
outside saved teacher availability is refused. Apply commits exactly one reviewed
fictional occurrence move, revision and owner audit. Duplicate replay returns 409,
and reopening reads the committed time without autosaving. School settings stay
exact; correction recovery restores the original lesson/revision/audit before
gateway recovery and prerequisite cleanup preserve the original room Save.
This supersedes the preview/apply exclusion below ONLY for this owner occurrence
journey. No runtime/UI, release SQL, hosted writes or permission expansion.

Final complete matched browser/database recovery: `/private/tmp/pulse-saved-correction.log`
and `.exit` (0). Security suite: 1,320 pass; TypeScript, focused lint, syntax and
whitespace pass. Broader all-folder suite: 1,582/1,583 pass, one UI button-boundary
failure reporting overrides in untouched BandCommunications/LiveContactPanel;
see `/private/tmp/pulse-saved-correction-all-tests.log`. Not a fully green suite.
Inventory remains 617 files/three SQL inputs, expected exit 2:
`/private/tmp/pulse-saved-correction-scope.json`.

Pupil review remains separate: the actual API requires retained 015's
`pupil_exception_operator_gateway`, its review/binding/lifecycle dependencies
across 010–013 and reconciliation with retained 016's preserve-schedule behavior.
None were installed. Ordinary occurrence correction does not validate that chain,
other correction scopes, duty placement, hosted compatibility or real accounts.
Authentication is synthetic; ODE-18 remains In Progress.

Original room-capacity Save → same persistent disposable PostgreSQL → unchanged
Calendar/API/service-role gateway → reopen now passes at 1440/390px. The Calendar
response contains the actual saved capacity and unchanged room identity/name;
opening/reopening never autosaves. Saved locations/services/teachers are not
reseeded. Only explicit fictional source/binding/review prerequisites are added;
gateway recovery and cleanup preserve the actual original-editor save. This
supersedes the per-RPC reseeding limitation below for this bounded room journey.
Not correction preview/apply, pupil review, real-account or deployment acceptance.

Fixture `/Users/brunowong/pulse/scripts/security/fixtures/calendar-saved-settings.cjs`;
matched browser option `--saved-settings-calendar`. Final evidence:
`/private/tmp/pulse-saved-settings-calendar.log` (full run exit 0),
`/private/tmp/pulse-saved-settings-calendar-tests.log` (1,534 pass),
`/private/tmp/pulse-saved-settings-calendar-types.log` (pass). Focused lint/syntax/
whitespace pass. Inventory remains 617 files/three SQL inputs, expected exit 2:
`/private/tmp/pulse-saved-settings-calendar-scope.json`. No release SQL, UI/runtime,
hosted write, permission expansion or deployment change. Earlier partial attempts
failed on synthetic module environment initialization; final run alone is counted.

Owner-only Calendar reads now pass through the unchanged existing screen → actual
GET API → service-role gateway → disposable PostgreSQL at 1440/390px. The local
proposal adds only the missing choices branch to the captured gateway body and
does not import retained 014's administrator permission expansion or 010–013 pupil
review chain. Complete definition/owner/ACL guards and exact inverse are checked,
including drift/repeat refusal, service-only gateway/private reader privileges,
source ownership, active/ended lifecycle and owner/tenant/series refusals.

The real fictional occurrence is read from PostgreSQL. Delayed choices preserve
the existing skeleton; saved teachers/room populate the original selectors and
unsupported durations/unavailable choices keep preview blocked. The host refuses
all writes. Each RPC seeds and rolls back its fictional transaction; this does
not establish editor-save → Calendar persistence, correction preview/apply, pupil
review, Admin calendar, dashboard-shell parity or real-account acceptance.
Authentication remains synthetic. Existing desktop/mobile editor screenshots
were inspected, not approved by the owner. No runtime/UI changes.

Local fixtures: `/Users/brunowong/pulse/scripts/security/fixtures/calendar-owner-choices-gateway.cjs`
and `/Users/brunowong/pulse/scripts/security/fixtures/calendar-choices-browser.cjs`;
runner options `--calendar-choices-contract --calendar-choices-browser`.
Proposal is outside release SQL. `/private/tmp/pulse-calendar-owner-final.log`
records the complete matched browser/database recovery pass (exit 0);
`/private/tmp/pulse-calendar-owner-expanded.log` adds source/admin refusal checks.
All 1,533 tests and TypeScript/focused lint/syntax/whitespace pass. Inventory stays
617 files/three SQL inputs with expected exit 2 for unapproved Staff composition:
`/private/tmp/pulse-calendar-owner-release-scope.json`. No hosted actions,
permission changes or deployment. Full Calendar correction/pupil-review integration
and release compatibility remain open; this is not approval to omit lifecycle
dependencies from a future expanded release.

Earlier SQL/filter-only evidence (superseded by owner-read integration above):
Calendar's missing-service projection was reproduced with the exact retained
private choices reader on disposable PostgreSQL plus the existing owner/lifecycle
series reader. The existing browser filter gets no suggestions before the fix.
`scripts/security/fixtures/calendar-choices-services.sql` is a local-only proposal
adding only the reviewed service ID/durations, not unrelated/private service data.
The opt-in `--calendar-choices-contract` runner checks reviewed suggestions and
continued refusal for missing review/service, unsupported durations, revoked or
inactive instructors, insufficient capacity and room service exclusions. It also
checks authorization, predecessor/repeat/privilege-boundary refusal, unchanged
owner/ACL with no grants, exact inverse and rollback of all fictional setup.

That projection-only proposal is NOT included in release SQL. It does not install
retained 014, its permission or pupil-lifecycle chain, or change runtime/UI. The
subsequent owner-only gateway rehearsal is described above; neither establishes
full Calendar acceptance or hosted 008/009 compatibility.
Evidence: `/private/tmp/pulse-calendar-choices-before.log` (expected failure),
`/private/tmp/pulse-calendar-choices-expanded.log` (exit 0),
`/private/tmp/pulse-calendar-choices-final.log` (complete original-editor browser
and matched recovery, exit 0). All 1,531 tests, TypeScript, focused lint/syntax and
whitespace pass (`/private/tmp/pulse-calendar-choices-tests.log`,
`/private/tmp/pulse-calendar-choices-types.log`). Inventory remains 617 files/three
SQL inputs and exits 2 for unapproved Staff composition:
`/private/tmp/pulse-calendar-choices-release-scope.json`. No hosted actions.

Latest original-editor follow-through fixed capacity-only room Save trimming an
untouched saved room name (before-fix failure:
`/private/tmp/pulse-room-preservation-before.log`). Save now compares by saved room
ID and preserves unchanged names; edited names retain normalization. Both widths
pass Save → API/PostgreSQL → reopen with exact room/address strings, extensions,
curriculum and Staff preserved. Address/metadata baseline is explicit fictional
seeding, not an original-editor address write. A partial post-fix run had a fixture
no-op at the second width; final fixture makes a real capacity edit at each width.
Complementary discount name/condition Saves preserve formatted amount `10.00`,
valid condition string `02`, siblings and metadata at both widths. Existing
validation rejects whitespace-bearing conditions; no valid-save claim or rule
relaxation is made for those values. Full final matched install/recovery exits 0:
`/private/tmp/pulse-original-editor-final-browser.log`. All 1,529 tests, TypeScript,
focused lint/syntax/whitespace pass; supporting logs:
`/private/tmp/pulse-room-preservation-tests.log`,
`/private/tmp/pulse-room-preservation-types.log`.
Final inventory still exits 2:
`/private/tmp/pulse-original-editor-final-release-scope.json`.
No UI/workflow changes or hosted actions; release/acceptance limits remain open.

Calendar source inventory now explicitly includes its existing correction,
pupil-review and Admin-assignment HTTP handlers; static component imports alone
miss browser requests. The regression failed before this inventory fix and passes
after. Refreshed report: 617 files, unchanged three SQL inputs, no unresolved imports,
expected exit 2 for unapproved Staff composition. All 1,529 tests pass. Evidence:
`/private/tmp/pulse-calendar-inventory-{before,after,tests}.log` and
`/private/tmp/pulse-calendar-inventory-release-scope.json`.
This does not resolve Calendar database compatibility: matched 008/009 lacks
`choices`; retained 014 requires pupil lifecycle and omits the `services` setup
section needed by the current browser filter. Keep full Calendar acceptance open;
do not install retained migrations/permissions or simulate a complete gateway.

Real original curriculum regressions reproduced material cost Save trimming an
untouched book name and level rename Save trimming an untouched peer level name.
Fixed the existing editor to normalize only edited names. Actual Save → API →
disposable PostgreSQL → reopen passes at 1440/390px, preserving exact untouched
strings, attachments/publisher/extensions, Staff and unrelated state. No visible
UI or workflow change. All 1,528 tests, TypeScript, focused lint, syntax/whitespace
and matched installation/recovery pass. Evidence:
`/private/tmp/pulse-curriculum-preservation-before.log` (both expected failures),
`/private/tmp/pulse-curriculum-preservation-after.log` (exit 0),
`/private/tmp/pulse-curriculum-preservation-tests.log`,
`/private/tmp/pulse-curriculum-preservation-types.log`.
Inventory still exits 2 for the unapproved Staff composition; no hosted actions.

The separate original curriculum callback now has committed-save lost/malformed
response evidence at 1440/390px: draft/guard retained, no false success or duplicate
retry, and reopen reconciles without autosave. Material, metadata, exact untouched
level strings and Staff are preserved. Only acknowledgement delivery is synthetic;
the commit uses actual API/SQL. Full matched run exits 0:
`/private/tmp/pulse-curriculum-uncertain-browser.log`.

Original onboarding now has database-backed 1440/390px evidence for committed
service saves with synthetically lost/malformed acknowledgements: exact drafts
and guards remain, false success/duplicate retry are prevented, and reopen reads
the committed result without autosave. Staff and metadata remain unchanged.

Fixed catalogue Save dropping unknown saved envelope/policy fields when the
curriculum editor reconstructs known settings. A failing-then-passing regression
checks preservation, explicit replacements/empty libraries and malformed-existing
metadata refusal. Actual curriculum Save → API/PostgreSQL → reopen passes at both
sizes with fictional extension metadata; Staff and operational data stay intact.
No UI or save-workflow redesign. Fresh 1,528 tests, TypeScript, focused lint,
syntax/whitespace and expanded matched browser/database install/recovery pass.
Logs: `/private/tmp/pulse-catalogue-metadata-tests.log`,
`/private/tmp/pulse-catalogue-metadata-types.log`,
`/private/tmp/pulse-catalogue-metadata-browser.log`.
The actual discount-policy Save → API/PostgreSQL → reopen follow-through also
passes at 1440/390px, changing only combination while preserving curriculum,
empty libraries and catalogue/policy extensions. Full matched run exits 0:
`/private/tmp/pulse-catalogue-policy-browser.log`.
An actual discount amount-only Save then reproduced trimming of its untouched
saved name. Fixed the existing discount editor to retain unchanged names, amounts
and condition values; edited values keep existing normalization. The exact browser
regression fails before and passes after at 1440/390px, including API/PostgreSQL
reopen and extension/unrelated-state preservation. Full matched recovery run and
1,528 tests pass; TypeScript/lint/syntax/whitespace pass. Evidence:
`/private/tmp/pulse-discount-preservation-before.log` (expected failure),
`/private/tmp/pulse-discount-preservation-after.log` (exit 0),
`/private/tmp/pulse-discount-preservation-tests.log`,
`/private/tmp/pulse-discount-preservation-types.log`.
The release inventory remains blocked for unapproved Staff composition; no hosted
action, permissions, deployment, commit or push occurred.

The actual Staff writer/API/disposable PostgreSQL journey now also covers a
committed qualification whose acknowledgement is deliberately lost or malformed
at 1440/390px. The exact draft/departure guard survives, blind retries make no
second request, and reopening reads the committed selection without autosave.
A real unchanged Save then closes without changing revision or saved data.
The catalogue, same-name sibling and unrelated workspace remain intact; only
response delivery is synthetic, not the database commit. This continuation
changes test evidence only, not application/UI behavior or release approval.

Fresh full validation: 1,526 tests, TypeScript, fixture ESLint/syntax, whitespace
and matched browser/PostgreSQL install/recovery pass. Evidence:
`/private/tmp/pulse-staff-uncertain-postgres-browser.log`,
`/private/tmp/pulse-staff-uncertain-tests.log`,
`/private/tmp/pulse-staff-uncertain-types.log`.
The refreshed dependency inventory still exits 2 for unapproved Staff composition;
original duty placement, Calendar-screen navigation and hosted prerequisites
remain unresolved. No hosted writes, deployment, permissions, commits or pushes.

Actual original `DemoWorkspace onboarding` → `SchoolSetup` → real queue/API →
disposable PostgreSQL now passes at 1440/390px, including service Save, leave to
the actual connected Staff qualifications editor, saved service checkbox, duty
qualification Save/reopen and return to onboarding. Exact-person duty IDs change
without changing the catalogue, same-name sibling or unrelated saved fields.
Both editors retain stale drafts/departure guards and block blind retries.
This does not cover the full Staff list/contact shell or Calendar screen; duty
placement in original onboarding remains unresolved, not approved by this test.

The original editor now requires explicit successful acknowledgement and retains
unknown record fields/unchanged string values on record Save. Browser checks
reject undefined/truthy-object/false/thrown callbacks without losing the draft;
synthetic delayed/422 transport retains the draft before a real database retry.
Successful writes and stale conflicts execute the real installed disposable SQL.
1,526 tests, TypeScript, focused ESLint, matched browser/database and standalone
database checks pass. Logs:
`/private/tmp/pulse-original-preservation-tests.log`,
`/private/tmp/pulse-original-preservation-types.log`,
`/private/tmp/pulse-original-postgres-browser.log`,
`/private/tmp/pulse-original-preservation-standalone.log`.
Desktop/mobile screenshots inspected; intentionally blocked remote images,
omitted dashboard framing and the existing outer error notice obscured by fixed
onboarding chrome prevent a visual-parity claim. No visible redesign or hosted
action occurred.

### Earlier connected-component evidence (extended above)

Latest continuation connects the existing duty editor → real workspace writer
and projection → actual API handlers → disposable PostgreSQL at 1440/390px.
Rename/add, Staff catalogue/qualification API reads, Calendar revision API read,
reopen, duplicate-name draft retention, archive and competing-writer conflict
pass. Conflict preserves draft/departure protection and blocks blind retries.
This is an isolated component adapter, not the active original onboarding
composition or navigation through the Staff/Calendar screens. Those acceptance
gaps remain open; no visible placement or combined Staff screen was approved.

Fixed a nonvisual original-host persistence defect: its `{ snapshot, setup }`
save shape no longer deletes unknown saved root metadata. Projection preserves
that metadata with isolated copies. Regression and browser/database assertions
cover opening without implicit writes and explicit-save preservation.
The release inventory now fingerprints catalogue SQL as the third input; its
614-file inventory still exits 2 for the unapproved Staff composition.

1,526 security/academy tests, TypeScript, changed-file ESLint, matched/standalone
PostgreSQL and whitespace checks pass. Evidence:
`/private/tmp/pulse-duty-continuation-tests.log`,
`/private/tmp/pulse-duty-full-browser.log`,
`/private/tmp/pulse-duty-preservation-types.log`,
`/private/tmp/pulse-duty-continuation-standalone.log`.
Connected rehearsal uses `--matched-release --catalogue-browser`; implementation:
`/Users/brunowong/pulse/scripts/security/fixtures/school-duty-catalogue-browser.cjs`.
No hosted action, deployment, permission change, commit or push occurred.

The existing duty editor now closes only on explicit successful acknowledgement;
its caller confirms the revision/returned catalogue before returning `true`.
Undefined, rejected or thrown results retain the same draft. Existing component
browser checks pass at 1440/390px, with no layout/control/copy changes. This does
not approve or connect the unapproved Staff composition.

Matched rehearsal additionally exercises the actual workspace save queue and
PUT/GET handlers against disposable PostgreSQL: add/rename/reopen, Staff GET
catalogue/qualification IDs, Calendar settings revision, definite rejection then
corrected archive retry, stale-conflict retry blocking and recovery preserving
acknowledged saves. No synthetic RPC success is substituted on this path.
Component checks and API/database checks are separate: neither proves original
onboarding placement or the complete browser journey. 1,525 tests, TypeScript,
changed-file lint and whitespace pass. Evidence:
`/private/tmp/pulse-duty-{api-postgres,ack-browser,ack-tests,ack-types}.log`.

Latest local-only extension: the matched wrapper optionally composes 003 → duty
qualifications → duty catalogue in one transaction. The wrapper's full catalog
guard covers definitions, owners and effective ACLs before installation and
recovery; the standalone catalogue proposal's partial predecessor guard remains
insufficient for installation. The disposable rehearsal now checks third-body
failure rollback, definition/ACL drift refusal, recovery/reinstall before writes,
saved rename/reopen, stale refusal and two simultaneous catalogue saves (one
winner, one conflict). An unexpected helper dependency refuses the whole recovery;
exact inverse recovery preserves the winning saved state, revision and duty IDs.

Supporting implementation:
`/Users/brunowong/pulse/scripts/security/fixtures/school-duty-catalogue-release.cjs`.
1,525 security/academy tests and matched PostgreSQL checks pass; changed-script
lint, syntax and whitespace pass. Logs:
`/private/tmp/pulse-catalogue-release-{postgres,tests}.log`.
This does not authorize installation or closing the issue. Browser checks were
not rerun. The active original onboarding editor has no duty-catalogue area;
the retained editor's area has a local-state-only save callback. Original-editor
duty save acceptance remains unproved; do not use the combined Staff screen as a
substitute or treat synthetic transport/API seeding as original-editor acceptance.

- The original editor and Save remain the configuration source. Calendar choices,
  Staff qualifications/availability and subscription labels consume saved IDs.
- Existing operational Calendar/Staff compositions are reconciled from the
  retained worktree. No replacement onboarding screen or second save workflow.
- Saved service lengths, curriculum names, rooms and timezone are read without
  deriving qualifications, identity bindings or schedules from display labels.
- Safe scheduling edits are restricted to existing identities. Changing unknown
  settings, room bindings, policy, recorded levels/assignments or the operational
  snapshot is not part of the safe-save exception. Existing commitments must be
  reconciled. Confirmed lessons and Admin validation can veto the whole save.
- Prepared identity repairs remain unapplied. Approved identity mappings do not
  imply repaired external IDs or completed account import.

## Explicit limits

### Unapproved Staff composition and related UX inventory

**Product correction:** school onboarding owns the administrative-duty catalogue;
each Staff profile consumes it for duty-specific qualifications. The local Staff
header entry/combined page below is assistant-added and unapproved, not accepted
reconciliation. Preserve the work; no automatic revert or replacement UI is
authorized. Current decisions and wider retrospective corrections are indexed in
`docs/odeon-delivery-control.md` under "Current product decisions".

The active Staff section now has an owner-only Administrative time entry, using
the retained duty configuration modal/table and native assignment calendar.
Both existing admin feature gates are required. The duty endpoint accepts only a
catalogue/revision, reads the current tenant's workspace server-side, preserves
unrelated state and unknown saved duty fields, and uses the authorized writer.
It archives removed duties rather than deleting historical identities. Failed
or unconfirmed saves keep drafts; assignment saves refresh the catalogue revision.
No school-onboarding admin controls were added by this composition. Reusing the
retained pieces does not establish approval of this new Staff experience. Draft
checks here apply to this composition, not the entire onboarding save chain.

**Not release-ready:** candidate 003 protects `adminResponsibilities` as an
unknown operational section, so installed-schema duty edits are vetoed. Local
synthetic save success must not be represented as database acceptance. A future
bounded database proposal requires independent compatibility/recovery validation
and approval; this reconciliation does not weaken candidate 003 or reinstall 009.

Retained UX audit, compared against the actual active files:

| Area | Finding and disposition |
| --- | --- |
| Staff availability/eligibility | Availability remains in Staff. General Admin eligibility does not implement the clarified per-duty qualifications. Catalogue belongs in onboarding; the added combined Staff entry is unapproved. |
| Curriculum/service references | Retained ServiceEditor exposes unavailable pricing models, disabled/unknown levels and missing material references rather than hiding them. Retained CurriculumSection also has reference/removal checks. Review as a separate data-integrity UX task; not imported wholesale. |
| Rejected catalogue saves | Retained discounts, discount policy and curriculum callbacks can return false to retain drafts. Active counterparts differ. Follow up on their complete save chain; copying callback types alone does not prove persistence. |
| Calendar assignment editing | Target the latest operational Calendar and its assignment behavior. Prototype parity is not a requirement. |
| Enrollment/calendar shared components | Connect the chosen main-app experience to authoritative records. Withdraw prototype-versus-connected completion differences as a product inconsistency; Beta was for UI/workflow testing, not production parity. |
| Subscriptions/Freeze and bands | Retained subscription cards/Freeze and band initialization/scheduling files differ or are absent. Preserve the bounded agreed Freeze milestone; these are inventory findings, not authority for another UI or lifecycle merge. |
| Newer active behavior | Active StaffWorkProfile respects configured enabled levels; retained version renders every level. Preserve the active implementation. |

Comparison inventory: `/private/tmp/pulse-retained-ux-comparison.txt`. This is a
file-level audit plus focused semantic review, not a whole-product UX certification.
No unrelated surfaces were imported or silently reprioritized.

All evidence is local, synthetic and disposable. Hosted schema compatibility,
real-auth acceptance and release approval are still missing. No production
import, settings write, migration, flag change, deployment, commit or push is
authorized by this proposal. No automatic scheduling/lifecycle work is added.

Local results: 1,498 tests, TypeScript, focused lint and whitespace pass. Actual
original Save -> leave -> Staff -> Calendar -> reopen passed at 1440/390px using
synthetic identity/storage and actual components/API handlers. Disposable SQL
rehearsal proved safe settings persistence and incompatible-change rollback;
read-only preflight refused superuser/table writers. None is hosted acceptance.

Existing unresolved teacher IDs or commitments may intentionally block edits.
New teacher/resource identities and review-policy changes are not silently
promoted through the safe-save path. Do not invent mappings, availability,
qualifications, capacities or policy to make acceptance pass.

## One application/database release unit, subject to approval

### Qualification continuation — local only, not an approved installation

Owner approved a catalogue-driven shared selector in the existing Staff
**Additional duties** section. The local application uses canonical MultiSelect
and saves the person's `adminResponsibilityIds`; no hard-coded duty list or
replacement screen. Retained Staff/Admin SQL 008/009 rejects that new field and
uses general eligibility for assignments. Owner-approved production catalog
inspection now confirms those two gaps in the installed definitions too.

`/Users/brunowong/pulse/scripts/security/fixtures/staff-duty-qualifications.sql`
is a separately bounded **local rehearsal fixture**, not a migration to apply.
It guards exact expected fragments, preserves the existing writer/validator
composition, adds catalogue-aware qualification validation and checks each
assignment's specific duty. It refuses incompatible existing assignments rather
than backfilling qualifications from `canPerformAdmin`. New helper functions are
private; no catalogue/assignment rows or grants are created by the candidate.

Reproduce offline with:

```sh
node /Users/brunowong/pulse/scripts/security/check-staff-duty-qualifications-postgres.cjs /Users/brunowong/pulse-main
```

The script reads retained SQL only, uses cached PostgreSQL 17 with no network or
host ports, and removes its disposable container. Passed checks include failed
installation rollback, identity/tenant/owner boundaries, invalid/archived IDs,
concurrency, assignment preview/apply and revocation rollback, availability and
overlap protection, cancellation recovery, helper ACLs, onboarding preservation
and candidate 003's unchanged catalogue veto. This does not approve or repair the
unapproved combined Staff scheduling screen, whose legacy eligibility filtering
remains unreconciled.

**Initial hosted compatibility stop:** the dedicated read-only API's metadata-only safety
probe returned an elevated role and executable mutable definer functions, despite
`transaction_read_only=on` and no direct table/schema writes. This fails step 1's
policy. That initial probe fetched no account records or function definitions.
The owner then explicitly approved a narrow exception: use the existing production
connection solely for schema/function-definition/permission inspection inside
enforced read-only transactions. This was completed through the dedicated endpoint
with `transaction_read_only=on`, guarded on each catalog query. No application
functions, customer rows, generic SQL endpoint, writes or permission changes.

Confirmed production gaps: the new `save_authorized_academy_workspace` is absent;
the existing protected `save_academy_workspace` rejects setup changes on operational
schools; Staff saving lacks `adminResponsibilityIds`; Admin validation still uses
general eligibility. The exact Staff allowlist and Admin predecessor fragments
match the local candidate's targets. Admin trigger is enabled; 16 required column
types match; gateways/validators and Admin table ACLs retain the inspected intended
boundaries. Raw service-role write permission on `academy_workspaces` remains and
needs explicit consideration in release review. These are compatibility findings,
not full release certification or a claim that all hosted definitions match.

The standing strict preflight script is unchanged and would still refuse this
role. The owner's exception does not approve running candidates, reading account
data, changing privileges or deployment. Account-level compatibility (including
existing assignments) remains unexamined under the metadata-only boundary.

### Matched release sequence — proposal, not executable authorization

Success means an owner can save/reopen permitted school settings and a person's
catalogue-driven duty qualifications without changing booked work. This is not yet
the complete ODE-18 outcome: operational duty-catalogue editing remains vetoed and
the combined Staff scheduling surface is unapproved. Do not close ODE-18 or enable
that surface to make this smaller release appear complete.

1. **Freeze the release selection locally.** Produce a reviewed path/dependency
   manifest, immutable application artifact/checksum and SQL/checksum pair. Include
   the original editor/save chain, authorized workspace API, catalogue consumers,
   Staff duty-ID parser/API/shared selector and required shared dependencies/tests.
   Exclude unrelated dirty work and the unapproved combined Staff catalogue/assignment
   entry from the releasable experience; verify its actual reachability, not just
   component imports. A local checksum/dependency inventory now exists, but it
   flags the unapproved composition and is not a bounded deployable artifact or
   exclusion proof; see the release-scope check below.
2. **Obtain separate compatibility-read approval.** Name production project
   `jbrntsxmibfldocsuslt`, tenant scope, minimal aggregate queries and access method.
   `/Users/brunowong/pulse/scripts/security/school-settings-hosted-readonly.sql`
   retains its strict role checks; the existing metadata-only exception does not
   authorize customer-data inspection. Use a compliant read-only login or seek an
   explicitly bounded new exception; never silently reuse the old exception.
   Do not invoke application validators/gateways merely to inspect compatibility.
3. **Verify predecessors and account compatibility before approving installation.**
   Record complete definitions, owners, search paths, ACLs, trigger state and exact
   dependencies for every touched function. Known production fingerprints are
   Staff writer `97509cc3a45eeffa66dbd23b9fa8a5a7`, Admin validator
   `d7073082ec1f612ede022529be98f5ac` and protected workspace writer
   `72dd177b491614bbe5e7f58e7d90d56f`; these are earlier observations, not a fresh
   check or sufficient approval. Confirm the authorized writer's expected absence.
   Candidate 003 checks presence, not full predecessor equivalence: installation
   needs an explicit reviewed definition/ACL guard beyond its current preflight.
   Bound read-only aggregates must cover all tenants affected by the global
   validator replacement, not only the acceptance account: confirmed assignments
   lacking a unique exact-person duty qualification; malformed/duplicate saved
   IDs; missing/archived catalogue references; and unreconciled teaching commitments
   relevant to safe settings. Uninspected tenants cannot be assumed compatible.
   Any incompatible assignment stops qualification installation. Do not infer
   qualifications from `canPerformAdmin`, names or current assignments, backfill,
   cancel work or alter customer settings without separate approval.
4. **Finish the local install/recovery package.** Candidate 003 creates the absent
   authorized workspace writer and its private comparison helper, preserves the
   protected legacy writer, and restricts function grants. The duty fixture extends
   the installed Staff writer and Admin validator and creates two private helpers.
   Prepare a reviewed installation unit from those bounded changes, with exact
   predecessor/absence guards and inverse definition/ACL recovery. Do not install
   the fixture as-is or replay 001/002, the rehearsal authority fixture, or retained
   008/009. Rehearse the actual install order (003, then qualification extension)
   and recovery on a disposable installed-schema fixture, including absent writer,
   unknown predecessor refusal and rollback after successful saves. The original
   qualification rehearsal uses the reverse order and a precreated authority
   writer. A separate local matched-release mode now covers 003 then qualifications
   with the authorized writer absent; see the evidence and limits below. It does
   not yet produce a production-approved package or bounded application artifact.
5. **Resolve raw workspace-write permission explicitly.** Candidate 003 revokes
   function access but does not remove `academy_workspaces` raw service-role DML.
   That remains a bypass of gateway authorization; RLS alone is not proof otherwise.
   Reviewed application callers currently read that table and use RPC for saves,
   but this does not audit external jobs or every database dependency. Inventory
   those callers and rehearse any proposed DML revocation with definer ownership
   and required reads intact. Permission changes require their own bounded approval;
   do not quietly add a revoke or claim the bypass is closed. An unresolved bypass
   requires an explicit risk decision before release, not a security pass.
6. **Obtain installation/deployment approval for the completed package.** Name the
   exact application/SQL hashes, predecessor evidence, permission decision, write
   pause mechanism, current rollback artifact, recovery scripts and acceptance
   records/actions. A server-enforced pause must cover all workspace, Staff,
   onboarding, Calendar and Admin writers, background/direct callers and in-flight
   requests. No pause implementation has been verified. A flag or hidden UI alone
   is not a complete pause; do not add a new screen or deploy/configure a pause
   without approval. Capture current deployment/flags privately rather than assume
   the last recorded restoration is still current.
7. **Under the approved pause, recheck and install database first.** Recheck exact
   predecessors and compatibility after draining writers. Apply the reviewed
   authorized-writer change (003-derived), then the qualification extension, within
   one reviewed atomic transaction where rehearsed; existing files contain their
   own transactions and must not be naively concatenated into a claimed atomic
   install. Abort the whole unit on unexpected definitions or incompatible data.
   Verify installed definitions, helper privacy, gateway ACLs, trigger enablement
   and absence of row/revision changes before deploying the matched application.
8. **Deploy while general writes remain paused.** Verify signed-in read behavior
   before approved write acceptance. Do not enable
   `ENABLE_OPERATIONAL_ADMIN_ASSIGNMENTS` or
   `ENABLE_OPERATIONAL_CALENDAR_CORRECTIONS` merely to expose the unapproved
   combined surface; record existing values and separately approve any changes.
   Do not use the legacy writer as a fallback if an RPC is missing or fails.
9. **Run only separately approved signed-in acceptance writes.** Use named records
   and an approved operator-only exception to the pause, with expected revisions
   and cleanup. Check original Save → leave → Staff/Calendar/subscription → reopen;
   one approved safe setting; one existing available duty qualification save/reopen;
   exact-person/sibling isolation; rejected-save draft retention and stale-revision
   refusal. Assignment writes need explicit records/actions and an approved entry
   point; local gateway tests do not authorize the combined scheduling page.
   Confirm identities, bookings and unrelated settings remain unchanged. Do not
   manufacture archived/missing references in a live account to test removal.
10. **Resume only on evidence.** If acceptance passes, restore the approved write
    state and record actual results/remaining limits in
    `/Users/brunowong/pulse/docs/odeon-delivery-control.md`. Otherwise retain the
    pause and follow the reviewed recovery decision. Operational catalogue veto
    remains a separate blocker: no whitelist widening, alternate save path or new
    UI is approved here. Any later catalogue writer needs its own proposal and
    compatibility/recovery rehearsal.

## Recovery

Keep the write pause in place. A disposable inverse-function rehearsal now exists;
there is no production-reviewed executable recovery unit yet.

- Before any commit, SQL failure must roll back the entire matched database unit;
  confirm definitions, ACLs, rows and revisions are unchanged. Do not deploy.
- After database commit but before acceptance writes, prefer keeping the stronger
  validators installed while restoring a known-compatible application artifact if
  that combination was rehearsed. Otherwise use the exact reviewed inverse SQL.
  Restore the prior Staff writer and Admin validator together with their ACLs;
  do not restore the general-eligibility validator while claiming duty enforcement.
- Production inspection found **no prior authorized workspace writer**. Recovery
  must distinguish expected absence from replacement: revoke/remove only newly
  introduced functions/helpers after restoring all callers, or retain inaccessible
  additions if the reviewed recovery chooses that approach. Never invent an old
  definition or install candidate 002 as an automatic fallback. Do not use CASCADE.
- Restore exact approved prior grants only where necessary for the recovered
  artifact. Any deliberate reinstatement of a known bypass needs explicit approval;
  never reopen private underlying writer grants as a convenience fallback.
- After successful qualification/settings writes, app rollback can hide saved duty
  IDs and validator rollback can permit unqualified assignments. Keep affected
  writers unavailable until the reviewed compatibility/recovery checks pass. Do
  not drop helpers still referenced by installed functions or discard saved IDs.
- Recheck read behavior, function fingerprints/owners/ACLs, trigger state, revision
  conflict handling and the recovered artifact before resuming writes. A database
  backup is not proof of a tested targeted recovery path.

An application/function rollback does not reverse successful settings writes.
Restore only approved setting keys against their acknowledged revision after
rechecking reservations; never overwrite a whole account snapshot, decrement a
revision or undo later staff work. If recovery cannot be proved safe, keep writes
paused and escalate rather than claiming rollback completed.

## Matched installation/recovery rehearsal — local evidence only

Run without credentials or hosted access:

```sh
node /Users/brunowong/pulse/scripts/security/check-staff-duty-qualifications-postgres.cjs /Users/brunowong/pulse-main --matched-release
node --test /Users/brunowong/pulse/scripts/security/school-settings-matched-release.test.cjs
```

The matched mode reuses the disposable PostgreSQL 17 harness but omits candidate
001 entirely. It builds the retained operational baseline, initially lacking the
authorized workspace writer, then composes 003 and qualifications in one transaction
by explicitly removing each reviewed source's sole outer transaction. No hosted
connection, environment file or customer data is used; the container has no network
or host ports and is removed afterward. Existing candidates remain unchanged.

`/Users/brunowong/pulse/scripts/security/fixtures/school-settings-matched-release.cjs`
captures the synthetic baseline's complete public function definitions, owners and
effective ACLs, checks expected absence/dependencies and the enabled Admin trigger,
and refuses definition/ACL drift outside the qualification replacement fragments.
This is a local baseline guard, **not** a comparison against reviewed production
definitions: taking a fresh capture of an unknown database would not make it a
trusted predecessor. No hosted install command or credential support is provided.

Rehearsal checks include later qualification incompatibility rolling back 003 and
its grant changes; unchanged account rows/revisions on install; duplicate-install
refusal; exact pre-write recovery/reinstall; private helper ACLs; original settings
and duty saves; revision conflicts; unchanged operational catalogue veto; recovery
refusal on ACL drift or an unexpected dependent view; and recovery restoring exact
prior functions/effective ACLs while preserving successful saves and duty IDs.
Raw workspace service-role DML is asserted to remain, not silently hardened.

Recovery restores the legacy validator, so this is deliberately **not** evidence
that writes may resume after rollback: duty enforcement would be weaker and the old
Staff writer rejects the duty-ID field. Application rollback, all-tenant hosted
compatibility, caller reachability, table/column/grant dependencies beyond the
fixture, approved permission changes and a verified write pause remain outstanding.
No production artifact/hash pair or production recovery approval is claimed.

## Local release-scope check

`/Users/brunowong/pulse/scripts/security/check-school-settings-release-scope.cjs`
inventories the chosen onboarding, Staff, Calendar, workspace/API and subscription
consumer entry points without executing application code or loading credentials.
It records content hashes, import chains, styles/assets, package/TypeScript inputs
and the two SQL candidate hashes. It refuses missing local imports, unreviewable
module loads and source paths escaping the checkout. It does not deploy or create
a second application tree.

```sh
node /Users/brunowong/pulse/scripts/security/check-school-settings-release-scope.cjs > /private/tmp/pulse-school-settings-release-scope.json
```

Exit code **2 is the expected blocked result**, not a passing release gate. The
current inventory identifies the direct import from
`/Users/brunowong/pulse/app/dashboard/staff/page.tsx` to the unapproved
`/Users/brunowong/pulse/components/staff/StaffAdministrativeTime.tsx` composition.
Inspection also confirms the existing Staff API can advertise that entry when
both Admin assignment and Calendar correction flags are enabled. No flag values
were read or changed. The composition and its entry remain unchanged; the report
prevents treating the current dirty tree as an approved release selection.

Static dependency inclusion is deliberately conservative (including type imports
and shared exports), not proof that every included screen runs. Implicit framework
files, public assets, HTTP/API call paths, build/deployment configuration and
runtime reachability still need review. This report is an inventory and blocker
check, not a complete source artifact, production checksum or owner UI approval.

### Direct-write restriction — disposable proposal checked

The matched-release rehearsal also tests a possible permission restriction without
retaining it: inside rolled-back transactions it models the service role's RLS
bypass, revokes raw workspace mutation privileges and proves direct INSERT,
UPDATE and DELETE fail. Reading the workspace, saving Staff duty qualifications,
saving an authorized school setting and the Admin gateway's read action still
work. Every proposed grant change and settings write is rolled back, and the
original raw UPDATE privilege is checked afterward.

This establishes compatibility for those local callers only. It does not inventory
external jobs, prove assignment writes under the proposed restriction, approve a
hosted privilege change or close the live bypass. The original generic fixture
role lacked RLS bypass; the proposal explicitly models it transactionally so a
zero-row read cannot be mistaken for a working service-role SELECT.

Evidence: `/private/tmp/pulse-release-scope-permissions-postgres.log`.

## School duty-list save proposal — isolated, not installed

When an owner changes the school's duty list, existing Staff selections should
keep referring to the same duties and booked work should keep its original label.
The separate local candidate at
`/Users/brunowong/pulse/scripts/security/fixtures/school-duty-catalogue.sql`
tests that job without editing candidate 003, application code or any screen.

It extends only the matched local writer, permitting catalogue-only owner saves
with identical surrounding workspace/setup content. Saved identities cannot be
deleted or replaced: removal means archiving. Only name/enabled state may change;
unknown saved fields must survive unchanged, and new rows cannot add unknown
policy fields. Both saved and submitted lists are validated, including duplicate
IDs/names, malformed values and unavailable states. Existing revision/auth checks
and the Admin trigger remain in the same transaction. No new public writer/grants,
backfill, assignment rewrite or automatic qualification is introduced.

The matched PostgreSQL rehearsal runs this proposal inside transactions that
always roll back. It checks owner add/rename/archive, rejection of unrelated root/
setup/snapshot changes, malformed lists, lost identities, altered unknown fields,
foreign/staff actors and stale revisions. A real fictional gateway assignment
survives rename/archive unchanged, as do saved Staff qualifications. Archived
duties reject new assignments and new qualifications. Repeated installation is
refused, the helper remains private, and rollback removes the proposal completely;
candidate 003's original veto is checked separately and remains unchanged.

Evidence: `/private/tmp/pulse-duty-catalogue-postgres.log`. This is not yet part of
the approved matched release unit. Exact full-definition predecessor guards,
integrated release/recovery packaging, concurrency rehearsal, all-tenant hosted
compatibility and the original onboarding end-to-end save remain unproved for this
proposal. No alternate Staff catalogue screen is approved or enabled by it. Do
not represent the production restriction as fixed or install this fixture as-is.