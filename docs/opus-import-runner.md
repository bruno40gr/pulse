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
