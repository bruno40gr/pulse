# Existing subscription schedule provisioning — November 26, 2026

Application code is local/unreleased. Database provisioning support was installed
in live Odeon under recorded approval as history version `20261126235146`.
No real schedule was created by that installation. Deployment, enablement and
authenticated acceptance remain pending. Use `docs/odeon-delivery-control.md`
for current status; validation below describes the earlier isolated rehearsal.

## Scope

The existing subscription card's Manage action can now open **Create subscription
schedule** when it has no native schedule. This is **not Add subscription**:
it provisions a bounded weekly calendar for an existing, active, source-verified
private enrollment. It creates no student, identity, enrollment, pricing,
payment, attendance or sample record. Band/group/shared-session provisioning is
deliberately rejected, not approximated as private lessons.

The existing owner/calendar gates still apply. There are two additional exact
opt-ins, neither enabled by this task:

- Browser: `NEXT_PUBLIC_ENABLE_OPERATIONAL_CALENDAR_PROVISIONING=true`
- Server: `ENABLE_OPERATIONAL_CALENDAR_PROVISIONING=true`

The existing correction server gate and dedicated preview signing secret are
also required. Other roles retain the existing saved subscription cards.

## Data and transaction boundaries

- New strict proposal/parser, identity-bound expiring approval envelope and POST
  endpoint under the native person's contact route. Tenant/actor/source identity
  are verified server-side, never accepted as proposal fields.
- Installed source migration `202611260004_operational_calendar_provisioning.sql` adds a
  private provisioning receipt and narrow service-role gateway. Browser roles
  cannot execute it; internal writers and tables remain private.
- SQL rechecks active owner, tenant/student/enrollment ownership, both active
  statuses, private service, unique source subscription/client/staff mappings,
  assigned native instructor lifecycle and absence of an existing series.
- The writer follows the existing calendar lock order. Schedule, weekly segment,
  occurrences, school policy/service/total-occupant review, school revision and
  provisioning receipt are one transaction. Enrollment fields remain unchanged.
- Saved live school settings must explicitly identify a non-demo workspace.
  Resource bindings, exact capacity (everyone), room service, native availability,
  weekly/date overrides, time off, reviewed commitment horizon, external blocks,
  DST wall times and teacher/room/student overlap are checked. No shared-session
  exemption or inferred group capacity is introduced.
- Preview exercises the writer in a rollback subtransaction and returns no saved
  rows. Apply re-previews under the same locks and compares its fingerprint.
  School revision/content and source-record changes invalidate review; duplicate
  creation and concurrent attempts cannot silently create extra series.
- Browser validates the entire expected recurrence before offering confirmation.
  Editing invalidates preview. Apply failure locks retry until reload, including
  ambiguous save responses. Confirmed creation closes the modal and refreshes
  the native subscription cards via the existing invalidation mechanism.

## Evidence and remaining gates

Validation for this slice:

- **1,265 security tests passed**, zero failures/skips; TypeScript, focused lint,
  Node script syntax and whitespace checks passed.
- Actual provisioning components passed at **1440/390px** with delayed loading,
  explicit review, preview invalidation, confirmation, stale-save lockout/reload,
  creation and refreshed verified cards. Existing subscription-card correction
  browser regression also passed at both sizes.
- Expanded isolated PostgreSQL rehearsal passed **135 atomic denials** and nine
  weekly-boundary cases. Provisioning checks cover preview rollback, source and
  lifecycle checks, exact capacity, service/room/availability/time-off/horizon,
  resource conflicts, DST fold/gap, stale source/settings, receipt-failure rollback,
  replay and private grants. A two-client provisioning race produced exactly one
  schedule/policy/audit winner.

Evidence logs: `/private/tmp/operational-provisioning-*.log`; final copies and
checksum manifests are retained in both private backup roots. Before copies:
`operational-provisioning-before-20261126T214740Z/`. All ten files in the previous
subscription-calendar after-backup matched before editing.

Browser acceptance uses synthetic transport, not authenticated DB access. The
separate PostgreSQL rehearsal uses synthetic native tables and network isolation,
not a claim about compatibility with a real tenant's deployed schema or data.

Still pending: brand-new native enrollment/provisioning transaction, billing and
payment semantics, native Staff qualification/Admin protected-break integration,
authoritative group roster/capacity, actual tenant/timezone/resource/saved-duty
verification, permission expansion/customer self-service, and authenticated
browser-to-database acceptance. Features remain gated pending release review.