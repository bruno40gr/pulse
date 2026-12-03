# Opus1 supervised imports

Status: **v1 implemented. Attendance and subscription staging imports have been reviewed; safe updates were applied, while every review row and the new enrollment remain unapplied.** The admin review page is `/dashboard/imports`; it is intentionally not in the sidebar.

## Scope

- Attendance and subscriptions only.
- Match existing Odeon students by stable Opus `Client Id`; attendance never creates a
  student.
- Active and pending subscription rows for a missing `Client Id` create the existing
  family hierarchy from the payer and student fields: account, account holder, student,
  student-account link and enrollment. Existing account/holder/student records are reused
  by email and external ID; ambiguous matches remain in review.
- Stage every batch for admin review. New subscriptions are included when the admin
  approves the batch; conflicts are never applied.
- Pending subscriptions are stored as `pending` and do not enter the active calendar or
  attendance flow until their start date.
- No billing changes, family messages, calendar changes, automation or missing-row
  cancellation in v1.
- The legacy contacts importer remains separate and must not be fed a
  subscription export.

## Source keys

| Report | Source key | Target |
| --- | --- | --- |
| Attendance | `Id + Client Id` | `enrollments.custom_fields.attendance` |
| Subscriptions | `Id` | `enrollments.custom_fields.subscription_id` |

`Id` alone is not unique in the attendance export because one class/appointment
row is repeated per client. The composite key is the record identity.

## Staging

`supabase/migrations/202612020030_opus_import_staging.sql` adds:

- `opus_import_runner_tokens` — SHA-256 token hashes, tenant-bound.
- `opus_import_batches` — report type, file hash, status, summary and audit times.
- `opus_import_rows` — source key, action, status, match target, current/proposed
  value, issues and source values.

Staging reads the existing `people → students → enrollments` tree. It writes only
these three tables. No contact, enrollment, student, account, message or billing
row is written until an admin approves.

## API

Runner credentials can upload and read their own batch status:

```http
POST /api/imports/opus
Authorization: Bearer <runner token>
Content-Type: multipart/form-data

report_type=attendance|subscriptions
file=<csv>

GET /api/imports/opus/{batchId}
Authorization: Bearer <runner token>
```

Runner status returns counts and timestamps only; it never returns row details.

Admin sessions (Owner/Admin only) use:

```http
GET  /api/imports/opus?tenant={tenantId}
GET  /api/imports/opus/{batchId}/review?tenant={tenantId}
POST /api/imports/opus/{batchId}/approve?tenant={tenantId}
```

The approve body is:

```json
{ "approve_new_enrollments": false }
```

`true` is the explicit approval for staged new subscription enrollments. The page
shows the checkbox only when creates are present.

Create a runner token once (the plaintext is shown once):

```bash
OPUS_IMPORT_TENANT_ID=<tenant uuid> \
SUPABASE_SERVICE_ROLE_KEY=... \
NEXT_PUBLIC_SUPABASE_URL=... \
node scripts/create-opus-import-token.mjs
```

## Durable agent connection

For unattended runs, create a tenant-scoped connection instead of a 20-minute
link:

```http
POST /api/imports/opus/connections?tenant={tenantId}
Content-Type: application/json

{ "report_type": "attendance" }
```

The response includes the plaintext `token` once. Store it in the agent's secret
store; only its SHA-256 hash is persisted. Connections have no time expiry and
remain active until revoked.

```http
GET    /api/imports/opus/connections?tenant={tenantId}
DELETE /api/imports/opus/connections/{id}?tenant={tenantId}
```

Upload with the connection token:

```http
POST /api/agent/import
Authorization: Bearer <connection token>
Content-Type: multipart/form-data

file=<csv>
```

The connection fixes the tenant and report type. The form does not supply
`report_type`. A file hash already seen for that tenant/report returns
`200 { duplicate: true, batch_id }` without creating another batch. Failed
batches can be retried; committed, awaiting-review and committing batches are
treated as duplicates. The manual 20-minute links still work through the same
endpoint using the form `token`.

### Browser upload (no token)

An Owner or Admin signed in to Imports can upload from the page itself: choose the
report, choose the CSV, press **Upload CSV**. The request goes to the same
`POST /api/imports/opus` with `report_type` and `file`, and is authenticated by the
session instead of a runner token, so nothing needs to be stored anywhere. It is
same-origin only (`Origin` and `Sec-Fetch-Site` are checked, as for other settings
writes) and the batch is recorded with no token, which the list shows as **Browser**.

It is the same pipeline as a token upload: duplicate short-circuit, supersede,
stage, then the `auto_apply` guards. A browser upload can never approve anything.

## Unattended apply

`opus_import_schedules.auto_apply` (default off) lets an upload finish without a
human. When it is on, the agent upload stages the export and then applies it in
the same request; the response carries `auto_apply: { applied, reason }`.

What is applied, and what is not:

- Rows the planner marked `review` are never applied. They stay in review with
  their reason, and the run report says how many.
- Safe rows apply: attendance, subscription status changes and new enrollments.
- Nothing messages a family, and no invoice is created. Commit writes people,
  accounts, students, enrollments and attendance only.

Three guards hold the whole export instead of applying it, because an unattended
write has no undo:

| Guard | Threshold |
| --- | --- |
| Export looks truncated | fewer than half the rows of the last applied export (once that export had 20+ rows) |
| Too many undecided rows | 3 or more review rows and more than 15% of the file |
| Enrollment burst | more than 20 new enrollments in one export |
| One-off burst | more than 5 new one-off contacts in one export |

The last two are counted separately so a held notice names what actually tripped:
a subscriptions export creating enrollments, versus an attendance export creating
à-la-carte contacts. A new person is only ever created from attendance when the row
itself is labelled à la carte or single visit and carries a name and email;
everything else unmatched goes to review.

A held or applied run notifies the Owner and Admin once each. Editing the schedule
(times, the enable switch) never changes `auto_apply`, because the column is only
written when the request supplies it.

### Review cadence (manual approval still available)

Only the newest export of each report is reviewable. When a newer attendance or
subscriptions export is staged, older pending batches of that report become
`superseded`, show as **Replaced**, and can never be approved: an approval for one
returns `409`, and the review button is disabled with the reason shown.
Superseding happens only after the new rows are stored, so a failed upload never
displaces the export the owner could still approve.

A gap of days needs no catch-up. Attendance rows are keyed and already-imported
occurrences plan as `no_change`; a subscriptions export is compared against the
current school and an older export is never applied over a newer one. Review the
two latest files, not the history.

`GET /api/internal/opus-import-watch` notifies the tenant Owner and Admin when an
enabled schedule has had no upload since its last due run plus a 45-minute grace
period, at most once per day. Scheduling and its secret are in
`docs/opus-import-runner.md`.

The tenant schedule is separate from credentials:

```http
GET /api/imports/opus/schedule?tenant={tenantId}
PUT /api/imports/opus/schedule?tenant={tenantId}
```

Supported frequencies: interval (`interval_hours`), daily, twice daily and custom times. Times are Pacific wall times in `America/Los_Angeles` unless the tenant schedule specifies another valid timezone. The agent reads it with its bearer token:

```http
GET /api/agent/import/schedule
Authorization: Bearer <connection token>
```

The response includes the next run in UTC. The agent is responsible for running at that time; the schedule does not make the agent execute by itself.

## Agent links

Owners and admins can create a supervised upload link from `/dashboard/imports`.
A link is scoped to one tenant and one report type, expires after 20 minutes,
and can be revoked before use.

- The token is carried in the URL fragment (`/agent/import#<token>`), not the
  path or query string, so it is not sent to server logs.
- Opening the page validates the link but does not consume it.
- The public page provides a normal CSV picker. No headers or tokens are shown
  to the person using it.
- The link is consumed only after the CSV stages successfully.
- Approval remains in `/dashboard/imports`; the link cannot approve a batch.
- Agent links are stored as short-lived, tenant-bound runner credentials. The
  existing manual runner-token upload remains available.
- Agent links remain on-demand. Use a durable connection above for unattended or
  scheduled synchronization.

## Validation and matching

Attendance requires `Id`, `Client Id`, `Start Date`, `Attendance`, `Service Name`
and `Appt/Class Name`. Duplicate composite keys reject the file. A blank ID, an
invalid date or an unknown attendance value becomes review, not a write. Opus
customer and staff cancellation labels normalize to canceled.

Subscriptions require `Id`, `Client Id`, `Primary Staff Id`, `Service Name`,
`Plan Name`, `Status`, `Start Date` and `End Date`. An active subscription may
use `No end` for an open-ended end date; an ended subscription still requires a
valid end date. Duplicate subscription IDs reject the file. `Active` maps to
active; `Pending` maps to pending; `Ended` maps to ended with its end date and
reason. `On hold` and unknown statuses are review-only until their mapping is
agreed.

The subscription export must also include `Payer Name`, `Payer Email`,
`Client Name`, `Client Email` and `Client Status` when new family accounts may
be created. A narrowed export that omits these columns will leave new students
in review even when Opus shows an account manager.

New students are created from subscription rows, or from an attendance row that
explicitly describes a one-off visit (`A la carte`, `Single Visit`, or
`single_visit`). A subscription-created student uses the payer/account manager
and shares the family account. A one-off attendance creates the same
person/student/account shape, but with an ended à-la-carte enrollment and no
active subscription. It needs `Client Name`, a one-off plan/tag, and an
account-manager or client email; otherwise the row stays in review. Attendance
rows for a student created earlier in the same batch are linked through the
stable external ID.

Matching is by exact IDs, never names, email or phone:

- `Client Id` must resolve to exactly one person with exactly one student.
- Attendance resolves to the enrollment that already owns the source key, else a
  unique service/class match, else the active enrollment when the session date
  falls on or after its start. When several active enrollments still tie, the
  live calendar breaks the tie by exact session date and time, then recurring
  weekday and time, then a single scheduled enrollment. Anything else is review.
- Subscriptions resolve by `subscription_id`; a subscription under another
  student is review. An ended subscription is no-change when a later active or
  pending subscription exists for the same student and service; that is a
  replacement, not a disenrollment. A new active subscription for the same
  student, service and teacher updates the existing active enrollment instead
  of creating a duplicate.
- A missing active or pending subscription creates the family hierarchy only
  under the matched payer/student data. A missing one-off attendance client
  creates the family hierarchy and an ended à-la-carte enrollment; it never
  creates an active subscription.
- A new ended subscription is review-only rather than creating historical noise.
  When an existing subscription is ended, the importer cancels its remaining
  operational series from the first day after the subscription end date before
  writing the ended status. The RPC is service-role only and reports the series
  and occurrence count it cancelled; if it cannot be confirmed, the row stays in
  review.

## Attendance correction rule

Each attendance entry stores its source key. Re-importing the same row updates
that entry. The planner merges all rows in a batch cumulatively, so several
sessions for one student do not revalidate against the same original state.

`last_attended` is recomputed from all remaining attended/late entries. If the
latest attended row is corrected to `No show` or `Canceled`, it moves back to the
previous attended date. A row missing from a later file never deletes or cancels
anything.

## Commit recheck

Every row stores the current target snapshot at preview time. On approval the
commit path re-reads the target and compares the relevant fields:

- Attendance: attendance history and `students.last_attended`.
- Subscription: status, subscription source fields, ended date and reason.
- New subscription: checks that the subscription ID did not appear after preview.

If the target changed, the row is marked `review` with `target_changed` and is not
overwritten. New enrollments are written only with explicit approval, only to an
existing student, and without lesson day/time, instructor or calendar fields.

## Reuse and provider profiles

The Agent Link, staged review, approval and commit-recheck flow is provider-neutral.
The current parser, status map and family-field assumptions are Opus1-specific.

Do not fork the importer for each academy. Add a provider profile that supplies:

- source name and CSV header requirements
- student external-ID field
- account-holder/payer fields
- attendance source-key fields
- subscription and attendance status mapping
- pending/on-hold/ended policy
- date formats and export window
- service/class matching fields
- whether new students may be created from subscriptions
- whether ended history is skipped or reviewed

The current profile is `opus1`. A generic CSV profile and other provider adapters
should reuse the same staging, review and commit engine.

Incoming academies should follow one migration pipeline:

1. Export from their current system.
2. Select or create a provider profile.
3. Map columns once.
4. Preview the staged counts and conflicts.
5. Review genuine exceptions.
6. Approve the batch.
7. Re-run with a narrow incremental window.

Until multiple providers are proven, new academies should be onboarded with
assisted mapping rather than a promised universal self-serve importer.

Current limitations:

- The status labels, CSV headers and family fields are still Opus-shaped.
- The dashboard is an admin review surface, not a self-serve mapping wizard.
- The bridge is on-demand; scheduled unattended sync is not implemented.
- Provider-specific profiles and a generic CSV mapper do not exist yet.
- The agent can stage imports but cannot approve them.

## Verification

Synthetic fixtures live in `scripts/security/fixtures/`:

```bash
node --test scripts/security/opus-import.test.cjs
node --test scripts/security/opus-import-commit.test.cjs
node --test scripts/security/opus-import-api.test.cjs
```

The tests cover correction recomputation, missing-row no-op, repeated-file
idempotency, ambiguous matches, Pending/On hold review-only, subscription status
changes, explicit new-enrollment approval, commit target rechecks, runner scope and
no contact/family/billing/message writes.
