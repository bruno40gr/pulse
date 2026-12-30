# Contacts › ODE-120 · Family access

The signed-in entry point is `/parent-portal?tenant=<school UUID>`. It reuses the Beta header, dashboard, child filter and lesson rows. The Beta workspace remains fictional. The signed-in view displays the next confirmed lesson on each child card and upcoming calendar occurrences in their school’s local time. It does not infer future lessons from an enrollment plan.

The existing login must have an active personal membership directly bound to an account holder. Matching names, email addresses, staff privileges, secondary staff login links and the shared password do not grant family access. One holder may see children across their own linked accounts. No family, child or payer identifier is accepted as authorization. For shared lessons, the participant dates apply to the original class date even after a move.

## Release boundary

The portal defaults to off. The pending `supabase/pending/parent-portal.sql` function requires the operational calendar, roster, account holders and makeup ledger. Rehearse with `bash scripts/security/check-contact-periods.sh`. Verify a personal family login and denial after revocation in the target environment before activation. A production install and setting `ENABLE_PARENT_PORTAL=true` are separate release steps. Disable that flag to withdraw access.

Makeup controls depend on the existing `ENABLE_PRIVATE_MAKEUPS` and `ENABLE_OPERATIONAL_CALENDAR_CORRECTIONS` settings. The portal does not turn them on. The existing family booking flow checks access and policy again on confirmation. No new calendar or billing write path is included. Login provisioning, recurring lesson changes, invoices, payments and enrollment are outside this first release.

## Family-only access under review

The optional family-only path requires both `ENABLE_PARENT_PORTAL=true` and `ENABLE_PARENT_ACCESS=true`. Keep both off until sign-in, delivery and revocation are verified. The local rehearsal installs the current `parent-portal.sql` followed by `parent-access.sql` in a disposable database. These are pending definitions for a fresh installation.

1. A personally signed-in school owner or administrator posts `{ action: 'approve', account, holder }` to `/api/academy/parent-portal/access?tenant=<school UUID>`. Both IDs come from the school’s existing account holder record. The server reads the email from that record. Approval creates no Auth account or staff membership and sends nothing.
2. After an approved family sign-in, the browser posts an empty body to `/api/academy/parent-portal/claim?tenant=<school UUID>`. The API derives the login from the verified session. The database requires a confirmed email, a sign-in since approval and the current account holder link. It binds the grant to the exact Auth user. Staff logins and additional staff login links cannot claim this grant.
3. The schedule endpoint returns only the approved account’s children and lessons. A family-only grant is read-only. Staff endpoints and the separate makeup booking gateway remain unavailable to that login. Existing personal membership access is unchanged.
4. To revoke, use the same administrator endpoint with `action: 'revoke'`. Removing the holder or changing their email revokes the grant immediately for subsequent reads. Restoring the original contact information requires a new approval.

One email can have one active family-only grant per school in this version. Review ambiguous account assignments before approving. The family sign-in screen, staff control for issuing access, and delivery are not enabled by these endpoints.
