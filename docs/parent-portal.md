# Contacts › ODE-120 · Parent Portal

Families enter at `/parent-portal?tenant=<school UUID>`. Account creation or enrollment establishes eligibility through the direct holder record. The family verifies its address by email. There is no staff approval or invitation. The earlier two-tab schedule and approval instructions are superseded.

The main app owns `components/parent-portal/ParentPortal.tsx`. The signed-in route passes scoped records to that composition. Beta passes fictional data and its simulation commands to the same component. Keep Beta until the chosen workflows have moved and their real behavior has been verified.

## Family review

- Home is titled Member Portal under the school logo. Upcoming lessons sit beside the account holder profile, balance and private makeup credits; on mobile the account holder comes first. Child cards show labeled two-column contact rows and the shared SubscriptionCard for verified agreements, with rates, billing frequency, dates and the next lesson by enrollment ID. Agreements remain visible even without an upcoming lesson. Occurrences without a verified agreement are shown as upcoming lesson details, not as subscriptions.
- Lessons keeps the student filter, list, calendar and lesson details. The private makeup calendar checks eligibility, hours, availability and current account access again on confirmation. Verified family sessions can cancel one future private lesson under the school’s policy. Moves retain the teacher, room, duration and billing period and require a verified enrollment lifecycle. Shared lessons and series changes stay with staff.
- Notes is a chronological family feed, with a student filter, author and date, link/media previews, contextual replies, and a persistent per-holder unread count. The email session can add notes, reply, edit its own contributions, and mark shared notes as read. Staff-linked access remains read-only. Staff use the existing contact notes panel from Contacts or Teacher Day. New student notes are explicitly shared with the student's current account; internal and unclassified historical notes remain private. Shared links accept HTTP(S) only.
- The note feed upgrade does not retroactively publish unclassified or internal records. Group-wide publication with one canonical record and multiple recipients, note-linked follow-up assignment, direct uploads, and outbound note email are separate remaining work. Individual students enrolled in groups can already receive their own notes via the same contact panel.
- Billing shows issued Odeon invoices with a matching recorded invoice or service recipient and accounts for applied cash. Invoices without recipient evidence are withheld and the total is unavailable. The owner selects a verified recipient when creating an invoice or issuing an unaddressed tuition draft. Earlier invoices with missing recipients remain withheld. Payment methods, collection and refunds remain separate.
- Home replaces the separate Account destination and retains holder and dependent contact details and editing. Existing Account links resolve to Home. Email-verified holders can edit their own names, phone and birthday using Edit profile in the shared side panel. They can add a child as a prospect and edit a minor with a primary Child link to this household alone. Login email, adult and shared profiles, and removing a primary family link remain outside self-service.

## Release boundary

The changes are local. Rehearse with `scripts/security/check-manual-payments.sh`, `check-contact-cycle-install.sh` and `check-contact-periods.sh` against fictional PostgreSQL records. No production installation is implied.

For an existing installation with verified manual payments, tuition, attendance credits and private makeups, review the pending files together. Do not replay the original billing or attendance installations. Capture the current invoice workspace and private makeup gateway definitions and grants before promotion.

1. Apply `parent-invoice-recipients.sql` once. This preserves the existing invoice workspace and adds a nullable recipient snapshot without backfilling issued invoices.
2. Install `parent-portal.sql`, `parent-access.sql` and `parent-lessons.sql` before allowing reads. They depend on one another and on the family relationships and calendar tables.
3. Install `parent-note-feed.sql` after `parent-portal.sql` and `parent-access.sql`, including for existing installations. It replaces the narrowly scoped portal projection and adds private read receipts and contextual replies. Rehearse with `check-contact-periods.sh` before deploying the new feed.
4. Apply `parent-makeups.sql` over the attendance-aware gateway before enabling family booking. Recheck both absence and cancellation credits. Verify that staff and family paths keep their separate access rules.

For rollback, turn off portal access, roll back the app and retain invoices, grants, lesson changes and credit history. Restore the prior private makeup gateway and grants if needed. Keep recipient-aware billing reads available wherever new invoices already exist. Do not drop the recipient column, undo completed lessons or replay billing installation scripts. Review any corrections against the recorded change and credit history.

`ENABLE_PARENT_PORTAL` controls the portal. Email login requires `ENABLE_PARENT_ACCESS` and `ENABLE_PARENT_EMAIL_CODES` as well. Booking also requires `ENABLE_PRIVATE_MAKEUPS` and `ENABLE_OPERATIONAL_CALENDAR_CORRECTIONS`. All features remain behind their existing flags.

The first code request resolves one direct school account and holder using their saved email. An ambiguous address, a staff login or a contact without a holder link cannot start family-only access. A verified claim binds the Auth identity. Changing the email or removing the link ends access. The existing personal membership route remains separate. Test real delivery and account creation through enrollment with a controlled family before activation.

## Email verification

The approved family sign-in method is an emailed one-time code. In addition to the two flags above, `ENABLE_PARENT_EMAIL_CODES=true` enables the form on the existing portal URL. With this flag off, existing sign-in behavior is unchanged.

- Before enabling, check Supabase Auth email confirmation, signup policy and mail delivery limits. The first eligible request can create a Supabase Auth user. It creates no staff membership. Keep the school's existing signup restrictions in place and verify first-time sign-in with a controlled test account.
- Check **Confirm sign up** and **Magic link or OTP**. Both templates must include `{{ .Token }}` for new and returning users. Preserve existing staff and invitation flows when reviewing these shared templates. Use a code expiry of ten minutes or less. See [Supabase passwordless email](https://supabase.com/docs/guides/auth/auth-email-passwordless).
- The portal accepts requests only for the matched school and holder address. Each grant allows one request per minute and at most five verification attempts in ten minutes. The provider verifies and consumes the code. No code goes into a URL or school table. The initial response does not disclose whether the address has access.
- The portal session uses an HTTP-only cookie scoped to `/api/academy/parent-portal`. Signing out clears that session. A separate staff session remains independent. A denied or expired family session returns the parent to sign-in.
- Local checks use fictional records and a simulated mail provider. Before production, test first-time and returning delivery, invalid and expired codes, sign-out and revoked access with a controlled mailbox. No live delivery is part of the local test suite.
