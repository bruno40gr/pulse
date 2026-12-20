# Opus1 billing dry run

This command checks an Invoices export and a Transactions export locally. It prints
counts only. It does not load environment credentials, modify the CSV files, call
Odeon, write payment records, or affect the attendance/subscriptions sync.

    node scripts/opus-billing-dry-run.cjs Invoices.csv Transactions.csv TENANT_ID

Exit 0 means the supplied reports parsed and the program raised no review issues.
Exit 2 indicates review issues or invalid input. Even with exit 0, opening
balances are blocked. Positive Successful card, Cash and Check rows are counted separately.
Cash and Check are staff-recorded evidence only; neither physical receipt nor bank clearance is
verified. Pass known discrepancies to `reconcile` as `scope.disputedPaymentIds`
(a Set of transaction IDs for that tenant). The two-file CLI cannot see external
disputes. Cash or Check with card metadata is automatically flagged. Negative Cash
keeps its sign and stays on hold. Missing invoices block matching regardless of date.

The CLI holds refund candidates. After independent verification, the offline
module accepts `scope.verifiedRefunds` entries `{ tenant, originalId, reversalId }`
for this report only. A unique Refunded card original and a Successful negative
card entry must agree on invoice, payer, absolute amount and available card fields.
Conflicting or reused approvals fail closed. Preserve both signed rows and link
their source keys; neither enters receipt totals. Count separate replacement
payments normally. Partial refunds remain on hold.
A failed attempt is never counted as a receipt. Closed establishes zero remaining,
even when the original total is unknown. Count blank Closed totals separately;
never infer a payment or settlement method from status. Explicit zero stays zero.
Blank totals on other statuses still require review. An unmatched transaction may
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
