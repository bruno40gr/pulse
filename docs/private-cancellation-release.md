# Scheduling › ODE-35 · Private lesson cancellation

Calendar previews a single occurrence, then submits the approved change through the cancellation action. The HTTP route rejects a generic apply containing cancelled status. The trusted service still owns the underlying calendar gateway. Series termination and direct database calls are separate paths.

## Release boundary

The application merge does not install `supabase/pending/private-cancellation-credit.sql`. The read-only review found the ledger and policy reader in production, the older invoker function in staging, and no direct series read for the service role in either. Do not grant that access. Keep activation separate. Private booking also depends on the private makeup migrations, their calendar authorization prerequisites and feature flags.

Before installation, compare the target function definition, owner, grants and roster schema with the reviewed originals. Preserve the prior definition and grants. The migration rejects conflicting overloads and existing definer functions. Rehearse against a complete calendar copy with synthetic records, including the real preview, fingerprint, membership and locking paths. The isolated fixture substitutes the underlying correction writer. Review privileged service callers, shared lessons and reversal handling before enabling. Reinstating a credited source is blocked pending explicit credit resolution. No automatic missed-attendance credit is added.

## Evidence and recovery

Run `bash scripts/security/check-private-cancellation.sh` for missing and invoker paths. Run `bash scripts/security/check-contact-periods.sh` for separate booking, expiry, cancellation and invoice checks. The two fixtures do not prove a live end-to-end workflow.

For an application rollback restore the previous verified deployment. Before rolling back a separately approved installation, suspend cancellation writes and review all credits issued since installation. Preserve the ledger and audit trail. Remove the guard trigger before removing its helper. Restore the captured implementation and permissions or remove the new signature if absent before installation. Never replay a cancellation to repair credit history.
