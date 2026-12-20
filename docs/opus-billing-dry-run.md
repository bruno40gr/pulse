# Opus1 billing dry run

This command checks an Invoices export and a Transactions export locally. It prints
counts only. It does not load environment credentials, modify the CSV files, call
Odeon, write payment records, or affect the attendance/subscriptions sync.

    node scripts/opus-billing-dry-run.cjs Invoices.csv Transactions.csv TENANT_ID

Exit 0 means the supplied reports parsed and the program raised no review issues.
Exit 2 indicates review issues or invalid input. Even with exit 0, opening
balances are blocked. The current verified success path is a matched positive
card payment. Other methods, in-flight payments and refunds are kept for review.
A failed attempt is never counted as a receipt. A blank invoice total stays
unknown and is flagged for review; it never becomes $0. An unmatched transaction may
mean the due-date and payment-date export windows differ; do not guess its invoice.

The reconciliation module joins the invoice UUID, preserves each distinct
transaction ID with tenant and source, and keeps original statuses and posted and
funded dates separately. An invoice total is not the amount remaining. No generic
manual cash records are generated. The normal console output excludes invoice,
student and payer IDs as well as card suffixes and contact information.

The `Surcharge` column is optional. A missing column or blank value is retained
as unknown, never as zero. A reported surcharge stays attached to its payment and
is reported separately from the customer payment amount; it never reduces the
invoice balance. At Headliner the card processing cost is absorbed, while another
school may choose to display it. A surcharge larger than the payment, or payments
greater than a known invoice total, is held for reconciliation. The summary
reports whether the column was present, how many values were reported or
unknown, and the reported total.

Tests cover the verified redacted $105 invoice with two distinct $52.50 card
payments. Before any production opening-balance migration, verify a partially
paid invoice against its authoritative remaining balance, identify the payers
on unpaid invoices, and reconcile unused monetary credits by payer. Validate
other payment methods and refunds before enabling them. Don't import the
unmatched PPL deposits or infer missing invoice lines.
