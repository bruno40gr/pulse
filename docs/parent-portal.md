# Contacts › ODE-120 · Family access

The signed-in entry point is `/parent-portal?tenant=<school UUID>`. It reuses the Beta header, dashboard, child filter and lesson rows. The Beta workspace remains fictional. The signed-in view displays the next confirmed lesson on each child card and upcoming calendar occurrences in their school’s local time. It does not infer future lessons from an enrollment plan.

The existing staff-linked route requires an active personal membership directly bound to an account holder. Matching names, email addresses, staff privileges, secondary staff login links and the shared password do not grant family access. One holder may see children across their own linked accounts. No family, child or payer identifier is accepted as authorization. For shared lessons, the participant dates apply to the original class date even after a move.

## Release boundary

The portal defaults to off. The pending `supabase/pending/parent-portal.sql` function requires the operational calendar, roster, account holders and makeup ledger. Rehearse with `bash scripts/security/check-contact-periods.sh`. Verify a personal family login and denial after revocation in the target environment before activation. A production install and setting `ENABLE_PARENT_PORTAL=true` are separate release steps. Disable that flag to withdraw access.

Makeup controls depend on the existing `ENABLE_PRIVATE_MAKEUPS` and `ENABLE_OPERATIONAL_CALENDAR_CORRECTIONS` settings. The portal does not turn them on. The existing family booking flow checks access and policy again on confirmation. No new calendar or billing write path is included. Recurring lesson changes, invoices, payments and enrollment are outside this first release.

## Family-only access under review

The optional family-only path requires both `ENABLE_PARENT_PORTAL=true` and `ENABLE_PARENT_ACCESS=true`. Keep both off until sign-in, delivery and revocation are verified. The local rehearsal installs the current `parent-portal.sql` followed by `parent-access.sql` in a disposable database. These are pending definitions for a fresh installation.

1. In Contacts, open a family and choose **Approve portal access** from a direct account holder’s menu. A personally signed-in owner or administrator with contact management access reviews the email and holds **Approve**. Approval creates no Auth account or staff membership and sends nothing. The row shows **Approved** until the first verified claim, then **Verified**.
2. On email verification the server calls `claim_parent_portal` with the verified Supabase identity before releasing any cookies. The separate claim endpoint remains for an existing personal session. The database requires a confirmed email, a sign-in since approval and the current account holder link. It binds the grant to the exact Auth user. Staff logins and additional staff login links cannot claim this grant.
3. The schedule endpoint returns only the approved account’s children and lessons. A family-only grant is read-only. Staff endpoints and the separate makeup booking gateway remain unavailable to that login. Existing personal membership access is unchanged.
4. Choose **Revoke portal access** on the same row and hold **Revoke**. Removing the holder or changing their email revokes the grant immediately for subsequent reads. Restoring the original contact information requires a new approval.

One email can have one active family-only grant per school in this version. Review ambiguous account assignments before approving. **Check email** means the address is missing, invalid or already in use. Linked accounts are managed on their own family records.

The Contacts family response includes portal status only for the selected account and eligible administrators. A failed status lookup leaves ordinary family controls available. The administrator endpoint `/api/academy/parent-portal/access?tenant=<school UUID>` accepts `{ action, account, holder, expected }`. For approval, `expected` must match the current normalized holder email. For revocation it must match the current grant ID. Reopen the family after a conflict to review the latest record.

## Email verification

The approved family sign-in method is an emailed one-time code. In addition to the two flags above, `ENABLE_PARENT_EMAIL_CODES=true` enables the form on the existing portal URL. With this flag off, existing sign-in behavior is unchanged.

- Before enabling, check Supabase Auth email confirmation, signup policy and mail delivery limits. The first approved request can create a Supabase Auth user. It creates no staff membership. Keep the school's existing signup restrictions in place and verify first-time sign-in with a controlled test account.
- Check **Confirm sign up** and **Magic link or OTP**. Both templates must include `{{ .Token }}` for new and returning users. Preserve existing staff and invitation flows when reviewing these shared templates. Use a code expiry of ten minutes or less. See [Supabase passwordless email](https://supabase.com/docs/guides/auth/auth-email-passwordless).
- The portal accepts requests only for the approved school and address. Each grant allows one request per minute and at most five verification attempts in ten minutes. The provider verifies and consumes the code. No code goes into a URL or school table. The initial response does not disclose whether the address has access.
- The portal session uses an HTTP-only cookie scoped to `/api/academy/parent-portal`. Signing out clears that session. A separate staff session remains independent. A denied or expired family session returns the parent to sign-in.
- Local checks use fictional records and a simulated mail provider. Before production, test first-time and returning delivery, invalid and expired codes, sign-out and revoked access with a controlled mailbox. No live delivery is part of the local test suite.
