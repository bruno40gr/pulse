# Opus1 unattended runner

The runner stages attendance and subscriptions CSVs for human review. It must not approve or commit an import.

## Secrets

Store these in the runner's secret settings, never in source, URLs, logs or chat:

```text
OPUS_BASE_URL=https://app.headlinerma.com
OPUS_ATTENDANCE_TOKEN=<attendance connection token>
OPUS_SUBSCRIPTIONS_TOKEN=<subscriptions connection token>
```

Each connection is scoped to one tenant and one report type. Creating a connection returns its plaintext token once; only its SHA-256 hash is stored.

### Where the token lives

A connection token is long-lived, so the runner needs one durable place to keep it. Any of these is a real secret store, and none of them requires a change to Pulse:

- **Runner on macOS:** the system Keychain.

  ```sh
  security add-generic-password -a opus-runner -s OPUS_ATTENDANCE_TOKEN -w '<token>' -U
  OPUS_ATTENDANCE_TOKEN=$(security find-generic-password -a opus-runner -s OPUS_ATTENDANCE_TOKEN -w)
  ```

- **Scheduled cloud job:** repository or environment secrets, injected as environment variables at run time.
- **Linux host:** a file only the runner account can read.

  ```sh
  install -m 600 /dev/null ~/.config/opus-runner.env
  ```

Never put a token in source, a URL, a log line, a chat message or a screenshot.

A signed-in browser session is not a substitute for a runner credential. It expires unpredictably, it carries a person's whole account instead of one tenant and one report type, it has no per-report scope, and it cannot be revoked from the Connections list.

## Create or replace connections

1. Sign in as an Owner or Admin.
2. Open `https://app.headlinerma.com/dashboard/imports`.
3. Under **Agent access**, choose **Attendance** under **Report**, then click **Create connection**.
4. Copy the token directly into `OPUS_ATTENDANCE_TOKEN`.
5. Choose **Subscriptions**, click **Create connection**, and copy that token into `OPUS_SUBSCRIPTIONS_TOKEN`.
6. Revoke unused or duplicate connections from the **Connections** list.

**Create 20-minute link** is only for a manual, one-off upload. Do not use it for the unattended runner.

## Schedule

The tenant schedule is shared by both reports. Read it with either connection token:

```http
GET /api/agent/import/schedule
Authorization: Bearer <connection token>
```

The response includes `enabled`, `frequency`, `interval_hours`, `times`, `timezone` and `next_run_at` in UTC. Times are Pacific wall times; the current schedule is twice daily at `14:05` and `21:05` America/Los_Angeles.

The schedule does not execute imports. At the next run, the runner should upload both reports.

## Silence is an incident

The owner reviews imports roughly every three days, so a stopped runner must not
wait for that review. `GET /api/internal/opus-import-watch` checks every enabled
schedule against its last due run plus a 45-minute grace period and notifies the
tenant Owner and Admin once per day when nothing was uploaded.

```http
GET /api/internal/opus-import-watch
Authorization: Bearer <CRON_SECRET>
```

It never uploads, approves or commits anything. Schedule it every 15 minutes the
same way the other internal jobs are scheduled (Supabase `pg_cron` + `pg_net`
calling the endpoint with the existing scheduler secret — there is no Vercel cron
configuration). Reuse the deployed scheduler secret; never commit a secret-bearing
scheduling script. A `401` means the secret is missing or shorter than 32
characters.

The runner should also report its own failures — a dead runner cannot warn anyone
itself, which is what the watch endpoint covers.

## Browser upload (when no token can be stored)

If no environment can keep a token, the Imports page accepts the CSV directly from a
signed-in Owner or Admin session. Same endpoint, same rules, no token:

```http
POST https://app.headlinerma.com/api/imports/opus?tenant=<tenant id>
Content-Type: multipart/form-data
Cookie: <the signed-in session>
same-origin request (send Origin; do not send it cross-site)

report_type=attendance
file=<csv>
```

`report_type` is required here, because there is no token to imply it. The response
is the same shape, including `auto_apply`, and the batch is listed with source
**Browser**. This is for a browser that is already signed in as the Owner — the
session is the credential, so it must be kept signed in, and uploads stop if it
expires.


`awaiting_review` means the export is waiting for a human. `superseded` means a
newer export of the same report replaced it; it will never be approved, and the
runner should not retry it. `committed` and `committed_with_errors` are already
applied. A repeated file returns `duplicate: true` with the existing batch.

When the tenant has `auto_apply` on, an upload also applies itself and the response
carries the outcome:

```json
{ "auto_apply": { "applied": true, "result": { "status": "committed" } } }
{ "auto_apply": { "applied": false, "reason": "held", "detail": "…" } }
{ "auto_apply": null }
```

`applied: false` with `reason: "held"` means the export looked wrong and nothing was
written; the Owner is notified and the batch stays staged. `null` means unattended
apply is off for this school. The runner never approves anything, needs no approval
step, and should treat a `held` result as reported, not as a failure to retry.

## Stage an upload

```bash
curl --fail-with-body \
  -X POST "$OPUS_BASE_URL/api/agent/import" \
  -H "Authorization: Bearer $OPUS_ATTENDANCE_TOKEN" \
  -F "file=@attendance.csv"
```

```bash
curl --fail-with-body \
  -X POST "$OPUS_BASE_URL/api/agent/import" \
  -H "Authorization: Bearer $OPUS_SUBSCRIPTIONS_TOKEN" \
  -F "file=@subscriptions.csv"
```

The token fixes the report type. Do not send `report_type`.

A new upload returns `201` with `batch_id`, `status: "awaiting_review"`, `report_type`, `summary`, `duplicate: false` and `mode: "connection"`.

A file whose hash was already staged for the same tenant and report returns `200` with `duplicate: true` and the existing `batch_id`. Failed batches can be retried.

Do not call `/api/imports/opus/{batch_id}/approve`. Approval requires an Owner/Admin session and is a separate human review step.

## Failure handling

- `401`: the connection was revoked or is invalid. Create a new connection and update the runner secret.
- `413`: the CSV exceeds 8 MB.
- `415`: the file is not CSV or the request is not multipart.
- `422`: the CSV is empty or invalid for the report.
- `500`: staging failed; retry the same file later.

Do not log or include the token in error reports.
