# Billing › ODE-14 · Verified tuition periods

Prepared database change only. Run `bash scripts/security/check-contact-periods.sh`
for a disposable PostgreSQL check. It uses the two contact billing migrations
and synthetic identity tables. It cannot establish production compatibility.

A term belongs to one native enrollment and one student on one account.
Copy the selected School Onboarding plan, revision, resolved rate, basis,
cadence and first-period rule at verification. Preserve those values when
the catalogue changes. Record the reviewer and a reference to the evidence.
The original cycle anchor determines calendar boundaries. The issue date
requires independent evidence for each period. Never derive it from a due
date, payment, enrollment start or class schedule.

A change links the successor enrollment to its predecessor. The old end
is exclusive and equals the new start. A March 15 change during a recorded
March period blocks the change pending invoice and period reconciliation.
No automatic split, credit, cancellation or release is implemented here.

The private review function returns no row for missing periods. It reports
uncovered dates within the period and invoices covering dates from the
proposed change onward, including future periods for that enrollment.
A gap in these records cannot prove there was no historical invoice.
Verify legacy coverage before enabling issuance.

## Invoice and change rehearsal

The private create_contact_tuition command uses verified period totals.
A reviewer must reconcile each total against prior billing and pricing evidence
before inserting it. A single invoice can include multiple periods for one
student. It goes through the existing draft and issue commands. The issue
trigger claims all linked dates or rolls back every line on a conflict.
Ordinary free-text invoices have no period links. Staff can still type the
same description twice. The manual API refuses explicit coverage fields.

The owner-only subscriptionRate=migration read takes the same proposed
School Onboarding selection and revision as an estimate plus effectiveFrom.
It checks the day before the transition, returns the current terms separately
from the proposed rate and lists overlapping invoices and later periods.
A clear result still requires a fresh check when committing a change.

No live migration or tuition creation endpoint is enabled. Before enabling
writes, verify legacy coverage, confirm the school-local issue day, implement
audited replacements and voids, and reconcile any unlinked manual tuition.
The service role can read the scoped migration review after installation.
It cannot create tuition records through the private command.

## Existing subscriptions

In Billing → Payers & plans, Review change opens the read-only monthly
catalogue for eligible native enrollments. It shows fixed monthly prices and,
for a monthly per-scheduled-lesson plan, the resolved private-format price for
each offered duration. The owner must have billing, contacts and subscription
read access. Both connected School Onboarding and subscription rate reads must
be enabled. Imported Opus plans keep their existing separate flow.

For each existing native subscription, match the school, account, student
and enrollment IDs to the original signed terms or an authoritative billing
schedule. Record its effective start and original cycle anchor separately.
Use the original approved plan revision and price. If they cannot be
established, leave the subscription unverified.

For each period, require an explicit service range and issue date from
an itemized invoice or approved schedule. Convert an inclusive final
service day to the next day for storage. Keep the dated document reference
and verifier on each record. Check that every period up to the proposed
transition is accounted for, including pauses. Reconcile existing invoices
and any payments against the individual service dates before attesting a
total. A payment date, a first lesson, and the current price list cannot
supply missing historical dates. Conflicting or partial evidence requires
review. An empty result never authorizes a charge.

The Opus snapshot and enrollment schema in this branch lack the complete
evidence. There is no automatic backfill. Review links open only issued
invoices already visible for the selected student.

### Historical checks in Review change

The review checks the current enrollment from the start of its verified
terms through the day before the proposed change. It shows the first gap
(inclusive calendar dates), counts periods without verified totals and
counts periods with any days lacking invoice coverage. Those counts may
refer to the same period. A partial payment still covers the invoiced
dates. A gap can reflect a pause or missing documentation. It does not
establish a debt.

Issued invoices without any service links are counted separately for the
student and account-wide charges. This can include books or other purchases.
Only verified overlaps appear as conflicting invoices. Drafts and charges
assigned solely to another student are excluded. Missing terms, unavailable
records and a history without detected conflicts have distinct messages.
No check imports historical records or changes balances.

### Comparing an existing invoice

When the review finds both a gap and unlinked invoices, select **Compare
an invoice**. Choose the original student invoice and enter the issue date
and inclusive service dates from the document. Preview match runs a read
against the current school revision and billing records. It compares one
complete fixed-price cycle at the beginning of the first gap, including
month-end anchors. It reports any remaining part of that gap.

An equal price and compatible dates cannot identify a purchase. The issue
date is checked for plausibility against today and the due date. Staff
must verify the item and dates on the original invoice. The preview creates
no link, credit, receipt or service record. Drafts, shared invoices, credits,
multiple items, per-lesson rates and partial cycles need separate review.

## Upcoming tuition

The account panel and Billing overview use the same read-only estimate. Apply
`202612240005_contact_tuition_outlook.sql` after the six initial Billing files.
The new function requires a school owner and the route also requires Billing,
Contacts and Subscriptions read permissions. It runs separately from Opus
history and cannot create a charge. A failed estimate leaves history accessible.

A confirmed collection date belongs to a payment instruction. An issued
invoice shows its remaining balance and due date. A verified, uncovered
period with an approved total may show its invoice date. These dates are
distinct. The monthly projection uses the next calendar month in the school's
time zone. It is a gross tuition estimate, never an opening balance.

For private lessons without verified terms, match a unique service and
monthly plan and price confirmed lessons of a consistent duration. If there
is no plan assignment, a single compatible school rate is provisional.
Never silently match a group to a private rate. Incomplete calendars,
ambiguous plans and mixed durations cannot contribute to a whole-account
total. A different historical price is a review hint only. Discounts,
credits and non-tuition items cannot be inferred from a past payment.

Run `bash scripts/security/check-contact-periods.sh` in Docker and
`node scripts/security/contact-tuition-outlook.test.cjs` for isolated checks.

## Billing › ODE-14 · Offline cycle simulation

Run `node scripts/security/contact-cycle-simulation.test.cjs` for a complete
synthetic tuition cycle with no network, history or payment provider.
`simulateTuition` in `lib/contact-cycle-simulation.ts` takes one school's
catalogue revision, one account's recurring subscriptions, and a local day.
Each row describes the cycle containing that day. All ends are exclusive.
Supply the original cycle anchor, full cycle calendar including any lessons
before a partial start, and all existing tuition coverage including drafts
and settled lines. Pass null when coverage is unknown. Each confirmed
lesson must belong to the supplied subscription. The caller must verify
ownership and completeness before constructing the input.

The result is a proposed gross tuition amount. An unresolved subscription
withholds the account total. Existing coverage suppresses a line. Partial
overlap requires review. This module cannot approve terms, issue invoices,
or collect payment. Remaining work includes connecting the native records,
checking legacy coverage at cutover, applying adjustments, and verifying
invoice dates and payer arrangements before issuance.

### Check enrolment links before cutover

Use `scripts/security/contact-cycle-readiness.sql` with one school UUID in
the target CTE. Its default null target returns no rows. This single query
reports counts by format and the first catalogue issue found. Missing
identity, plan and term counts can overlap. A single school plan means
only that there is one subscription plan of a supported cadence. The report
does not approve rates or check lesson dates. A missing service link must
be resolved before running the strict catalogue calculation.

Test with `bash scripts/security/check-contact-cycle-readiness.sh`. The
isolated fixture includes a second school with matching local IDs and an
ended enrolment. Neither may contribute to the target school's counts.

### Review agreements before a school month

Bind the tenant and first of the month in `scripts/security/contact-agreement-audit.sql`.
Run the single read-only query and pipe its snapshot into
`node scripts/security/contact-school-cycle.cjs --agreements`. Add `--details`
for each subscription's proposed catalogue terms and independent schedule check.
Row numbers belong to one snapshot. Keep all results private.

The report groups subscriptions and accounts by missing schedule evidence,
catalogue questions, both, or agreement review. An account can have one child
missing a schedule and another missing a price. Each account appears once.
Unassigned accounts are counted separately at subscription level. A proposal
still needs evidence of continuation, effective dates, billing anchor, individual
pricing and prior coverage. Existing terms stay under review.

This check works before makeup tracking is installed. Scheduled counts may
include makeups. The invoice calculator refuses this snapshot. Use a fresh
full cycle snapshot for tuition after verifying makeup and coverage data.

### Draft subscription agreements offline

Run `node scripts/security/contact-school-cycle.cjs --drafts --details` with the
agreement snapshot on stdin. Each subscription returns a draft, an existing
agreement flag or review reasons. Drafts show the proposed catalogue rate and
leave the agreed rate, continuation, evidence and dates blank. If any sibling
or other subscription on the account needs review, the account stays flagged
for discount review. A draft never establishes that a lesson is billable.

To check the first service period, use an authorized private snapshot with
`include_ids` enabled. Anonymous row numbers cannot be used. Keep the snapshot
and all decisions outside the repository. Copy the nested draft for each
subscription under review. Record the verified fields below.

- `continuing` must be true. Set `rateCents` and the agreement reference in
  `evidence`. A different price needs its own `overrideEvidence`.
- Use the original cycle `anchor` and the first service date covered by this
  agreement in `startsOn`. The first service date must fall in the review month.
- Record the independent invoice `issueDate` and its `issueEvidence`.

Pass a JSON object containing a fresh `snapshot` and a `decisions` array to
`node scripts/security/contact-school-cycle.cjs --review-periods` on stdin.
The check rejects a changed scope, catalogue revision, service, plan, duration,
level or price. It computes the cycle containing the start date and the
exclusive end from the original anchor. Evidence references must be checked
by an authorized reviewer. The command only validates their presence.
Period review does not check charge coverage or authorize invoicing.
Neither command writes records.

### Propose catalogue terms before simulating a month

Use the same school snapshot described below with `node scripts/security/contact-school-cycle.cjs --terms`.
Add `--details` for one provisional catalogue rate or review reason per active enrolment.
This mode checks the service, plan, level, duration and school revision independently
of lesson coverage. It keeps existing agreements for review. Recurring group and
semi-private proposals require an explicit service and plan on the enrolment,
the plan linked to that service, a saved pricing source, compatible format,
duration and level. Never infer a class plan from the school's only subscription.
The monthly forecast also requires a complete calendar for each enrolment.
Apply the rate per participant. Students sharing a class retain separate
agreements and coverage in the account simulation. A rate alone cannot verify
class dates, coverage or a billable period.
Check proposed links, any assumed school rate and individual agreements before approval.
Effective dates and anchors remain unset. A proposal cannot establish a payment date,
prior coverage, a discount, a balance or permission to invoice. Run a fresh snapshot after policy edits.

### Propose monthly links and simulate a school month

Use `scripts/security/contact-school-cycle.sql` as a single read-only
operator query. Set the school UUID and the first day of the requested
month in the first CTE. Run on the active roster for a prospective month.
The query does not reconstruct historical enrolments. Use one consistent
snapshot. Pipe the raw snapshot JSON (psql unaligned, tuples only) into
`node scripts/security/contact-school-cycle.cjs`. Keep this data private.
No credentials or database access are needed by the calculator.

Use the shared roster for any series with membership history. Match school,
student and enrollment together. The original anchor is a fallback only for
series without a roster. Hold partial-month membership for review.
The default report groups exceptions and shows a candidate subtotal.
Use `--details` for one proposal or reason per enrolment. Row numbers
are specific to this run. Only in an authorized local review, setting
`include_ids` to true in the SQL returns the school record IDs for
matching. Never commit snapshots or detailed results.

The simulation asks what a full calendar month would cost for a new
private, group or semi-private subscription starting on day one with no previous coverage.
For private lessons only, a unique service and subscription plan may be linked in memory. Missing
pricing mode without a service price uses the school rate for this
scenario only. The report counts both assumptions. Existing terms,
unsupported class formats, uncertain dates, unconfigured levels and
ambiguous matches require review. Amount due stays null. No assignments,
agreements, invoices, discounts, credits, fees or balances are written.
Check actual cutover dates, coverage and agreed individual rates before
approving any of these proposals.

### Rehearse monthly tuition by account

Use `node scripts/security/contact-school-cycle.cjs --rehearse --details` with
the full school cycle snapshot. This offline report uses the new-month
assumptions above. A missing makeup check rejects the snapshot. Each account
must have a candidate for every active subscription before any of its lines
contribute to the estimate. A student with no account stays in the separate
unassigned list. Each included line shows lesson dates, catalogue rate, gross
tuition, applied discounts, net tuition and the number of excluded makeups.
Totals cover included accounts only. No charge, invoice or coverage is created.

For a school without makeup records, `contact-schedule-scenario.sql` accepts
the same month and tenant parameters and produces a separate planning input.
Run it only with `--schedule-scenario`. This estimates what tuition would be
if every confirmed slot were a regular lesson. The output marks makeup
checks unavailable and coverage unchecked. Do not use it to bill. The ordinary
cycle and rehearsal commands reject this input. To compare a proposed policy,
apply the rules to a private copy of the snapshot and check the included
accounts are identical before comparing totals. Keep the original unchanged.

### Recording reviewed agreements (prepared migration only)

`202612240006_contact_billing_assignments.sql` introduces billing links for
existing private, group and semi-private subscriptions. It preserves the native enrolment identity
for existing terms. For a reviewed subscription without a native identity,
the link instead records the owner's approval against the actual school,
account, student and enrolment. No registration, calendar or payment
operation is manufactured. The new unique index and term foreign key
change require a production lock review before rollout.

The private `record_contact_billing_cycle` function runs inside the caller's
transaction. Public, anonymous, authenticated and service roles have no
execution grant. A future authorized command must derive the school and
owner from the session. Never take an actor from a client request.

An agreement records the original anchor, first service date, catalogue
revision, service, level, duration, plan, expected catalogue cents, agreed
cents and evidence. An individual exception requires its own evidence.
Use a verified agreement reference, never a projected amount or an
anonymous simulation row number. The initial call validates the current
school catalogue and creates the link, terms and first period together.
Each cycle requires an independently verified issue date and evidence.
Cycle zero starts at the original anchor. For an older anchor, supply
the cycle containing the first service date. Later cycles must be
contiguous. Reuse the identical agreement so subsequent price changes
cannot silently reprice an existing subscription.

This step records service periods only. It grants no permission to post a
total, issue an invoice or collect money. Existing subscription migration
reviews still require a native enrolment. Run
`bash scripts/security/check-contact-periods.sh` for synthetic agreement,
legacy identity, invoice, retry and concurrent coverage tests.

### School discount policy

Each academy controls eligibility and stacking in School Onboarding.
The school-cycle simulation and private draft preview apply the rules
to each eligible subscription after proration. Both evaluate date limits
on the first service day of the period, including either boundary.
Sibling eligibility counts distinct actively enrolled students on the
account. Multiple enrolments count active subscriptions for that student.
These counts use the current roster, so historical eligibility needs review.

Optional saved `tuitionScope` restricts a rule further. `additional` requires
one active-status condition and exempts the largest gross period on the account
from that rule (lowest enrollment ID breaks ties). Review incomplete families
and nonmatching period boundaries. `teacher` requires the student's own
same-school instructor identity and explicit active status. Missing identity
or ambiguous instructor status requires review. Neither uses household staff
eligibility. Draft saves recheck rules, eligibility and comparable gross amounts.
These scopes have no editor controls yet.

Best uses the single largest saving in cents. Combine follows the owner's
percentage-first or fixed-first order, applying each reduction to the
remaining amount and rounding to cents each time. Empty rules give no
discount. Unknown eligibility holds the calculation for review. A draft
with both an individual rate exception and a qualifying discount also
needs review. The preview records the policy, school revision, applied
rules, savings, gross and net. Changing policy requires a fresh preview.

### Reviewed tuition drafts (prepared migration only)

Recurring class agreements additionally require `format` (`group` or
`semi-private`), explicit matching service and plan IDs, a linked school
plan, an explicit price source and per-lesson pricing. `semi-private` maps
to the catalogue's `semi` format. Each participant needs one dated roster
membership covering the entire cycle, even the original series anchor.
Partial or ambiguous memberships require review. Saving checks the seat
and subscription again. Fixed-price classes and class migration history
are outside this rehearsal.

After the assignment migration, `202612240007_contact_cycle_drafts.sql`
adds private preview, pricing and save functions. The owner preview prices one approved period
from its original terms. For lesson pricing it checks the full local
calendar window, service start, duration and confirmed occurrences. Dates
at the exclusive end belong to the next period. Calendar-day proration
uses the actual number of days between anchored boundaries.

For lesson counts, inspect confirmed occurrences with either their original
or current local date inside the cycle. Moves across the cycle or service
start require review in the draft rehearsal. The monthly school snapshot
flags moves into and out of the month. Same-window moves count once; a
changed date invalidates a reviewed preview.

For lesson pricing, exclude a replacement occurrence only for the student
whose booked or used `makeup_credits` record identifies it in the same
school and enrollment. Never deduct the source lesson or convert a credit
to money. Duplicate, self-referencing, wrong-enrollment or conflicting
status links require review. The forecast reports excluded counts and the
draft preview identifies the excluded bookings. No billable lessons means
review, never an automatic payable draft. This depends on booking writing
`booked_occurrence_id`; unlinked makeups cannot be inferred. Multiple
series still require review. No credit or calendar records are changed.

Saving requires the exact reviewed preview, a due date, a stable draft ID
and evidence that the amount and prior coverage have been reconciled.
Reviewers must hold periods requiring credits, fees or other unresolved
adjustments. A fully discounted period creates no payable draft. An unmatched
manual invoice cannot be ruled out from dates alone. The caller must check
it before approval. Never pass a forecast as reconciliation evidence.

The save recalculates the preview and writes the reviewed total, invoice
draft, line and review record atomically. An identical retry returns the
same draft ID. The draft has no issued balance, coverage claim or payment.
A saved draft is a snapshot. Before issuance, the prepared migration recalculates the saved draft using the
issuing owner and compares lesson dates, makeup exclusions, rates, family ranking
and discount rules. A change blocks issuance even when the total is unchanged.
An unrelated workspace revision alone does not invalidate the draft. Issuance
before the approved date in the school's timezone is refused. The coverage check
still runs in the same transaction. None of these functions has an application execution grant.
The rehearsal applies migrations only inside disposable PostgreSQL.

### Booking a private makeup (isolated rehearsal)

A family can use a credit for one replacement lesson. The replacement must
stay off the tuition invoice. The original cancellation and the replacement
are separate calendar records.

Migration `202612240008_private_makeup_booking.sql` prepares a private
preview and confirmation function. Migration
`202612240009_private_makeup_gateway.sql` adds a service-role-only gateway.
The API derives the actor from the authenticated session. The gateway
checks account access again on confirmation. Ordinary calendar changes
that would alter a linked replacement are blocked. Use Makeups to cancel
it before changing the schedule.

* Call `review_private_makeup` with a new request ID, a local start time for
  booking or the booked occurrence ID for cancellation, and a null review.
  The preview rolls back the attempted change. Send the same request with
  its returned review to confirm. Changes to the slot or outcome require
  another review. An identical retry returns the original receipt.
* The credit must identify a cancelled lesson in that student's private
  subscription. Missing or stale reviewed subscription dates and holds block
  booking. The first version keeps the teacher, location, room and
  duration. The calendar allows one original date per series, so dates
  already occupied by that series are unavailable. Shared seats need
  separate review.
* Booking creates the occurrence and links the same credit atomically.
  Cancellation returns, expires or forfeits that credit according to policy.
  Cases requiring staff review leave the booking intact.

Run `bash scripts/security/check-contact-periods.sh` in Docker. The fixture
uses synthetic identities and substitutes the staff permission, working
hours and admin-duty dependencies. It runs the calendar's time-zone,
qualification, overlap and cancellation-policy logic and the tuition preview.

The feature is off by default. After verifying the full calendar schema
and permissions, both `ENABLE_OPERATIONAL_CALENDAR_CORRECTIONS=true` and
`ENABLE_PRIVATE_MAKEUPS=true` are required. Build Contacts with
`NEXT_PUBLIC_ENABLE_PRIVATE_MAKEUPS=true` to show the controls there.

* Owners and admins with calendar correction access can open Makeups
  from a private lesson's booking actions or the contact's Makeups tab.
* The direct page `/makeups?tenant=<school UUID>` requires a personal
  sign-in with an active school membership linked to the account holder.
  A matching email or a contact record alone grants no access. Parent
  login provisioning and portal navigation are separate work.
* The weekly booking calendar shows regular lessons and booked makeups for
  the credit’s account during the visible hours. Siblings are references only.
  Earlier and Later shift the two-hour window in the school’s time zone.
  Time buttons show possible starts. Selecting a start previews the booking
  alongside the week. Click **Schedule makeup** once to confirm. Only the date of expiry is displayed,
  while the exact cutoff still applies to each slot.
  Migration `202612240010_private_makeup_times.sql` checks up to eight
  starts per day, 15 minutes apart, stopping before the next date. Each suggestion runs
  the authorized booking preview and releases its calendar locks.
  Search never holds a slot. Choosing a time rechecks it for review,
  and confirmation checks again before writing. Review the credit
  outcome before confirming cancellation.

Before release, verify both paths with real sign-ins on the complete
calendar schema. Component checks use simulated responses.

### Shared lesson pricing for Billing and Onboarding

ODE-14 reads a proposed optional field on the selected school plan or
on a service that has its own price. ODE-116 owns editing and saving it.
Keep standard `durationPrices`. Store `formatDurationPrices` as a JSON
string containing rows such as the following fictional example.

```json
[{"format":"semi","minutes":30,"price":"32.50"}]
```

Use `private`, `semi` and `group`. Omit the field entirely for a legacy
price table. When present, only a private lesson with no private rows
can use the standard prices. Each configured format needs one row per
offered duration. Duplicates, malformed rows and missing combinations
require review. The active service price source takes precedence. A
mixed-format instrument with competing lesson plans at the same cadence
cannot rely on link order or plan selection alone to distinguish rates.
Individual agreements retain their recorded prices.

### Review dates against a saved billing schedule

Use `contact-school-cycle.cjs --scheduled-periods` offline with the same
`snapshot` and verified `decisions` as `--review-periods`. Leave both
issue fields empty (null). Add a `schedules` array. Each entry contains
`tenant`, `account`, `month`, `revision`, `enrollments`, the approved
`schedule` in Odeon's BillingSchedule format and its `evidence` reference.
The schedule must cover each selected subscription once and agree with
its independently verified start and anchored end. The issue date comes
from the schedule. Due dates and collection dates are separate. This
check cannot establish continuation, authorize charges or verify prior
coverage.

For a monthly planning run, the optional `continuingPeriod` on the
snapshot contains `revision`, `start`, `endExclusive`, `issueDate` and an
`evidence` reference. Use it only with the school snapshot it describes.
The issue date applies to complete estimates only. Leave it absent when
the school has yet to confirm the dates. Never use a planning period as
an individual's original anchor or as authority to issue an invoice.

### Prepare subscription assignments for one account

Run `node scripts/security/contact-school-cycle.cjs --assignments --details`
with a private JSON document on standard input. Include the full school
`snapshot` from the agreement audit with real record IDs, the selected
`account` ID and one reviewed entry in `decisions` per active subscription
on that account without recorded terms. Use either explicit issue dates
and evidence or the `schedules` array described above. Omit `--details`
for counts only. Keep inputs and results out of version control.

Each service needs a saved price source and a link to its plan. An
incomplete selection, an unresolved sibling or a changed agreement
stops the whole account. Existing terms stay untouched. The output
separates the agreement fields expected by `record_contact_billing_cycle`
from the student's identity, cycle and issue evidence. The command
performs no writes and grants no authority to issue or collect.

The isolated `check-contact-periods.sh` rehearsal feeds a fictional
account through this preparation step and the database. It records
both periods before calculating either student's discount, checks
the resulting draft totals and rolls the transaction back.

### Investigate subscriptions without a calendar series

Run the agreement audit for one school and month, then pipe its JSON into
`node scripts/security/contact-school-cycle.cjs --schedule-gaps --details`.
Use a fresh snapshot. Anonymous account, student and subscription numbers
are local to that snapshot.

The report distinguishes a missing calendar reference from an existing
link outside the month or a conflicting student ID. It flags another active
subscription for the same student, instrument and format. Two separate
lessons can legitimately share these details. A name match within an
account is a prompt to check the profiles. Neither match establishes
identity, attendance, continuation or an amount owed.

Verify the subscription and the student's dated calendar membership before
including the account in a new rehearsal. Leave unresolved accounts out.

### Subscription endings in offline monthly planning

Refresh the agreement, school cycle and schedule scenario extracts before reviewing
a month. Each reads the last day of service from the enrollment's
`custom_fields.ended_at` as an inclusive school date. Older snapshots without
this field cannot detect an end date. A missing date does not confirm renewal.

- If an active record ended before the month, list it under `ended` in the
  detailed rehearsal. Leave it out of tuition, discount eligibility and new
  assignments even if calendar lessons remain.
- Review the account if a subscription ends during the month or has an
  ambiguous date. The last calendar day covers the full month. A proposed
  agreement also has to cover its entire billing cycle.
- The extracts never use an imported report end date to decide continuation.
  These checks leave bookings, credits and existing invoices unchanged.

### Checking availability and missing discount evidence

For a new agreement a service with `offeredPairs` must explicitly offer the
selected format and duration together. This applies even if the school plan
has a price for that duration. Services without the field keep the original
format and duration checks. Existing agreements retain their original terms.

The monthly rehearsal distinguishes a missing teacher status from an
unpriced subscription that prevents ranking tuition on the same account.
Both can apply to one line. A missing status only matters when the teacher
rule applies to the period. Neither case authorizes an assumed discount.
Review the other subscription first when it prevents a comparison.

### Review continuing monthly subscriptions across a school

Run `node scripts/security/contact-school-cycle.cjs --monthly-batch` with a
private JSON object on standard input. The default output contains counts.
Use `--details` only in a private location. Keep both files outside the repo.

- `snapshot` is the complete agreement audit with school IDs enabled.
- `review` carries the same `tenant`, `month` and `revision`, plus the school's
  verified `issueDate`, `issueEvidence` and an array of `decisions`.
- Each decision uses the identity and price fields of a matching enrollment
  draft. Provide verified `continuing`, `evidence`, the original `anchor` and
  `rateCents`. A different agreed price requires `overrideEvidence`.
  Leave individual `startsOn`, `issueDate` and `issueEvidence` unset.
  The batch only covers whole calendar months.
- When the school approves a new cycle for a specific month, supply
  `review.schoolStart` with `tenant`, `revision`, `date` (the first day of the
  reviewed month) and `evidence`. Only explicitly selected decisions with
  `useSchoolStart: true` and no individual anchor use the new cycle. Their
  agreement records both the individual confirmation and the school's
  approval. The separate issue date can differ. Keep individual anchors for
  exceptions and leave already recorded agreements untouched.

Start with an empty decisions array to measure missing evidence. The command
does not infer continuity from schedules or set the original anchor from the
issue date. Use individual review for partial months and other cadences.
A stale or duplicate decision stops the batch. Missing terms or an incomplete
schedule hold the affected account together. Existing agreements and past
endings are reported separately. Preparing an assignment neither establishes
prior invoice coverage nor authorizes a write, invoice or payment.

Headliner approved January 1, 2027 as the new cycle start for confirmed
continuing monthly subscriptions at standard school rates. The first month
covers January 1–31 and the separately approved issue date is January 1.
Preserve individual exceptions. This decision does not establish that any
particular subscription continues, authorize a payment or change other schools.

## One-time studio and rehearsal bookings

Calendar and Enroll & Book open the same booking form. For a new, single studio or rehearsal booking, an owner can choose a service, account and due date. “Book and issue invoice” saves both records together. “No invoice” keeps internal bookings free. The editable due date starts on the booking date. There is no card collection or automatic email.

The service must be assigned to the room or the room must accept all services. School Setup uses the booking kind `room` for studio hire and `rehearsal` for rehearsal space. Matching service prices and explicitly linked single-lesson plans supply the rate. An owner enters an amount when a matching service has no usable one-time rate. Monthly tuition is never substituted. Create invoice remains available for custom entries.

Keep `CONTACT_BOOKING_INVOICES_ENABLED` unset until the authorized workspace writer, native contact invoice workspace and `202612260001_booking_invoices.sql` are installed and verified together. Enabling requires the value `1`, connected School Onboarding, native billing writes and a signed-in owner. Demo, account review and Opus read mode cannot issue booking invoices.

The database links one invoice to each billed booking ID. After an uncertain response reload Calendar and check Billing before trying again. A time or engineer change keeps the same invoice. Changes to financial details, cancellation and removal are refused until a reversal workflow is available. Existing bookings are never invoiced by autosave.

Install `202612260002_booking_invoice_review.sql` after the booking invoice migration and before enabling the feature. Calendar shows the owner the amount paid and the balance due on linked studio and rehearsal bookings. Other staff see only that an invoice exists. Linked bookings remain protected from cancellation. Calendar releases an unbilled booking only after the workspace save succeeds.

### Cancellation preview for one-time bookings

Apply `202612260003_booking_cancellation_preview.sql` after the invoice review migration. The owner’s booking review API returns a read-only `cancellation` preview. Calendar still protects linked bookings from removal. This preview does not void charges, issue credits, send refunds or release rooms.

ODE-116 can save these string fields on each admin-created service in `setup.services[].values`. Billing matches the invoice's saved service ID within the school. Names and calendar categories do not determine the policy. A missing or duplicate service ID requires review. This calculation is independent of which services Calendar can currently book and invoice.

| Example field | Values |
|---|---|
| cancellationNoticeHours | Whole hours, including zero |
| cancellationTimelyAction | waive, retain, review |
| cancellationLateAction | waive, retain, review |
| cancellationPaidAction | refund, credit, review |

Billing compares the current booking time in `setup.school[0].values.timezone` with the server clock. Exactly meeting the notice requirement counts as timely. A retained charge leaves the unpaid amount due. A waiver removes only the unpaid portion and assigns only the amount received to credit or refund. Missing applicable rules, uncertain times and sessions already underway require review. All amounts are in cents. Any future write must recheck the policy, booking time and payments under lock at confirmation.

### One-time catalogue services

Calendar and Enrollments and bookings share Add booking → Service. Choose the academy service, date, start and duration. Staff and room are optional. An owner can select Issue invoice and a billing account when booking invoices are enabled. The booking and invoice share the selected service ID. The saved rate and duration are rechecked on the server.

An enabled service without a booking category needs an own price or an explicitly linked single-purchase price. An explicit `bookingKind` of `service` also supports owner-entered quotes. Lessons, studio bookings, rehearsals and events with their own categories use their existing paths. A service booking reserves the selected staff or room only. It does not track equipment inventory or charge a payment method.

### Services without a time slot

Install `202612260004_service_orders.sql` after the booking migrations before enabling booking invoicing. The same native billing flags and signed-in owner checks apply. The service order table is private. The server supplies the tenant and actor.

In School Onboarding, create a service and select **Service without a time slot**. Choose fixed price, hourly or daily, then choose when to issue the invoice. Existing lesson records and timed booking rates retain their original behavior. Order services have no lesson levels, recurring plans, calendar slots or room reservations.

Use Add booking → Service to choose the service and account. Staff assignment is optional. Hourly orders use the minutes agreed at creation, rounded to the nearest cent for the whole order. Daily orders use whole days. Fixed orders have quantity one. No payment is collected.

Enrollments and bookings shows orders needing completion or invoicing. Completion and invoice creation share a transaction when invoicing upon completion. Manual orders allow either sequence. Invoices are due on the issue date in the school timezone. A completed, invoiced order leaves the open list and the invoice stays in Billing. Retries for the same order ID never issue a second invoice.

### Service invoice recipients

**Bill to** selects the account. If it has one verified payer, the form shows that person. If it has several, the owner selects one. Without a verified payer, the invoice uses the account name. Changing accounts clears the previous choice. Selecting a recipient never authorizes payment.

The prepared booking migration creates an empty `service_invoice_payers` table. No editor or automatic import populates it. Each authorization needs the school, account, person, verifier and verification time. Account holders and previous payments alone do not establish authorization. The owner-only booking directory reads verified recipients. Apply the prepared `202612260005_service_payer_verification.sql` after the service order migration before using the owner verification API. It requires the existing `account_holders` relation.

On the academy workspace endpoint, GET with `tenant` and `servicePayers=<account UUID>` lists current holders and their verification state. POST JSON with `op` set to `verifyServicePayer` or `revokeServicePayer`, plus `tenant`, `account`, `person` and the returned `revision` (explicit null on first verification). Refresh on a 409. Removing a holder revokes their authorization. Re-adding them does not restore it. Verification, revocation and removal are recorded separately from payments.

Check authorization again at issuance. If the selected payer has lost access or an account-only order now needs a payer, issuance stops. For orders billed on completion, completion also rolls back. For an uninvoiced order, select a verified payer from the same account and choose **Save payer**. Cancel discards the selection. If no verified replacement is available, verify a current holder first. Changing the payer preserves the original terms and records who made the change. An earlier view of the order cannot issue an invoice after a reassignment. Issued invoices are locked. Issued invoices keep the name and person ID recorded at issuance.

### Installing the reviewed tuition functions after the original billing migrations

1. Run the read-only `scripts/security/contact-cycle-install-preflight.sql` on the target database. Investigate any nonzero `needs_review`. A partial or existing installation is a stop condition.
2. Run `bash scripts/security/check-contact-cycle-install.sh` locally with Docker and Node. It builds the bundle from the source migrations, forces a late failure, verifies a clean retry and rejects a second install. The fictional school exercises the owner check, agreement recording, tuition calculation, draft retries, January issuance and duplicate coverage protection. The container has no network or host mounts.
3. Generate the SQL for separate review with `node scripts/security/build-contact-cycle-install.cjs > /tmp/contact-cycle-install.sql`. The generator never connects to a database. The bundle installs only 202612030700, 202612240006 and 202612240007 in one transaction. It creates the makeup ledger and policy helper, links any existing native terms, and installs private agreement and draft functions. The existing makeup migration grants the service role access to the makeup ledger. The billing functions for recording agreements and saving drafts stay private.
4. Before an approved installation, confirm a recovery point and schedule a quiet window. The bundle takes an exclusive lock on billing terms and changes their foreign key. A failed check aborts the transaction. After a successful installation, inspect links against pre-existing terms and verify no draft invoices or makeup credits were created. Never rerun this bundle to import subscriptions.

Subscription approval is separate. A schoolwide cycle date alone does not authorize an individual agreement. Require the current school catalogue, continuing terms, price exceptions, confirmed lessons, makeup evidence and previous coverage before saving payable drafts. This install does not enable scheduled issuance, import credits or collect money.

### ODE-14 receipt and issuance checks

The pending manual payment SQL depends on account invitations, terms versions,
account holders and verified service invoice payers. Apply only through a separately
approved release. The current Contacts write route requires the new
`write_verified_invoice` function. Missing storage leaves writes unavailable.
Keep billing writes and scheduled issuance disabled during the transition.

A draft may exist before acceptance. To issue, the database checks that a current
account holder accepted the published text for that account and stores the
invitation ID. This proves acceptance of that version only. It grants no permission
to debit a card. A manual receipt identifies a verified payer on the account.
Every contribution has a separate receipt ID. After an uncertain response,
retry exactly the same request with the same ID. Refresh before entering another
payment. A changed request under the same ID is refused.

A confirmed manual return uses kind `return`, a unique id, original receipt and
invoice IDs, cents, date and reason. It inherits the original payer and method,
and appears as a negative transaction. The original invoice stays settled to
the extent paid. No payout is dispatched. The operation is available through
the owner API only. Run `bash scripts/security/check-manual-payments.sh` for
the isolated receipt, split, race, consent, payer and refund checks.

`scripts/security/headliner-january-cutover.sql` checks January agreements,
coverage, acceptances and the last pre-January historical snapshot in a read-only
transaction. Counts cover the activated agreements only. A historical due date
does not establish the dates of service. Never copy a snapshot balance forward
or treat a missing acceptance as consent.
