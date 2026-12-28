# Headliner reviewed draft scheduler

Apply these files only in an approved environment with the Odeon cycle bundle installed. The first migration creates an empty queue and two private functions. The second registers a paused pg_cron job. No migration starts processing.

1. Apply supabase/pending/scheduled-drafts.sql.
2. Apply supabase/pending/headliner-draft-job.sql as the intended job owner with pg_cron available.
3. Check that headliner-reviewed-drafts is inactive in cron.job. Enable it only after confirming the intended processing window and the first reviewed batch.

Use public.preview_contact_cycle_draft for a verified period. After review, pass the exact JSON, an owner actor, a unique invoice UUID, the separately agreed due date and a prior-coverage reconciliation reference to public.queue_contact_draft. The caller is a trusted database operator. The queue never infers renewal, due date or authorization from enrollment data. The reviewed period carries the issue date, including any exception to January 1. No schoolwide fallback overrides that date.

When enabled the job checks up to 100 pending periods every 15 minutes. Review rows with state='review' and cron.job_run_details for failures. A missed date or time zone change requires manual review. A rejected draft stores a SQLSTATE in reason. A trusted operator can cancel a pending row by setting state='cancelled' and handled_at=now() together. Corrections require operator review. No automatic requeue. Repeated runs skip completed rows. The worker never issues or sends invoices, takes payment or creates subsequent periods.

Run bash scripts/security/check-scheduled-drafts.sh from the billing/native-cycle-simulation branch with Docker, Node and TypeScript available. The test uses disposable PostgreSQL with the repository fixture, a simulated clock and stubbed pg_cron registration. No live job execution is tested.

## ODE-14 verification

The scheduler and its paused job are already installed on Headliner. Do not replay either script there. The separate pending manual payment SQL is for isolated rehearsal only. It restores the existing record command for an active owner. Receipt IDs must survive retries, including after an unknown response. Manual receipts now require a verified payer on the account. Issuance checks recorded acceptance against the published terms. Neither authorizes a debit.

Run `bash scripts/security/check-manual-payments.sh` with Docker. It creates an isolated $25 workbook invoice and verifies draft rejection, a $10 receipt, changed and identical retries, and two concurrent attempts to settle the last $15. No payment provider participates.

Keep live writes off until payer authority and family terms are verified, previously billed items and balances are reconciled, and duplicate draft links and unpaid void and reissue are verified. A live transaction requires separate approval.

## Tuition corrections in isolation

Run `bash scripts/security/check-contact-cycle-install.sh`. The disposable database applies the pending manual receipts and tuition corrections after the cycle bundle. The scheduled worker remains separate.

Creating another tuition draft for the same period fails before it changes the account. Exact retries return the existing draft. For conflicts predating this guard, the account response includes `tuitionConflicts` on affected drafts. Each entry identifies a zero-based line, another invoice ID and whether that invoice is a draft. Drafts warn. An issued claim blocks issuance even after payment. Manual products with equal names and prices have independent identities.

A trusted database operator can rehearse `void_contact_tuition(tenant, account, owner, invoice, reason)` for an issued tuition invoice with no allocation or credit. The function stores the original invoice and coverage in immutable history, removes the invoice from active balances and releases those dates in one transaction. The same owner and reason can retry. The original ID stays retired.

For reissue, use `create_contact_tuition` with a fresh invoice ID, the original verified periods and a reviewed due date. Start as a draft. The original cycle terms and scheduled issue date are checked again at issuance. No customer communication or payment is triggered by the rehearsal.

## January 2027 cutover findings

The two December 28 approval batches cover 113 January periods across 98 accounts.
Headliner treats these returning families as grandfathered for planning. The
read-only cutover report counts that cohort separately from verified acceptances.
No acceptance, signature timestamp or payment permission is created. Issuance
still checks the account holder's acceptance.

The December 21 snapshot balances reconcile to invoice detail for all 98 accounts.
The one open $36 item was an à la carte voice lesson due December 23 with no
subscription link. Keep it in historical reporting only. Its later settlement
is unknown. No balance was posted or written off.

Headliner terms version 2026-08-11 requires notice before the next billing date
for subscription cancellation. With at least 24 hours' notice, a missed lesson
can be rescheduled within 30 days. The scheduler checks the recorded enrollment
end date again when processing a queued period. The one-time booking preview
has separate waiver and refund settings. Do not apply those settings to monthly
tuition or infer cash credits from makeup eligibility.
