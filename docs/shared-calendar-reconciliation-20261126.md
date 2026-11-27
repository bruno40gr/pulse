# Shared availability reconciliation — November 26, 2026

> Historical implementation checkpoint. Current database installation and release
> gates are indexed in `docs/odeon-delivery-control.md`; the later native enrollment
> and provisioning implementations supersede the “unfinished” implementation
> references below, but not their outstanding release/real-tenant acceptance gates.

Local/unreleased. No deployment, hosted write, flag change, commit or push.

## Reviewed scope

- Shared half-hour inclusive drawing geometry and selection hook from
  `/Users/brunowong/pulse`, used by TeacherSchedule and the editable sample
  AcademyCalendar. Only the three reviewed selection hunks were applied to
  AcademyCalendar, not its unrelated Admin/CRM differences.
- TeacherSchedule keeps CalendarTimeGrid and CalendarBookingBlock; availability,
  time off, desktop draw/move/resize, keyboard/tap controls, scrolling and
  week-only/future boundaries remain availability-only, never booking creation.
- Existing owner onboarding now uses TeacherSchedule rather than raw availability
  JSON textareas. Native instructor identity, explicit owner review, Save school
  settings, revision conflicts and the existing operational SQL gateway remain.
  Room/external-reservation editing and existing gates are unchanged.

## Evidence and limits

Logs are `/private/tmp/pulse-main-shared-availability-*.log`.
The actual onboarding browser at 1440/390px checks delayed loading, selecting a
native synthetic instructor, availability draft/edit, no autosave, explicit
review/save/reload, persisted half-hour range, conflict lockout, no page overflow
and no runtime errors. HTTP transport is synthetic. Separate network-isolated
PostgreSQL rehearsal covers the existing operational gateway; this is not an
authenticated browser-to-database acceptance run or production compatibility.

Validation: 1,251 security tests (zero failures/skips), TypeScript, focused ESLint
and whitespace checks passed. The operational PostgreSQL rehearsal passed 112
atomic denials, nine weekly-boundary cases, onboarding save/reload and revision
conflicts, native availability/time-off, capacity/service checks, changed-policy
approval invalidation, correction/cancellation/reversal and race protection.

The protected Admin prefix is implemented and tested only in the other worktree's
workspace scheduling model. Its Admin responsibility/Staff-profile foundation and
the native operational SQL writer still need deliberate reconciliation. Native
new-booking/provisioning and authoritative shared group roster/capacity remain
unfinished. Tenant identities, timezone, actual saved duties and unknown room
capacities are not inferred. Keep all operational features gated pending release
review; do not describe the functioning calendar as complete.

Pre-edit checksummed copies are in both private backup roots under
`release-shared-availability-before-20261126T212901Z/` and the
`release-academy-selection-before-*` folder. Existing mixed changes were retained.