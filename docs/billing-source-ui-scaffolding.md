# Billing source display scaffolding

## Current: contact Billing tab and four-section workspace

The contact Billing tab opens Overview directly. Subscription cards stay in the
contact profile. Overview shows Account balance and Recent activity. Invoices
and Transactions retain their payment and invoice workflows. Billing arrangements
uses the shared lesson summary and table, with price and payer details where known.
Funding programs shows only linked students, programs, recorded coverage and
case status. A cap is not a payment or a family debt. No subscription-level
funding link is inferred. Full case work stays in the funding workspace.
These decisions supersede the older layouts and navigation below.

## Historical Overview simplification

Owner-directed Overview now uses a 60/40 split: existing SubscriptionCard
components grouped by student on the left; Account balance and one Recent
activity list on the right. Mobile stacks subscriptions above the balance/activity.
Price, billing frequency, payer and method are shown when supplied by an explicit
subscription arrangement. The fictional adapter supplies its known recurring
price; no historical invoice or next-invoice amount is treated as current price.
Confirmed `nextPayment` values are supported separately from `nextInvoice`; the
current review has no confirmed scheduled payment and shows Unavailable.

Recent activity merges dated issued invoices/charges and eligible receipts,
newest first, capped at three. Receipt allocations are grouped by receipt ID in
the filtered account/student scope. Undated invoices and failed attempts remain
in detailed tabs, without invented event dates or successful-payment claims.
Removed separate Recent invoices/Recent payments cards and per-student balance
breakdowns. Existing student filter, payment modal and all detailed tabs remain.

Verification: 1,921 security tests and 36 focused tests pass. Browser assertions
at 1440/390 check column proportions/stacking, student grouping/filtering,
financial metadata, three activity entries and payment updates, followed by the
cash/cheque/bank, persistence and draft/issue regression flows. Desktop/mobile
Overview screenshots were inspected. Local review remains on port 3320;
no production writes, migrations, commits, pushes or deployment. Evidence:
`/private/tmp/billing-overview-{browser,security,focused}.log` and
`/private/tmp/billing-reconcile-{1440,390}-simplified-overview.png`.

## Current: reconcile owner-refined payment flow from 98d85956

Fetched `origin/billing/contact-actions` and verified its tip is
`98d859560510b25d7f1d7f9ccc7ed6faaf22aabc`. Reconciled source changes into the
dirty integration working tree without a merge commit or replacing unrelated
contact/profile behavior. This supersedes the earlier cash-button placement pass
below: Invoices has only Create invoice in its toolbar; Record payment is inside
the selected outstanding invoice. Overview has a small secondary outlined header
action, Transactions its upper-right action, and the contact card a small shortcut.

Incoming `BillingViews.tsx`, `Billing.module.css` and `RecordPayment.tsx` own the
full-screen reference experience. Existing shared Modal/header/body/footer,
Button, Input, Select, Tabs, Badge, SubscriptionCard and ResponsiveDataTable are
reused. Incoming method segments and invoice rows retain the source ButtonBase
composition and token styling; no parallel primitives were created. The incoming
selected-row accent and mobile list/detail navigation are retained deliberately
as the owner's requested reference, superseding this session's neutral row.

Preserved source unknown balances/totals, eligible-receipt filtering, failed
transaction visibility, source ownership/line-item unknowns, Funding navigation,
arrangement editing, ended subscription/teacher navigation, scoped editor drafts,
browser-storage persistence, production read-only boundaries and default-off
write gate. Fictional review now persists Cash/Cheque/Bank transfer receipts with
payer name, date, reference and exact partial allocations. Explicit invoice entry
takes precedence over a previously cancelled account-wide payment target.

Incoming validated manual-payment route action was reconciled behind existing
write gates; it never falls back to the legacy RPC for manual receipts. The
incoming migration was neither copied nor executed, and SQL files are unchanged.
Operational use still requires separately approved schema readiness and writes.
Payer names remain the incoming display contract, not newly established identity
links. Browser storage is still not a transactional backend.

Verification: 1,919 full security tests; 34 focused billing/read-only tests;
TypeScript, scoped ESLint and diff checks passed. Browser flows at 1440/390 cover
contact shortcut, invoice-context modal, three methods, partial amounts,
metadata/reload and draft/issue. Read-only source split/partial/unknown/failure
checks passed at both widths. Overview, invoice details and modal screenshots
were visually inspected at both widths; Transactions retains incoming mobile
internal horizontal table scrolling. No owner acceptance or production release
is implied. Logs: `/private/tmp/billing-incoming-{browser,source-browser}.log`,
`/private/tmp/billing-incoming-security-final.log`; reference backup and prior
dirty files: `/private/tmp/billing-incoming-98d85956/`.

Review remains `http://127.0.0.1:3320/billing-reconcile-review?persist`, using only
fictional intercepted requests. No production writes, migrations or deployment.

## Isolated save/reload follow-up

`lib/academy/contact-billing-review-store.ts` adds explicitly injected,
tenant/account-keyed browser storage for the existing fictional editable review.
It is not an isolated database backend, production persistence, or a live API
connection. Saved records survive store recreation; unfinished form drafts do not
survive a full reload. Storage failures and incompatible records fail rather than
silently replacing saved history. Multi-tab transactional guarantees are absent.

The review reducer rejects read-only changes, unknown invoice/student targets,
unverified cash balances and conflicting invoice/payment retry contents. It
reuses existing invoice, arrangement and cash workflows without changing UI.

Coverage audit so far:

| Job | Existing coverage | Remaining connection/evidence |
| --- | --- | --- |
| Invoices, draft/issue, partial cash | Shared Contacts workspace and local review reducer | Isolated database round trip; owner acceptance |
| Subscription payer/method | Existing arrangement table/editor and ownership check | Operational persistence and authorization coverage |
| Payment attempts and allocations | Existing `academy-payment-ledger.ts`; source receipt filtering | Map existing ledger to operational account scope; provider remains off |
| Funding/splits | Existing nested Funding experience | Audit persisted responsibility and allocation coverage |
| Expected billing | Existing `academy-billing.ts` schedule/pricing contracts | Audit projection wiring; do not equate projections with receipts |
| Credits/refunds | Invoice credit field; existing payment-refund allocation contract | Audit unused credits, persistence and balance reconciliation |

New regression coverage exercises store recreation for saved drafts, issued
invoices, cash receipts and arrangement methods; tenant/account separation;
stale reads, conflicting retries, read-only data and failed/corrupt storage.
This does not establish backend readiness, visual parity, release or acceptance.

Verification for this follow-up: 1,913/1,913 full security tests; 28/28 focused
billing/read-only tests; TypeScript, scoped ESLint and `git diff --check` passed.
The isolated browser harness passed create draft → reload → issue → record
fictional cash → reload at 1440 and 390 pixels, with no viewport overflow.
Arrangement save/reload was checked at the store level, not in the browser.
Screenshots were captured, not visually reviewed in this follow-up; the earlier
selected-row styling complaint and owner visual acceptance remain outstanding.
Browser script: `/private/tmp/billing-persistence-browser.cjs`; screenshots:
`/private/tmp/billing-reconcile-{1440,390}-persistent-review.png`.

## Scope

### Owner follow-up: payment UI first

Owner asked to finish the UI experience before further backend connections after
finding that “Pay now” was the only cash-entry action. This pass removes that
misleading label, exposes Record cash payment in Overview, Invoices and
Transactions, and retains section navigation and the student selector while the
cash form is open. Cash previews show the payment scope and earliest-due invoice
allocations using shared table controls. The preview and fictional reducer share
the allocation function; no operational RPC or collection capability changed.
The allocation table fits mobile without hiding payment amounts horizontally.

This is a payment-recording UI improvement, not completion of the whole future
billing experience. Card/ACH collection, unused credit/overpayments, payer identity
on cash receipts, invoice-specific payment selection, and full funding/forecast
coverage remain unresolved. No disconnected action pretends to collect money.
The existing overpayment limit remains unchanged; no policy was inferred from
the owner's attempt to enter $310 against $180 outstanding.

TypeScript, scoped lint, diff checks and 1,915/1,915 security tests passed;
30/30 focused billing/read-only tests passed. Browser flow and visual evidence
are tracked in `/private/tmp/billing-ui-browser.log`,
`/private/tmp/billing-ui-source-browser.log` and
`/private/tmp/billing-reconcile-{1440,390}-cash-allocation.png`.
Owner acceptance, production connection and release remain outstanding.
Final browser runs passed at 1440 and 390 pixels for draft/issue/reload, cash
validation/allocation/save/reload, cash entry from Invoices/Transactions and
cancel. Read-only source split/partial/unknown/failed-attempt checks also passed
at both widths. Final cash-allocation and invoice screenshots were visually
inspected at both widths: allocation amounts fit without horizontal scrolling;
invoice list retains its existing internal mobile scroll and neutral active row.
This is visual evidence, not owner acceptance or full billing UI completeness.

Local implementation on `integration/contact-ui-billing-20261217`. The existing
shared Billing workspace, table, invoice preview, navigation and editing
compositions are retained. This is not a replacement UI or a live-data rollout.

Importer reference: local `work/opus-billing-dry-run`, commit `ec234b5f`,
`docs/opus-billing-dry-run.md`. Read via `git show`; no checkout, cherry-pick or
importer duplication. That importer now accepts the real 30-column transaction
export without a `Surcharge` column, preserves reported surcharges separately,
and flags surcharge/overpayment discrepancies. This branch does not wire the
importer into the UI or claim a live import.

## Reviewed snapshot path — December 20, 2026 (local only)

The ordinary display adapter below remains unverified. The separate reviewed
path uses `read_opus_billing` and `reviewedSourceBilling`. Both server settings
`OPUS_BILLING_READ_TENANT` and `OPUS_BILLING_READ_AS_OF` are unset by default.
Either setting disables native writes across the instance. Only the selected
tenant and exact snapshot date can read; other tenants and incomplete settings
return unavailable. Use only in a dedicated review environment. Existing
account-data review mode still blocks all billing RPCs. No UI changes.

The migration stores dated USD snapshots with source provenance, separately
evidenced payer mappings, full tenant/date-scoped invoice and transaction keys,
and private holds. Repeated keys fail; no loader or upsert is installed. A future
loader must compare exact replays, reject conflicts, validate full source IDs,
and publish complete reviewed snapshots atomically. No browser or service-role
table grants. The service role can call the scoped read function. The server
checks membership and access before calling it. Keep opening balances blocked.

Remaining cents are explicit for every published invoice. Unknown debt blocks
publication. Matched recorded cash/check amounts reconcile applied amounts
without becoming card receipts, proof of clearance or native ledger entries.
Reviewed matched cash/check entries show Recorded in transaction status and
Cash or Check in recent activity. Unmatched successes remain Unverified. Cash reversals retain a negative sign and no
claim of payout. Hold unverified card refunds and unsupported history separately.
Do not activate against a partial history or present a stale snapshot as current.

Rollback-only SQL coverage: `scripts/security/opus-billing-snapshot.sql`.
December 19 open-only rehearsal used anonymous replacement identifiers for
39 invoices and four transactions; ten payer totals matched $4,543. This does
not verify real account provisioning or establish complete historical coverage.
Fresh production schema rehearsal, mapping approval, current balance verification
and separate migration/import approval remain required.

### Repeat-load rehearsal — December 20, 2026

Run `scripts/security/opus-billing-replay.sql` through psql only in the
network-isolated disposable database after the snapshot migration. The temporary
function compares all five staged tables with one tenant/date, using both set
differences including duplicates. An exact repeat skips inserts. A changed or
partial repeat fails. A first load checks every account through the read function
before returning. The surrounding test always rolls back. No installed loader,
application permissions, automatic imports or production connection are added.

The two-account fixture covers a partial card payment, failed attempt, account-only
prospect, and held transaction. A second synthetic fixture exercises volume and
unknown totals with deliberately repeated references and failed attempts only.
The checks assume independently reviewed input; counts alone cannot detect an
omitted record if its manifest also omits it. A real load still requires an
independent inventory and evidence for every published account and exception.

Offline full-ID joins using October Original once: 1,739 Closed and 585 Voided
invoices have no transaction payer ID. Six Closed invoices have two distinct
transaction payer IDs. Neither one nor multiple transaction payers prove invoice
ownership. The separate verified file supplies the payer IDs for all 39 Open
invoices, including 36 with no transaction payer. Obtain invoice-level ownership
and verified account mappings before presenting complete history.

### December 21, 2026 (Pacific) — production account and release boundary

The approved account-only prospect was provisioned in Headliner. A separate
read verified one primary self-holder, the same contacted inquiry, unchanged
CRM contact and 34 events, and the same open reminder linked to the person.
People/accounts/holders increased by one each; students (310) and enrollments
(559) were unchanged. No account invitation, balance or source crosswalk was
created. Do not provision again. The 4000 cents remain source evidence only.

The December 19 open report reconciled 483900 original cents less 29600
applied to 454300 remaining across 39 invoices and ten payers. Nine provisional
account matches cover 11 invoiced clients. The later production Opus batches
cover attendance and subscriptions only. Before activation obtain current
invoice-level balances, payment changes, credit treatment and reviewed account
mappings. Resolve historical coverage above, including 235 closed invoices
with blank totals and two transaction references outside the inventory.
Do not publish the open-only file or substitute a subscription for ownership.

**Schema-only recovery drill.** The December 21 schema dump restored with
platform errors (extensions, realtime, roles and privileges). With stop-on-error
enabled after restore, migration `202612200001` installed independently. All
five tables had RLS and no direct privileges for anon, authenticated or
service_role. Only service_role among those roles could execute the reader.
The native charge and cash migrations are unnecessary for this isolated step.
No production schema change or read activation was performed in this drill.

For a separately approved reversal of that exact empty migration, first keep
source reads disabled. In one transaction acquire ACCESS EXCLUSIVE NOWAIT on
all five snapshot tables and abort if any contains rows. Drop the scoped
`public.read_opus_billing(uuid,uuid,date)` function, then the five public
`opus_billing_` tables (transactions, invoices, holds, payers, snapshots), then
`public.opus_student_scope` and `public.opus_account_scope`. Never use CASCADE.
Stop on drift, dependencies or data; a populated snapshot needs a separate
recovery review. The empty rollback and reinstall succeeded in disposable
Docker. With all three billing migrations installed, contact billing, snapshot
and replay SQL checks completed with rollback. No production loader is installed.

## Original display and backend contract

- `lib/contact-billing-source.ts` accepts an explicitly tenant/account-scoped
  normalized snapshot. It is a pure display boundary, not a CSV parser or an
  importer-output adapter. No route currently supplies live source snapshots.
- It rejects duplicate invoice/transaction IDs, unmatched transaction invoice
  links, invalid minor units, and receipt/payment-total discrepancies. Only
  explicitly eligible positive Successful Credit Card records with a payer ID
  can enter its receipt presentation. Other attempts remain transaction history.
- Source records always have unverified balances, with all edit/write capabilities
  disabled. An invoice total minus recorded receipts is not asserted to be owed.
- Optional per-charge verification metadata and account-level verification allow
  existing native/simulated records to retain established arithmetic, while source
  snapshots default to unknown. Mixed verified/unverified totals stay unavailable;
  an empty source snapshot also stays unavailable, not zero.
- The existing overview and invoice preview render unverified balances as
  **Unavailable**. Missing invoice totals also render Unavailable. Source statuses
  are retained rather than classifying an unknown balance as Paid or Overdue.
- Missing source invoice lines are unavailable, not fabricated quantity-one items.
  Missing payer ownership is unavailable, not the account name. Payer ID, payment
  type, source status, posted date and funded date remain in the transaction
  contract; Transactions displays source status beside its existing metadata.
- `BillingTransaction.surchargeCents` is optional: a number is a reported
  processing fee, `null` is unknown/not reported, and a missing field means the
  source did not provide one. It remains attached to the payment but is never
  added to the amount applied, invoice total, paid total, remaining balance,
  cash allocation or outstanding. Keep processing expenses and missing values
  out of customer billing. Only explicit customer charges appear as invoice
  lines. Payment history and Transactions show the applied amount alone.
- Failed attempts do not enter invoice payment history or recorded paid totals.
  Transactions retains failed attempts. Card payments are never relabeled cash.
- Operational POST create/issue/cash actions require explicit server environment
  `CONTACT_BILLING_WRITES_ENABLED=1`; absent that opt-in, even owners get 403 before
  a database call and GET exposes `canWrite: false`. This task does not set it.
  Payment-provider collection and live imports are not connected.

## Fictional fixtures and checks

`lib/academy/contact-billing-source-review.ts` supplies:

1. $105 total with two distinct $52.50 successful card payments; balance unavailable.
2. Separate fictional partial-payment case: $105 total, one successful $52.50 card
   payment and a failed $52.50 attempt; balance unavailable. This is not evidence
   that an authoritative partially paid Opus invoice has been verified.
3. Unknown invoice total, unpaid payer ownership unknown; balance unavailable.

Isolated review URL: `http://127.0.0.1:3320/billing-reconcile-review?source`.
Harness is outside the repository at
`/private/tmp/breadcrumb-review/app/billing-reconcile-review/page.tsx`. It intercepts
requests locally, uses existing fictional seed contact identity and rejects source
writes. It does not use production credentials, customer exports or external APIs.

Browser assertions at 1440 and 390 pixels: overview unknown values/no Pay now;
split receipt identities/amounts; partial payment excludes failure; unknown invoice
total; failed status retained in Transactions; no cash mislabeling; no viewport
overflow. Screenshots inspected separately: desktop partial and mobile split.
Mobile retains the existing internally scrolling invoice list and stacked document;
no desktop/mobile parity redesign is implied.

Browser script: `/private/tmp/billing-source-browser.cjs`.
Screenshots: `/private/tmp/billing-reconcile-{1440,390}-source-{split,partial,transactions}.png`.

Verification: full security suite passed 1,908/1,908 before the final additional
owner-write-default regression; final focused billing run passed 18/18, including
that regression. TypeScript, scoped lint and `git diff --check` passed after the
final code/test changes. Full log: `/private/tmp/billing-source-security.log`.

Opening balances, unpaid payer ownership and unused payer credits remain unverified.
Opus1 remains authoritative. No production writes, migrations, charges, collection,
live imports, push, merge or deployment. Owner acceptance remains outstanding.
### Release 2 — limited read-only exception
Owner approved the partial December 21 2026 20:46 PST snapshot with January evidence. Only the reviewed tenant's 242 uniquely linked payers across 231 accounts qualify. All views label account history partial; missing snapshots are unavailable. Through December: 38 open / $4,503; January: 2 / $264. No native balances, stored credit inference or collection. Importer ac8fa360: 3,193 invoices, 3,304 attempts, 195 unknown totals. Keep 69 payers private. Both migrations (202612200001 and 202612220001) already applied. Do not replay DDL. Verify scoped reader before setting OPUS_BILLING_READ_TENANT and OPUS_BILLING_READ_AS_OF; leave CONTACT_BILLING_WRITES_ENABLED unset. On regression restore the previous production deployment e67eacb0 and remove both read variables before further builds. Preserve snapshots for separately approved recovery.
