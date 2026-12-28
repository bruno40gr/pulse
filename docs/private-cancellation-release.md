# Scheduling › ODE-35 · Private lesson cancellation

Calendar previews a single occurrence, then submits the approved change through the cancellation action. The HTTP route rejects a generic apply containing cancelled status. The trusted service still owns the underlying calendar gateway. Series termination and direct database calls are separate paths.

## Release boundary

The application merge does not install `supabase/pending/private-cancellation-credit.sql`. The read-only review found the ledger and policy reader in production, the older invoker function in staging, and no direct series read for the service role in either. Do not grant that access. Keep activation separate. Private booking also depends on the private makeup migrations, their calendar authorization prerequisites and feature flags.

Before installation, compare the target function definition, owner, grants and roster schema with the reviewed originals. Preserve the prior definition and grants. The migration rejects conflicting overloads and existing definer functions. The original smoke test substitutes the underlying correction writer. The additional calendar rehearsal runs the repository's original correction, preview, fingerprint and gateway migrations on synthetic school data. The installed calendar has later changes, including the settings gate. Review these differences before installation. The staging gateway grants execute to the authenticated role, while the production gateway does not. Review the staging permissions separately. Review privileged service callers, shared lessons and reversal handling before enabling. A reversal can delete and recreate every occurrence in a series. The new guard refuses to reinsert an active credited lesson. A deferred constraint permits the unchanged cancelled row to be rebuilt, and rejects a missing credited source at commit. Resolving an existing credit before reversing a cancellation still needs a separate workflow. No automatic missed-attendance credit is added.

## Evidence and recovery

Run `bash scripts/security/check-cancellation-calendar.sh` for real preview and apply, stale approval, revoked membership, audit, replay, reversal and simultaneous cancellation attempts. Run `bash scripts/security/check-private-cancellation.sh` for missing and invoker paths. Run `bash scripts/security/check-contact-periods.sh` for separate booking, expiry, cancellation and invoice checks. These fixtures do not prove a live end-to-end workflow.

For an application rollback restore the previous verified deployment. Before rolling back a separately approved installation, suspend cancellation writes and review all credits issued since installation. Preserve the ledger and audit trail. Remove both `retain_credited_lesson` and `guard_credited_lesson` triggers before removing their helper. Restore the captured implementation and permissions or remove the new signature if absent before installation. Never replay a cancellation to repair credit history.
