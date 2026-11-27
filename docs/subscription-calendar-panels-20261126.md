# Subscription/calendar panel bridge — November 26, 2026

> Historical panel checkpoint. Native enrollment/provisioning code and approved
> database support were added later; application release and authenticated
> acceptance remain pending. Use `docs/odeon-delivery-control.md` for current gates.

Local, unreleased, default-off. No hosted reads/writes, migration, deployment,
feature enablement, commit or push performed by this task.

## Implemented

- Existing account-holder and student subscription cards now share
  `ContactSubscriptionCards`, including the live conversation profile caller of
  `LiveContactPanel`. The existing public calendar flag enables native schedule
  reads; simulated callers and default-off behavior retain saved subscription
  cards without operational reads.
- A read-only student/person endpoint authorizes the tenant and owner, binds
  native student/enrollment/series IDs, invokes the existing SQL read gateway
  (which verifies source ownership/lifecycle), and resolves tenant-local teacher
  identities. Ambiguous bindings, truncated results, malformed schedules and
  database failures fail closed. No partial verified projection is returned.
- Cards distinguish subscription terms from actual calendar segments, upcoming
  confirmed occurrences, moved exceptions, cancellations, revision, school
  timezone and populated horizon. Historical enrollment fields never substitute
  for an authoritative current calendar when verification fails.
- Manage subscription opens the existing owner correction workflow for that
  verified series in an app modal. Explicit preview/apply and all existing SQL,
  revision, policy and source checks remain authoritative. It does **not** edit
  subscription terms, pricing, payment, enrollment status or attendance.
- Confirmed writes invalidate same-window cards and same-origin browser tabs;
  focus, visibility and remount also revalidate. Refresh failures remove stale
  verified content, show a warning and allow retry. Loading is skeleton-first.

## Validation

- Full security suite: **1,258 tests passed**, zero failures/skips.
- TypeScript, focused lint and whitespace checks passed.
- New actual-component browser rehearsal passed at **1440/390px**: delayed
  skeleton, verified card, embedded occurrence correction/preview/apply,
  revision and exception refresh, cross-tab notification, storage-failure
  recovery, denied owner surface and no page overflow/runtime errors.
- Existing operational calendar browser regression passed at **1440/390px**,
  retaining effective-date corrections, moved exceptions, cancellation,
  reversal, stale-save lockout and lifecycle boundaries.
- Browser transport is synthetic. API tests use the offline harness; neither
  proves authenticated browser-to-database acceptance. No new SQL was added and
  the isolated PostgreSQL rehearsal was not rerun in this slice.
- Two source-contract tests were updated to follow the extracted shared card;
  both still assert shared LessonSummary use and the existing parent behavior.

Evidence: `/private/tmp/subscription-schedule-*.log`. Before copies are in both
private backup roots under `subscription-calendar-before-20261126T213615Z/`.
The prior shared-availability after-backup files matched the working tree before
this slice; mixed changes and both worktrees were preserved.

## Not complete / release gates

- Add subscription/new lesson enrollment remains unavailable in live profiles.
  Prototype enrollment is not a native provisioning writer. Enrollment and its
  operational series need one authorized, conflict-safe transaction.
- Native schedule projection/correction remains **owner-only**. Other roles
  retain saved subscription cards, not verified operational details. This is a
  staff CRM panel bridge, not a customer self-service portal.
- Changes from other devices are not realtime subscriptions; cards refresh on
  focus/reopen. No claim that every independent slide-panel surface is integrated.
- Billing, payments, authoritative shared-group roster/capacity, native Staff
  qualifications/Admin protected break, real tenant/resource/timezone/saved-duty
  verification and authenticated end-to-end acceptance remain unfinished.
- Keep features gated pending release review.