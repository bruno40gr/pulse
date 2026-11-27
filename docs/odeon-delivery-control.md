# Odeon delivery control

Audit date: November 26, 2026 local (some existing evidence uses November 27 UTC).

**Current-state index for the pending enrollment/onboarding/calendar work.**
Use this document before the chronological checkpoint documents. Branch cleanup
and recovery decisions are recorded in `docs/odeon-housekeeping-20261126.md`. Those retain
historical evidence; their older “unapplied” or “not implemented” statements are
not current release status. This index does not override installed SQL or approve
a deployment. Update it as each gate actually closes.

## Plain-language status

Repository housekeeping is now consolidated: the integration is committed on one
active release line, primary main is clean, and the two old lines are retired to
verified archives/tags. See the completed-consolidation section of the housekeeping
record. Product release gates below remain open; tidy Git is not a finished product.

- The overall workflow is **not finished or released**.
- Existing owner catalogue must be preserved before changing its source.
- Most pending code is one connected integration, not unrelated feature work.
- No new feature work until the current integration is reconciled and dispositioned.
- A test pass, an installed migration and a deployed workflow are different things.
- The initial audit made no live queries or state changes. Subsequent documentation
  commits and local branch housekeeping are recorded separately in the housekeeping
  record. No live settings/deployment changes are included.

## Authority and evidence

| Question | Current evidence / limitation |
| --- | --- |
| Working code | `/Users/brunowong/pulse-main`; initial audit on main at `78004b9`, then the consolidation release line; initial 35 tracked changed/deleted paths and 87 untracked files are historical counts |
| Git remote alignment | Local cached `main...origin/main` comparison was 0/0; no fetch, so this is not a fresh remote verification |
| Database | Prior approved installation and readback are recorded in `docs/native-enrollment-promotion-20261126.md`; not independently re-queried during this audit |
| Hosted application | No authenticated hosted acceptance or fresh deployment inspection in this audit; do not infer hosted behavior from local code |
| Local safety flags | `.env.local` explicitly has native server enrollment, native browser enrollment and calendar corrections false; no credentials displayed; this does not establish hosted flags |
| Browser catalogue | Owner's authenticated browser storage is not available to these tools; workbook is historical evidence, not a replacement for newer browser edits |
| Latest retained suite | `/private/tmp/odeon-catalogue-backup-final-suite.exit` is 0; log records 1,292 passed, 0 failed/skipped |
| Latest retained browser evidence | `/private/tmp/odeon-catalogue-backup-browser.log` records 1440px/390px synthetic connected-host passes; not legacy-browser persistence or hosted end-to-end acceptance |

## Workflow inventory and disposition

“Retain” below is a scope recommendation, not a claim that physical Git isolation
has already occurred. Exact pre-housekeeping paths, patches and hashes are in the
verified private archive recorded in `docs/odeon-housekeeping-20261126.md`; use
`git status` for current paths, not a checked-in snapshot that immediately goes stale.

| Workflow | Local implementation | DB status from approved installation record | Release gap | Disposition |
| --- | --- | --- | --- | --- |
| Catalogue preservation | Download action and snapshot builder; one unit contract and connected-host download checks | No DB needed | Persisted legacy source fidelity, custom labels, enabled levels, material provenance, unsaved edits, complete payload assertions | **Active first task; not release-ready** |
| Existing School onboarding connection | Same Services page/editor behind separate flags; owner save and revision checks | Workspace + owner policy support installed | Material/discount persistence, native teacher mapping, unsaved navigation, source handoff and hosted acceptance | **Finish next; do not enable over browser catalogue** |
| Shared enrollment editor/native save | Promoted shared editor, strict API, reviewed atomic save and receipt path | Native enrollment + lesson traits installed | Real saved school settings, complete entry-point review, authenticated end-to-end acceptance | **Retain as core; booking stays off** |
| Calendar corrections/resource policy | Owner correction, cancel/reverse and resource enforcement | Calendar/gateway/settings/policy installed | Real identity/capacity/availability/commitment review and authenticated acceptance | **Retain dependency; no extra scope** |
| Contact subscription panels | Shared verified schedule cards and correction modal | Uses installed calendar reader | Real populated tenant acceptance, role/refresh integration | **Retain integration dependency; no new panel features** |
| Existing-subscription schedule creation | Separate reviewed provisioning flow | Provisioning installed | Real source/resource review and authenticated acceptance | **Freeze optional enablement until core settings work closes** |
| Calendar-aware BandOS removal | Review/cancellation/removal orchestration and tests | Band-removal migration NOT installed by prior approval | Migration approval, deployment and end-to-end verification | **Freeze; resolve release safety coupling before calendar corrections enablement** |
| Family invitations/terms | Copyable invitation links, acceptance UI/API, SQL source | Invitation/terms migration NOT installed by prior approval | Separate migration/release review, acceptance security and end-to-end verification; no email delivery | **Freeze implementation; explicit decision before enrollment is called complete** |
| Shared availability/slot interactions | Shared selection, TeacherSchedule reuse and sample calendar integration | No separate migration; operational policy applies | Native Staff/Admin protected-break reconciliation; source-vs-live boundaries | **Retain proven dependencies; freeze further expansion** |
| Sample room-capacity adapter | Named sample-room capacity retrofit | Browser/sample only | Not evidence of real room binding, total-occupancy semantics or saved live review | **Compatibility only; not production configuration** |
| Semi-private/group scheduling | Catalogue choices retained; no shared roster writer | No approved shared-roster implementation | Roster/capacity/ownership design and verification | **Explicitly unsupported; never approximate as private** |
| Payments, Teacher Day, agents, new booking types | Outside this completion pass | Not established by this audit | Separate later scope | **Deferred; do not start** |

### Database source-to-live ledger (previously verified; not reverified here)

Source filenames are not the same as live history versions. Do not reapply source
files simply because Git shows them untracked.

| Source ID / purpose | Recorded live history version |
| --- | --- |
| `202611140001` workspace | `20261126234031` |
| `202611240002` corrections | `20261126234205` |
| `202611240003` preview | `20261126234256` |
| `202611240004` gateway | `20261126234332` |
| `202611260002` settings gate | `20261126234356` |
| `202611260003` owner policy | `20261126234608` |
| `202611260005` native enrollment | `20261126235027` |
| `202611260004` provisioning | `20261126235146` |
| Read-function alignment | `20261126235300` |
| `202611260007` lesson traits | `20261127000643` |
| `202611260001` Band removal | Not installed under that approval |
| `202611260006` invitations/terms | Not installed under that approval |

Prior readback recorded empty new setup/enrollment/calendar tables, unchanged
existing counts, and no catalogue import, family creation or booking. Those are
historical verified observations, not a fresh live-state guarantee.

## What closes next, in order

### 1. Finish the catalogue-preservation capability

- Trace the actual legacy browser workspace save/load path and distinguish saved
  records, session-only curriculum state and generated sample defaults.
- Define exactly what the export preserves and what was never persisted. Do not
  label sample materials as recovered owner records or invent missing data.
- Verify labels, enabled levels, 30/60 lengths, private/semi choices, plan links,
  curriculum and materials against saved source configuration.
- Test legacy and connected hosts at desktop/mobile, download contents, detached
  cloning, privacy boundary, unsaved-edit disablement, and no storage/network writes.
- Correct the current overbroad preservation claims before a release.
- Then prepare a reviewed release diff; no deployment of the mixed checkout.

**Done means:** demonstrated faithful export of its documented source, clear limits,
passing checks and a reviewed deployment scope. User's actual catalogue is not
“backed up” until they download and inspect it in their own browser.

### 2. Finish the existing onboarding save boundary

- Reconcile material/level/discount persistence, teacher identity mapping and
  unsaved navigation in the existing interface, not a parallel abbreviated editor.
- Keep timezone per school; Headliner confirmation is America/Los_Angeles, never
  a global software default. Preserve academy-configurable durations/formats/levels.
- Design/review any catalogue transfer explicitly; no automatic browser import.

**Done means:** one understandable save path that survives reload, preserves the
reviewed catalogue, rejects stale/unauthorized saves, and passes real tenant
acceptance. Keep connected route off until source preservation is complete.

### 3. Close release scope and repository hygiene

- Review retained/deferred dependency boundaries; especially Band removal's shared
  correction flag and invitation UI/API gating. Flags alone are not physical isolation.
- Back up affected worktrees and pass the repository-required recovery drill before
  any destructive cleanup or worktree/branch removal.
- Reconcile into one active release line under `docs/branch-and-worktree-rules.md`;
  no micro branches or silent inclusion of frozen workflows. Record exact included
  paths, deferred recovery location and tests before committing/releasing.
- Do not reset/stash away work or delete historical migration source to make Git clean.

**Done means:** no ambiguous mixed release state; every change is committed in the
reviewed line or deliberately isolated with a verified recovery path. This audit
has NOT accomplished physical isolation yet.

### 4. Prove enrollment/calendar against reviewed real settings

Use authenticated desktop/mobile browser-to-API-to-database acceptance. Establish
real resource identities, availability, capacity and commitment horizon. Explicitly
resolve family registration scope and private-only release limits before declaring
enrollment complete. Catalogue support for semi-private does not mean booking support.
Deployment, flag enablement and any real booking remain separate reviewed actions.

## Worktree control — current

- `/Users/brunowong/pulse-main`: `release/odeon-consolidation-20261126`, only
  active development line; integration checkpoint committed, unreleased.
- `/Users/brunowong/pulse`: clean `main`, released baseline; shared dependency
  directory and Git metadata retained.
- Old exploration worktree and missing detached registration retired after the
  fresh full recovery drill. Unique work preserved in private archives and tags.
- Protected Odeon refs and existing stashes retained; no remote branches deleted.

Do not reopen archived lines as parallel development. Recover only an explicitly
needed requirement onto the single active line, with review and validation.

## Reporting discipline

### ODE-18 native instructor checkpoint — 2026-11-26 local

- Connected host now consumes the gateway's active native instructor list, rejecting
  missing/malformed/duplicate identities rather than generating fallback people.
  The existing teacher editor requires explicit native person-ID selection for a new
  live teacher; UUIDs distinguish same-name instructors. Existing identities cannot
  be reassigned and already-configured identities cannot be added twice.
- Explicit teaching assignment selections populate native `serviceIds`; no display
  name matching or qualification inferred from a name/default. Account-save still
  goes through the existing owner/revision gateway; SQL remains the authority for
  membership, tenant and active-instructor validation at write time.
- Account acknowledgement no longer resets an open editor merely because
  `configuredData` has a new object reference. Cancelled in-app tab navigation is
  tested to retain edited values. Full browser history and outer SPA navigation
  protection remains open, as do other save-boundary gates below.
- Isolated connected 1440/390px browser rehearsals select the second of two
  same-name instructors, reject missing selection, save/reload the exact native
  ID and qualifications, lock existing identity, disable duplicate selection,
  fail closed on a missing gateway list, and retain conflict/privacy checks.
  Legacy 1440/390px export rehearsals remain passing. These use synthetic
  transport, not authenticated live-tenant or PostgreSQL acceptance.
- TypeScript and changed-file lint pass; academy suite: 208 passing; full security
  suite: 1,297 passing. Logs: `/private/tmp/odeon-native-identity-security.log`
  and `/private/tmp/odeon-native-identity-academy.log`.
  No deployment, feature enablement, SQL installation, source switch or booking.

### ODE-18 first persistence checkpoint — 2026-11-26 local

- Versioned `school[0].values.catalogueSettings` reuses the existing setup envelope
  for enabled levels, genuine explicitly saved material records, discounts and
  combination policy. Custom names persist on the school values. Reads do not
  seed/migrate settings. Invalid explicit settings fail closed in the connected
  loader and HTTP save boundary. No SQL migration or hosted write performed.
- Existing curriculum and discount tab saves now update the host draft. Connected
  account persistence remains explicit and revision checked. Ordinary service
  edits do not automatically persist generated material-library defaults.
- Browser exit/reload warns for unsaved editor/account changes. Full SPA/back/forward
  interception remains unfinished; this is not complete navigation protection.
- 1,295 security tests pass; TypeScript and changed-file lint clean. Connected
  1440/390px rehearsals verify custom names, enabled level 4 and material creation,
  no tab autosave, explicit save/reload, curriculum preservation and conflict lockout.
  Legacy 1440/390px download rehearsals still pass. Discount serialization covered
  offline; full discount UI interaction and native database round-trip remain open.
- Remaining ODE-18 gates: explicit native instructor selection/mapping, complete
  navigation handling, malformed-settings UX on legacy host, expanded discount UI
  and attachment size/privacy validation, isolated PostgreSQL/current-setting
  round-trip, authenticated real-tenant acceptance. Do not enable connected source.

### ODE-5 source-fidelity checkpoint — 2026-11-26 local

- Backup v2 distinguishes the displayed page/session snapshot from `saved_catalogue`.
  Legacy extraction reads `odeon:app-sample:v2` directly, local first then session,
  without migration, sample upgrades or writes. Connected hosts supply their last
  acknowledged account state, not the current tab draft.
- Saved section preserves school name/timezone, saved custom level labels, complete
  service/plan records (including durations, formats, offered levels, scheduling,
  plan links and curriculum references), and scheduling-policy allowlisted fields.
  Contact/staff/learner/lesson records are excluded. Output is detached JSON.
- Legacy standalone library edits and enabled-level choices were never persisted
  by SchoolSetup. Current page library can include generated seeds; export labels
  it session-only, not recovered owner data. Missing previous-session edits cannot
  be reconstructed. Existing loaders can already have upgraded/rewritten browser
  state before export; this is not a historical pre-load recovery mechanism.
- Evidence: 1,293 security tests; TypeScript; changed-file lint clean; actual JSON
  download rehearsals at 1440/390px for legacy SchoolSetup and connected host.
  Legacy rehearsal proves no storage/network writes, privacy and dirty disablement;
  connected rehearsal additionally proves explicit save/reload and conflict lockout.
  These are isolated browser fixtures, NOT authenticated hosted acceptance.
- Backup-only release scope: requires exporter, SchoolSetup and both host adapters;
  do not deploy the consolidation branch wholesale. No deployment approved/performed.
  ODE-5 remains open for final fidelity/release review; ODE-15 owner download/review
  and ODE-18 onboarding reconciliation remain outstanding. No source switching.

### CPU polling mitigation and resumed boundary checkpoint — 2026-11-26 local

- Commit `8482c73` reduces stored-email summary/detail timer frequency from 15
  seconds to the shared 60-second cadence (75% fewer scheduled cycles for those
  paths, not a measured CPU reduction). Legacy summary remains five-minute and
  legacy detail remains initial-load-only. Existing visibility/single-flight
  guards remain. Removed sidebar lead-count focus handler that forced refreshes
  outside the shared focus throttle. Seventeen polling tests passed. Local only;
  production attribution, deployment and usage reduction remain unverified.
- Resumed ODE-18: captured links, beforeunload and cancellable Navigation API
  history traversal protect unsaved drafts. Connected desktop/mobile cancellation
  preserves editors. Unsupported browsers retain link/unload guards; unsupported
  history and outer-app/programmatic navigation are NOT fully protected. Three
  offline hook tests cover supported/fallback boundaries and listener cleanup.
- PDF attachments require embedded PDF signature/base64, PDF filename and a
  512 KB/file limit. Source links require HTTPS without credentials; settings
  envelope is bounded to 1,500,000 characters. Metadata allowlists match current
  SetupMaterial/SetupDiscount types, including publisher/source links. This is
  format/size validation, not PDF malware scanning or authenticated legacy-data
  acceptance. Invalid legacy settings are checked before migration/storage writes
  and show an error instead of replacement defaults. Editor validation errors are
  rendered before committing local material/discount changes.
- Fresh evidence: **1,303 security + 208 academy tests pass**, TypeScript,
  changed-file lint and diff check pass. Connected and legacy actual-download
  browser rehearsals pass at 1440/390px. Connected rehearsal includes invalid/valid
  PDF, discount/policy save-reload, acknowledged-settings export and cancelled
  history/link navigation. Browser used installed Chromium headless shell 1217;
  default Playwright browser revision was unavailable.
- Isolated native PostgreSQL rehearsal passes. Expanded calendar PostgreSQL
  rehearsal exits 0, covering saved custom levels, material/PDF, discounts/policy,
  plans/curriculum alongside 135 atomic denial and nine weekly boundary cases.
  These are disposable synthetic databases, not production acceptance.
- Logs: `/private/tmp/odeon-boundary-{security,academy}.log`,
  `/private/tmp/odeon-boundary-{connected,backup}-browser.log`,
  `/private/tmp/odeon-boundary-{native,calendar}-postgres.log`.
- ODE-5/ODE-18 remain In Progress: outer-SPA/browser-fallback navigation review,
  actual owner catalogue/authenticated tenant acceptance, and scoped release
  decision remain open. No push/deploy, SQL installation, feature enablement,
  source switching or booking performed.

### ODE-18 explicit programmatic exit checkpoint — 2026-11-26 local

- Outer navigation audit found both shared and Beta logout controls clear identity
  and POST logout before routing, bypassing anchor/unload protection. Both now ask
  the mounted school guard through a cancellable navigation-request event before
  loading state, identity clearing, network, storage or router side effects.
  No mounted/dirty editor preserves normal logout behaviour. No global router or
  history monkey-patching, persistent storage, or polling introduced.
- Six focused navigation tests pass, including cancellation/acceptance/clean
  requests without Navigation API, listener cleanup, and execution of both actual
  logout callbacks proving zero side effects on cancellation. Connected browser
  rehearsals preserve a dirty editor after programmatic cancellation at 1440/390px.
- Full evidence: **1,306 security + 208 academy tests pass**; TypeScript,
  changed-file lint and diff check pass. Connected and legacy export rehearsals
  pass at 1440/390px. Logs: `/private/tmp/odeon-navigation-{security,academy}.log`,
  `/private/tmp/odeon-navigation-{connected,backup}-browser.log`.
- Remaining navigation limitation: callers must explicitly request programmatic
  exits; arbitrary router calls and noncancellable/unsupported same-document
  history traversal are not universally intercepted. Captured normal outer links
  remain guarded. Full browser/owner acceptance and scoped release review remain
  open; do not label ODE-18 complete or enable connected source.
- No push, deployment, SQL installation, feature enablement or booking performed.

### CPU-only release isolation review — 2026-11-26 local

- `8482c73` is a five-file polling-only change: dashboard layout, Conversations,
  stored-email refresh helper, and two regression test files. It does not require
  the onboarding/catalogue/native enrollment commits, SQL or feature flags.
- Verified its exact patch applies cleanly to local `main` (`78004b9`) using a
  disposable Git index (`read-tree main` + `git apply --cached --check`). The real
  index, main branch and worktree were not changed. Shared visible-polling helper
  is unchanged between main and the release branch. This establishes patch
  compatibility only, not a deployed or separately built release.
- Recommended next release decision: review/promote the CPU-only commit separately
  rather than deploy the mixed consolidation branch. Recheck the destination ref
  and run validation on the actual release candidate before deployment. No push,
  main update, deployment or billing change was performed. Production CPU cause
  and post-deployment improvement still require Vercel observations.

### Authorized CPU-only production release — 2026-11-26 local

- Owner explicitly approved releasing `8482c73`. Promoted its exact five-file
  patch onto clean `main` as `96d395e1c7eaaa85390da3ce8abc1dd6ee2f0b57`, pushed
  origin/main, and allowed the existing Git-triggered production deployment.
  No consolidation/onboarding/API/SQL/flag changes were included. Merged main
  back into this development line without rewriting commits.
- Main release validation: **1,205 security tests**, production build exit 0,
  standalone TypeScript, changed-file lint and diff check pass. The first parallel
  standalone typecheck collided with build-generated Next types; sequential
  rerun after build passes. Logs `/private/tmp/pulse-cpu-release-{security,build}.log`.
- Authenticated Vercel metadata confirms deployment
  `dpl_9Eu3xRGkkfa7dcXXLgCSirv547AW` is READY, production, for GitHub commit
  `96d395e`; canonical `app.headlinerma.com` and existing aliases resolve there.
  Hosted build logs show successful output deployment. Public smoke: login 200;
  unauthenticated inbox redirects to login. This does not prove authenticated
  polling behavior or measured CPU savings. No duplicate CLI deployment made.
- Prior Ready production deployment retained as rollback target:
  `dpl_3wJvHwAMgTt92xCneretTYexAjTG`
  (`pulse-kgu0a5hqb-bruno40grs-projects.vercel.app`). No rollback performed.
- Evidence: `/private/tmp/pulse-cpu-production-{before,after}.json`,
  `/private/tmp/pulse-cpu-deployments.json`, `/private/tmp/pulse-cpu-hosted-build.log`.
  Open browser tabs may need reload to receive the new client code. Actual usage
  trend needs production observation; do not equate fewer cycles with CPU savings.

### ODE-18 rejected tab-save draft retention — 2026-11-26 local

- Audit found material/level/discount/policy children closed/reset their editor
  after parent catalogue-envelope rejection. Save callbacks now propagate explicit
  failure; children retain draft/dirty state on failure, and the host renders the
  rejection outside ordinary record forms. Successful retry clears the old error.
  Existing void callbacks remain compatible; only explicit false rejects a save.
- Connected browser rehearsals at 1440/390px now submit over-envelope material
  and discount names, verify visible rejection, exact draft retention, account-save
  lockout and no storage request, then correct and save/reload successfully.
- **1,306 security + 208 academy tests pass**, TypeScript, changed-file lint and
  diff check pass. Logs `/private/tmp/odeon-rejected-save-{security,academy}.log`
  and `/private/tmp/odeon-rejected-save-browser.log`.
- This product checkpoint is local/unreleased. Owner catalogue acceptance,
  authenticated tenant acceptance and remaining navigation limitations are still
  open. No onboarding enablement, source switch, SQL installation or booking.

### Attachment-read draft safety checkpoint

- Material PDF reads now lock material save and mark the editor dirty immediately.
  Cancelling or unmounting aborts the pending reader; replacing a selection aborts
  the old reader. Stale completion/error callbacks cannot mutate a later editor
  or clear a newer read's pending state.
- Connected browser rehearsal passes at 1440/390px with delayed read cancellation,
  reopened-editor isolation and out-of-order replacement callbacks, followed by
  the existing rejection/correction/account-save/reload checks.
- 1,306 security and 208 academy tests pass; TypeScript, changed-file lint and
  diff check pass. Evidence: `/private/tmp/odeon-attachment-race-browser.log`,
  `/private/tmp/odeon-attachment-race-security.log` and
  `/private/tmp/odeon-attachment-race-academy.log`.
- Local/unreleased only. Real owner catalogue/authenticated tenant acceptance
  and the documented navigation limitations remain open. No deploy, SQL
  installation, enablement, source switch or booking.

### Save school settings without losing work — follow-up

- Checked that unfinished level changes prevent opening a material editor, and
  an open material editor prevents changing level names. No new editing mechanism
  was needed.
- Desktop/mobile browser checks now prove a missing level name keeps the other
  names and selected levels intact, blocks account save and makes no storage
  request; correcting it allows the existing save/reload workflow to complete.
- Corrected the materials description: saving a material does not send it to
  families or charge an invoice. Removed promises of unverified portal/billing
  behavior.
- Connected rehearsal passes at 1440/390px, plus TypeScript, changed-file lint and
  diff check. Browser evidence:
  `/private/tmp/odeon-school-settings-safety-browser.log`.
- Still local/unreleased. Owner setup preservation and real signed-in school
  acceptance remain required. No deployment or real school-record changes.

### Download my saved school setup — follow-up

- Materials copy now describes its purpose generically: keep books/materials
  together and choose them for teaching levels. Future family and billing behavior
  is not decided by this wording. This supersedes the previous negative UI copy;
  release and payment acceptance requirements remain unchanged.
- Expanded actual-download browser checks for older settings and explicitly saved
  levels, materials (including an attachment), discounts and discount rules.
  Downloads preserve these choices, exclude family/lesson records and leave
  browser storage unchanged, with no network writes.
- All four desktop/mobile cases pass (1440/390px, old/new saved settings), along
  with four focused backup/settings tests, TypeScript, changed-file lint and diff
  check. Evidence: `/private/tmp/odeon-saved-setup-download-browser.log`.
- Test data only; not the owner's actual backup or real-account acceptance.
  Work remains local/unreleased; no source transfer or real record changes.

### Download the latest saved choices without changing them

- Desktop/mobile checks now change saved setup after the page opens and confirm
  the download reads the latest saved choices, separately from the older page view.
- Unreadable saved data shows a plain-language message, produces no replacement
  download and is left untouched. Replaced the raw JSON parsing error with this
  explanation; no fallback data or storage writes were added.
- Four actual-download cases (1440/390px, older/newer settings), four focused
  tests, TypeScript, changed-file lint and diff check pass. Browser evidence:
  `/private/tmp/odeon-current-saved-download-browser.log`.
- Local test data only. Owner backup/review and real signed-in account acceptance
  remain outstanding. No deployment, data transfer or real-record changes.

### Keep my changes visible when an account save fails

- Connection failures now explain that saving could not be confirmed and changes
  remain on the page. A save error without a server explanation describes saving,
  not loading.
- Desktop/mobile checks now reject a save containing actual changed program data,
  then separately interrupt the connection. Both retain the changed program on
  screen, block further saves and never report success. Test-server saved records
  remain unchanged in these simulated failures.
- This is not complete recovery: changes are held on the open page only. Reload
  replaces them with saved account data. A lost response in real use may follow a
  successful server save; do not infer that no save occurred from a network error.
- Connected 1440/390px rehearsal, 1,306 security and 208 academy tests, TypeScript,
  changed-file lint and diff check pass. Evidence:
  `/private/tmp/odeon-account-save-failure-{browser,security,academy}.log`.
- Local/unreleased; no real school records changed. Owner backup/review and real
  signed-in school acceptance remain outstanding.

### Keep a copy of my changes before reloading after a failed save

- Account-save failure now offers **Download my changes** outside the locked
  editor. It downloads the current account-settings draft, including programs,
  materials/discounts, school details, rooms, teacher setup and calendar settings.
  Only known setup sections are included; unrelated family/lesson collections
  are excluded. Unlike catalogue-only backup, this private recovery file may
  include school/teacher contact details; the page and file explain this.
- The separate recovery format identifies the account and last known saved
  revision, labels the save unconfirmed and requires manual owner review. It is
  not a receipt or automatic import. Download does not clear unsaved navigation
  protection, save to the account or modify browser storage.
- Actual downloads pass after both rejected and interrupted saves at 1440/390px.
  Tests verify changed names, attachment retention, account/revision labels and
  no account/storage writes. 1,307 security + 208 academy tests, TypeScript,
  changed-file lint and diff check pass. Evidence:
  `/private/tmp/odeon-recovery-copy-{browser,security,academy}.log`.
- This closes keeping a manual copy, not automatic restoration/comparison with
  newer account data. Reload still replaces the page; compare the retained file
  with the saved account before reapplying changes. Owner actual-backup review
  and real signed-in acceptance remain open. Local/unreleased only.

### Let me see and try the school setup work

- Owner direction: stop expanding small failure-case work; prioritize a usable,
  stable school setup flow. The next milestone is to see programs, edit a choice,
  save it and find it again, then review actual owner settings safely.
- A small local review runner reuses the existing connected school setup screens:
  `scripts/security/serve-school-setup-review.cjs`. It listens only on loopback
  (default port 3295), uses labelled fictional data and memory-only saves, and has
  no production connection. It does not load the owner's browser workspace.
- Review URL on this Mac: `http://127.0.0.1:3295/?section=services`. HTTP 200 and
  desktop/mobile edit → account save → reload checks pass at 1440/390px. Runner
  lint and diff checks pass. Startup log: `/private/tmp/odeon-school-review.log`.
- This is an optional view of current work, not a new preview platform, deployed
  feature or real-account acceptance. Changes disappear when the runner stops.
  Owner catalogue preservation/review and real-account acceptance remain required.
- Freeze extra recovery/edge-case features unless they block that main flow.

### Show the review with the existing app styles

- Fixed the local review runner omitting global app styles, font faces and shared
  interaction variables. Reuses `.next/static/css/app/layout.css`, its local font
  files and `interactionVariables`; no new design system or product styling edits.
  The runner requires that existing generated layout CSS to be present.
- Desktop/mobile edit/save/reload passes at 1440/390px with DM Sans loaded,
  shared primary color resolved and no horizontal overflow. Lint/diff checks pass.
  Screenshots: `/private/tmp/odeon-styled-school-review-{1440,390}.png`.
- Same loopback review URL and fictional memory-only data. It is a standalone
  review, not the full application shell or real-account acceptance. Restarting
  the runner resets its fictional records. No production changes.

At each milestone report only: completed gate, evidence, remaining gate, next
bounded task. Do not replace blockers with another feature. Do not use “finished,”
“live,” “backed up” or “verified” without naming which layer and evidence.