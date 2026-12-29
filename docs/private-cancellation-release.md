# Scheduling › ODE-35 · Private lesson cancellation

Calendar previews a single occurrence, then submits the approved change through the cancellation action. The HTTP route rejects a generic apply containing cancelled status. The trusted service still owns the underlying calendar gateway. Series termination and direct database calls are separate paths.

## Release boundary

The application merge does not install `supabase/pending/private-cancellation-credit.sql`. The read-only review found the ledger and policy reader in production, the older invoker function in staging, and no direct series read for the service role in either. Do not grant that access. Keep activation separate. Private booking also depends on the private makeup migrations, their calendar authorization prerequisites and feature flags.

Before installation, compare the target function definition, owner, grants and roster schema with the reviewed originals. Preserve the prior definition and grants. The migration rejects conflicting overloads and existing definer functions. The original smoke test substitutes the underlying correction writer. The additional calendar rehearsal runs the repository's original correction, preview, fingerprint and gateway migrations on synthetic school data. The installed calendar has later changes, including the settings gate. Review these differences before installation. The staging gateway grants execute to the authenticated role, while the production gateway does not. Review the staging permissions separately. Review privileged service callers, shared lessons and reversal handling before enabling. A reversal can delete and recreate every occurrence in a series. The new guard refuses to reinsert an active credited lesson. A deferred constraint permits the unchanged cancelled row to be rebuilt, and rejects a missing credited source at commit. Resolving an existing credit before reversing a cancellation still needs a separate workflow. The cancellation migration alone does not issue attendance credits.

## Evidence and recovery

Run `bash scripts/security/check-cancellation-calendar.sh` for real preview and apply, stale approval, revoked membership, audit, replay, reversal and simultaneous cancellation attempts. Run `bash scripts/security/check-private-cancellation.sh` for missing and invoker paths. Run `bash scripts/security/check-contact-periods.sh` for separate booking, expiry, cancellation and invoice checks. These fixtures do not prove a live end-to-end workflow.

For an application rollback restore the previous verified deployment. Before rolling back a separately approved installation, suspend cancellation writes and review all credits issued since installation. Preserve the ledger and audit trail. Remove both `retain_credited_lesson` and `guard_credited_lesson` triggers before removing their helper. Restore the captured implementation and permissions or remove the new signature if absent before installation. Never replay a cancellation to repair credit history.

## Private attendance and redemption (review only)

Review the enrollment lifecycle, calendar authorization, recurring reservation checks, cancellation safeguards and private booking migrations first. Production lacked operational_enrollment_lifecycles, operational_calendar_corrector, validate_recurring_calendar_reservations and the cancellation, booking, gateway and times functions at review. Capture the writer and gateway definitions and grants before considering `supabase/pending/private-attendance-credits.sql`. Check their full bodies against the reviewed versions, since the upgrade checks only the fragments it replaces. The contact-period rehearsal substitutes authorization, availability and cron dependencies. The combined check in `check-cancellation-calendar.sh` uses the calendar and attendance tables, the ledger, the permission check, the lifecycle table, the reservation validator and the private booking functions. Both cancellation upgrade paths exercise revoked permissions after preview and booking from cancellation and absence. Identity data is fictional. The default mode substitutes teacher hours and admin duties and extracts selected dependencies from migrations.

The read-only production check found the earlier teacher availability predicate. The pupil availability and review prerequisites (202612070012 and 202612070013) were missing. Applying the calendar authorization and rolling recurrence migrations directly would fail their predecessor checks. Commit `ff134d62` deliberately grants calendar.correct to existing and future roles by default. The makeup gateway separately requires an owner or admin for staff bookings. Revoking the permission after preview must block confirmation.

### Test against the target function definitions

Use a private schema-only extract of these nine public functions from the pre-upgrade database. Export as plain SQL with one semicolon after each definition, for example with `psql -XAt`. Check that the file contains exactly these definitions and no data or client commands. Keep it outside the repository.

```sql
select pg_get_functiondef(oid) || ';'
from pg_proc where pronamespace='public'::regnamespace and proname in (
  'correct_operational_calendar_before_settings_gate','operational_calendar_gateway',
  'preview_operational_calendar_provision','provision_operational_calendar',
  'read_operational_calendar_series','validate_operational_admin',
  'validate_operational_reservations_before_admin','validate_operational_setup',
  'operational_onboarding_owner'
) order by proname;
```

Run `CALENDAR_SCHEMA_FUNCTIONS=/path/to/verified-functions.sql bash scripts/security/check-cancellation-calendar.sh`. This mode applies all migrations from 202612070010 through 202612070022 after the initial cancellation checks. It tests lifecycle creation, existing and new role grants, teacher hours, revocation and makeup booking on fictional records. The admin validator runs with no duties. The test does not cover event conflicts, real school data writes or the entire live correction workflow.

### Review the proposed services

Run `supabase/pending/headliner-private-service-review.sql` read-only. It returns suggestions by workspace revision, leaves mapped series alone and omits suggestions for ambiguous services, missing rooms, insufficient capacity or unsupported teaching assignments. The proposed two occupants are the student and instructor. No room or schedule changes are inferred. Recheck the revision and separately verify lifecycle evidence, availability and commitment dates before any adoption.

### Activation and recovery

Installing the attendance trigger would affect new attendance writes immediately, even with booking disabled. There is no backfill. Booking requires both ENABLE_PRIVATE_MAKEUPS and ENABLE_OPERATIONAL_CALENDAR_CORRECTIONS. The optional headliner-makeup-expiry.sql registers an hourly job paused. The booking checks enforce expiry independently.

- For a single private student, notice starts when staff record an excused absence. There is no verified earlier family notice time. No-shows use the late rule after the lesson starts.
- Correcting attendance can withdraw an available credit. Undoing that correction requires current eligibility and keeps the original expiry. Removing a booked or used entitlement requires staff review. A replacement marked present, excused or absent after its start spends the booking and never earns a second credit.
- The source lesson remains confirmed and the replacement is excluded from tuition. A roster entry must cover the original date. Shared lessons are outside this flow. A series change cannot cancel the source of an available, booked or used attendance credit.

For rollback suspend attendance and booking writes, pause the job and reconcile outstanding attendance-linked credits and bookings before restoring the captured functions and permissions. Remove the record_private_attendance_credit and retain_private_absence triggers before their functions. Preserve the linkage and ledger for audit. Do not resume booking against an older writer while attendance-linked credits remain unresolved.

### Historical lessons and calendar evidence

In the rehearsal with target definitions, apply `supabase/pending/private-makeup-hours.sql` after the attendance upgrade and the reviewed recurrence migration. Capture the attendance-aware writer before this step. The two private helpers use the reviewed recurrence definitions. Only the private booking hours loop excludes completed lessons. A lesson still in progress remains subject to the checks. The shared recurrence writer, calendar corrections, conflict checks and qualification rules remain unchanged. A later band-class wrapper changes the predecessor and requires a fresh review. Re-run the rehearsal after any validator change because these helpers use copies. For rollback, suspend bookings, restore the captured writer and grants, then drop the private reservation helper before the hours helper.

For subscription evidence, start with the current enrollment's subscription ID and verify the student against both enrollment and person records. Calendar source IDs can still reference an older subscription. Preserve the original provisioning evidence. An older ended subscription does not establish that its replacement ended. A subscription export without pause dates cannot establish an empty hold list. Use `operational_calendar_source_valid` to check identity separately. Never infer a subscription start from the first scheduled date.
