# Scheduling › ODE-35 · Private lesson cancellation

Calendar previews a single occurrence, then submits the approved change through the cancellation action. The HTTP route rejects a generic apply containing cancelled status. The trusted service still owns the underlying calendar gateway. Series termination and direct database calls are separate paths.

## Release boundary

The application merge does not install `supabase/pending/private-cancellation-credit.sql`. The read-only review found the ledger and policy reader in production, the older invoker function in staging, and no direct series read for the service role in either. Do not grant that access. Keep activation separate. Private booking also depends on the private makeup migrations, their calendar authorization prerequisites and feature flags.

Before installation, compare the target function definition, owner, grants and roster schema with the reviewed originals. Preserve the prior definition and grants. The migration rejects conflicting overloads and existing definer functions. The original smoke test substitutes the underlying correction writer. The additional calendar rehearsal runs the repository's original correction, preview, fingerprint and gateway migrations on synthetic school data. The installed calendar has later changes, including the settings gate. Review these differences before installation. The staging gateway grants execute to the authenticated role, while the production gateway does not. Review the staging permissions separately. Review privileged service callers, shared lessons and reversal handling before enabling. A reversal can delete and recreate every occurrence in a series. The new guard refuses to reinsert an active credited lesson. A deferred constraint permits the unchanged cancelled row to be rebuilt, and rejects a missing credited source at commit. Resolving an existing credit before reversing a cancellation still needs a separate workflow. The cancellation migration alone does not issue attendance credits.

## Evidence and recovery

Run `bash scripts/security/check-cancellation-calendar.sh` for real preview and apply, stale approval, revoked membership, audit, replay, reversal and simultaneous cancellation attempts. Run `bash scripts/security/check-private-cancellation.sh` for missing and invoker paths. Run `bash scripts/security/check-contact-periods.sh` for separate booking, expiry, cancellation and invoice checks. These fixtures do not prove a live end-to-end workflow.

For an application rollback restore the previous verified deployment. Before rolling back a separately approved installation, suspend cancellation writes and review all credits issued since installation. Preserve the ledger and audit trail. Remove both `retain_credited_lesson` and `guard_credited_lesson` triggers before removing their helper. Restore the captured implementation and permissions or remove the new signature if absent before installation. Never replay a cancellation to repair credit history.

## Private attendance and redemption (review only)

Review the enrollment lifecycle, calendar authorization, recurring reservation checks, cancellation safeguards and private booking migrations first. Production lacked operational_enrollment_lifecycles, operational_calendar_corrector, validate_recurring_calendar_reservations and the cancellation, booking, gateway and times functions at review. Capture the writer and gateway definitions and grants before considering `supabase/pending/private-attendance-credits.sql`. Check their full bodies against the reviewed versions, since the upgrade checks only the fragments it replaces. The contact-period rehearsal substitutes authorization, availability and cron dependencies. Rehearse the full sequence with the target schema before release.

Installing the attendance trigger would affect new attendance writes immediately, even with booking disabled. There is no backfill. Booking requires both ENABLE_PRIVATE_MAKEUPS and ENABLE_OPERATIONAL_CALENDAR_CORRECTIONS. The optional headliner-makeup-expiry.sql registers an hourly job paused. The booking checks enforce expiry independently.

- For a single private student, notice starts when staff record an excused absence. There is no verified earlier family notice time. No-shows use the late rule after the lesson starts.
- Correcting attendance can withdraw an available credit. Undoing that correction requires current eligibility and keeps the original expiry. Removing a booked or used entitlement requires staff review. A replacement marked present, excused or absent after its start spends the booking and never earns a second credit.
- The source lesson remains confirmed and the replacement is excluded from tuition. Shared lessons are outside this flow.

For rollback suspend attendance and booking writes, pause the job and reconcile outstanding attendance-linked credits and bookings before restoring the captured functions and permissions. Remove the attendance trigger before its function. Preserve the linkage and ledger for audit. Do not resume booking against an older writer while attendance-linked credits remain unresolved.
