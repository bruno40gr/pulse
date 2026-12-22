# Opus1 billing import contract

## Superseding owner clarification

The read-only importer is already implemented and tested against real exports in
local branch `work/opus-billing-dry-run`, commit `dbbad6be`. Its reference is
`docs/opus-billing-dry-run.md` in that commit, inspected with `git show` without
switching branches. Do not rebuild or wire up the importer in this UI branch.

That reference establishes the redacted $105 example as two distinct $52.50 card
payments. The earlier unresolved-input notes below are historical, not a request
for the owner to resupply headers or the split. Current UI/backend scaffolding
uses normalized fictional fixtures only; it neither parses CSVs nor consumes the
dry-run output. See `docs/billing-source-ui-scaffolding.md`.

## Owner clarification — surcharges — 19 December 2026

Surcharges belong to their payment and are processing expenses, not customer
balances. Preserve a reported surcharge on the payment for reconciliation.
Only an explicit customer charge appears as an ordinary invoice line item.
Never add the imported surcharge to the invoice amount, paid total, remaining
balance, cash allocation or account outstanding.

The importer must accept a transaction export with no `Surcharge` column. A
missing column or blank value is unknown, never zero. Headliner absorbs the card
processing cost, so a customer owing $180 pays $180 and the school records the
processing cost separately. Never infer a billable line from this expense.
The source policy is therefore not inferred from the presence of the column.

A surcharge larger than the payment, a negative surcharge, or successful
payments exceeding a known invoice total must be held for reconciliation before
any balance import. Missing invoice totals, unpaid-invoice payer ownership and
unused credits remain opening-balance gates.

## Owner-supplied requirements — December 17, 2026

Two source CSVs are available from Opus1: Invoices and Transactions. This is a
source contract, not evidence of receiving files or executing an import.

### Identity and join

- Join `Invoices.Invoice` to `Transactions.Invoice Id`.
- Use `Transactions.Id` as the source transaction key. Do not deduplicate by
  invoice, payer, date or amount: an invoice can have multiple payment attempts
  and split payments.
- Any future persisted source key must also be scoped to the tenant and source
  system. Reconciliation must not merge records across schools.
- Preserve payer ID, payment type, status, amount, posted date and funded date.
  Posted and funded dates are distinct; do not substitute one for the other.
- Preserve source IDs as identifiers; do not resolve payer ownership from names
  or assume that the student is the payer.

### Attempts, receipts and payment methods

- Failed attempts must not create receipts or reduce an invoice balance.
- Do not import card, ACH or PPL transactions as cash.
- Preserve the source payment type; do not guess what PPL expands to or how it
  settles. Exact status/type values and successful-payment qualification need a
  redacted header/value contract before implementation.
- Do not route these exports into `contact_cash_receipts` or
  `contact_cash_allocations` as a generic payment-import shortcut.
- Unknown statuses/types, duplicate source keys and unmatched invoice joins need
  explicit reconciliation; they must not silently become successful payments.

### Invoice coverage and limits

The invoice export supplies invoice IDs, student IDs, status, due/closed dates,
total, tax and discounts. It does **not** establish:

- Itemized charges. Do not invent line items from an invoice total.
- Remaining balance. Do not label the total as outstanding or infer a balance
  solely from status or a closed date.
- Payer ownership for unpaid invoices, which may have no transaction row.
- Unused payer credits or their allocation.

Do not assume whether tax/discounts are already included in total. Preserve the
source fields until their arithmetic semantics are verified.

### Opening-balance gates

Opening balances remain blocked until all three are verified:

1. A partially paid invoice, including the relevant split payments/attempts and
   the authoritative remaining amount.
2. Payer ownership for unpaid invoices.
3. Unused payer credits, including whether/how they affect invoice balances.

A successful CSV parse or invoice/transaction join does not satisfy these gates.

For Headliner's December 19, 2026 snapshot, the owner confirmed that only
lesson makeup credits are used. This resolves item 3 for Headliner: $0.00 in
monetary credits to apply. Keep makeup credits separate. This confirmation
does not authorize imports or establish a default for other schools.

### Build fixture and unresolved inputs

Use the owner's **$105 split-payment example**, without customer details. Its
exact transaction breakdown is not present in this chat or the scoped repository
search. Do not substitute an invented split or copy live customer records.

Before building the CSV parser/tests, obtain the redacted example and exact CSV
headers plus relevant status/payment-type values. Only these literal column
names are currently established: `Invoice`, `Invoice Id`, and `Id`. Other field
names, date formats, amount units and quoting conventions are not yet verified.

Implementation should start with a pure, offline parse/normalize/join layer and
dry-run validation. It must not wire into the existing automatic operational
import path, write production records or enable opening balances by default.

No CSV files were received, imported, uploaded or sent to another agent in this
step. No schema changes, database requests or customer-data access were performed.