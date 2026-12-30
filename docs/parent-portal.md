# Contacts › ODE-120 · Parent Portal

Families enter at `/parent-portal?tenant=<school UUID>`. Account creation or enrollment establishes eligibility through the direct holder record. The family verifies its address by email. There is no staff approval or invitation. The earlier two-tab schedule and approval instructions are superseded.

The main app owns `components/parent-portal/ParentPortal.tsx`. The signed-in route passes scoped records to that composition. Beta passes fictional data and its simulation commands to the same component. Keep Beta until the chosen workflows have moved and their real behavior has been verified.

## Family review

- Home shows upcoming lessons, the children, balance and available private makeup credits. Child summaries pair verified subscription rates, billing frequency and dates with the next lesson by enrollment ID. Agreements remain visible even without an upcoming lesson.
- Lessons keeps the student filter, list, calendar and lesson details. The private makeup calendar checks eligibility, hours, availability and current account access again on confirmation. Verified family sessions can cancel one future private lesson under the school’s policy. Moves retain the teacher, room, duration and billing period and require a verified enrollment lifecycle. Shared lessons and series changes stay with staff.
- Notes shows explicitly family-shared student notes. The email session can add notes and edit its own contributions. Internal and unclassified historical notes stay private. The staff-linked path is read-only for notes.
- Billing shows issued Odeon invoices with a matching recorded invoice or service recipient and accounts for applied cash. Invoices without recipient evidence are withheld and the total is unavailable. The owner selects a verified recipient when creating an invoice or issuing an unaddressed tuition draft. Earlier invoices with missing recipients remain withheld. Payment methods, collection and refunds remain separate.
- Account shows the holder and dependent contact details. Email-verified holders can edit their own names, phone and birthday. They can add a child as a prospect and edit a minor with a primary Child link to this household alone. Login email, adult and shared profiles, and removing a primary family link remain outside self-service.

## Release boundary

The changes are local. Rehearse with `bash scripts/security/check-contact-periods.sh` against fictional PostgreSQL records. The pending SQL files require the native contact billing, calendar, roster and makeup tables. The invoice recipient column requires the pending manual payments SQL. For a fresh installation, review `supabase/pending/parent-portal.sql` then `parent-access.sql` and `parent-lessons.sql` before using the projection. The optional `parent-makeups.sql` upgrades the existing gateway after the private makeup migrations. Do not replay fresh-install scripts over existing tables. No production installation is implied.

`ENABLE_PARENT_PORTAL` controls the portal. Email login requires `ENABLE_PARENT_ACCESS` and `ENABLE_PARENT_EMAIL_CODES` as well. Booking also requires `ENABLE_PRIVATE_MAKEUPS` and `ENABLE_OPERATIONAL_CALENDAR_CORRECTIONS`. All features remain behind their existing flags.

The first code request resolves one direct school account and holder using their saved email. An ambiguous address, a staff login or a contact without a holder link cannot start family-only access. A verified claim binds the Auth identity. Changing the email or removing the link ends access. The existing personal membership route remains separate. Test real delivery and account creation through enrollment with a controlled family before activation.

## Email verification

The approved family sign-in method is an emailed one-time code. In addition to the two flags above, `ENABLE_PARENT_EMAIL_CODES=true` enables the form on the existing portal URL. With this flag off, existing sign-in behavior is unchanged.

- Before enabling, check Supabase Auth email confirmation, signup policy and mail delivery limits. The first eligible request can create a Supabase Auth user. It creates no staff membership. Keep the school's existing signup restrictions in place and verify first-time sign-in with a controlled test account.
- Check **Confirm sign up** and **Magic link or OTP**. Both templates must include `{{ .Token }}` for new and returning users. Preserve existing staff and invitation flows when reviewing these shared templates. Use a code expiry of ten minutes or less. See [Supabase passwordless email](https://supabase.com/docs/guides/auth/auth-email-passwordless).
- The portal accepts requests only for the matched school and holder address. Each grant allows one request per minute and at most five verification attempts in ten minutes. The provider verifies and consumes the code. No code goes into a URL or school table. The initial response does not disclose whether the address has access.
- The portal session uses an HTTP-only cookie scoped to `/api/academy/parent-portal`. Signing out clears that session. A separate staff session remains independent. A denied or expired family session returns the parent to sign-in.
- Local checks use fictional records and a simulated mail provider. Before production, test first-time and returning delivery, invalid and expired codes, sign-out and revoked access with a controlled mailbox. No live delivery is part of the local test suite.
