# Account data: read-only review

## Local implementation — December 17, 2026

The existing Contacts/account/family/subscription and funding read paths are
retained. No replacement UI or fictional financial fallback was added.

Opt-in review uses both environment variables, set **before starting Next.js**:

```sh
ACCOUNT_DATA_REVIEW_READ_ONLY=1 NEXT_PUBLIC_ACCOUNT_DATA_REVIEW_READ_ONLY=1 npm run dev -- --hostname 127.0.0.1 --port 3321
```

Use a fresh local process/build so the browser flag is compiled into its bundle.
This is an application review boundary, not database-level read-only credentials.
It must not be described as protection for unrelated scripts, other running
processes or a separately deployed app. Production defaults remain unchanged.

- Middleware rejects non-GET/HEAD requests before auth, public, import and webhook
  bypasses. API GETs are allowlisted to Contacts, family, billing and funding-case
  list routes; other features can fail to load in this restricted review.
- Shared server/admin/browser Supabase transports permit only table GET/HEAD,
  current-user lookup and auth public-key discovery on the configured Supabase
  origin. RPCs, storage and auth refresh/login changes are blocked. An expired
  session therefore needs separate handling; do not weaken this boundary to log in.
- Billing review returns its existing unavailable state without calling an
  unverified database function or exposing owner write capabilities.
- Existing permission and tenant checks still apply. This does not grant access.
- Do not use this mode to validate payment actions or claim all account workflows
  are operational. No actual-data browser review has been completed yet.

## Database evidence

The following explicit-tenant audit was executed using table GETs only:

```sh
node scripts/verify-account-data-readiness.mjs 00000000-0000-0000-0000-000000000001
```

Output contains counts/error codes/relationship counts, not names, contact
details, record IDs or credentials. Rows are paginated. No RPCs, SQL, migrations,
auth changes, writes or external messaging calls are made by this audit.

Result on December 17, 2026:

| Source | Records |
| --- | ---: |
| Accounts | 239 |
| People | 578 |
| Students | 309 |
| Account-holder links | 277 |
| Enrollments | 555 |
| Funding cases | 1 |
| Funding invoices | 0 |

Student account/person, account-holder account/person, enrollment student and
funding-case student references had zero missing/unmatched IDs in this tenant.
This proves referential coverage only, not business accuracy or subscription
status correctness. Enrollment counts are not current-subscription counts.

`contact_charges`, `contact_cash_receipts` and `contact_cash_allocations` each
returned `404 / PGRST205`: unavailable through the configured database API.
Do not interpret this as zero outstanding balance, or as permission to install
empty tables. The authoritative invoice/payment history still needs discovery
and reconciliation. Payer/method/arrangement connections remain unfinished.

Audit evidence: `/private/tmp/account-data-readiness-20261217.json`.

A separate GET of the database API's OpenAPI index exposed funding invoices,
payers/student-payers and subscription reconciliation tables, but no general
invoice/payment/charge ledger among matching table names. This is API visibility
evidence only, not proof that no financial source exists elsewhere. No functions
were invoked and the schema response was not written to disk.

Offline verification: 1,904 security tests passed, including 27 focused review,
readiness, billing and middleware checks. Full log:
`/private/tmp/account-data-review-security-final.log`.

## Remaining gates

Owner subsequently identified Opus1 Invoices and Transactions CSVs as the proposed
financial source. See `docs/opus-billing-import-contract.md` for the exact join,
source transaction identity, non-cash treatment and opening-balance gates. This
supersedes source discovery as an entirely unknown input, but does not establish
verified balances, file receipt or import readiness.

1. Review authenticated, populated account views in the restricted local process;
   verify startup/layout requests and disclose unavailable sections. No auth
   bypass or session fabrication.
2. Identify the authoritative invoice/payment source before connecting finances.
3. Verify representative account business relationships and balances, not only IDs.
4. Separately authorize any schema/import work or write-enabled rollout.

No production migration/write, push, merge or deployment is included.