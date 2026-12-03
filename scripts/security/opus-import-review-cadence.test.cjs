/* eslint-disable @typescript-eslint/no-require-imports -- Source contracts for the review cadence. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

function source(relative) {
  return fs.readFileSync(path.join(__dirname, '../..', relative), 'utf8')
}

const stage = source('lib/opus-import/stage.ts')
const commit = source('lib/opus-import/commit.ts')
const approveRoute = source('app/api/imports/opus/[id]/approve/route.ts')
const agentRoute = source('app/api/agent/import/route.ts')
const importsClient = source('app/dashboard/imports/ImportsClient.tsx')
const watch = source('lib/opus-import/watch.ts')
const watchRoute = source('app/api/internal/opus-import-watch/route.ts')
const migration = source('supabase/migrations/202612030300_opus_import_supersede.sql')

test('a newer export supersedes older pending exports of the same report only', () => {
  assert.match(stage, /export async function supersedeImportBatches/)
  const supersede = stage.slice(stage.indexOf('export async function supersedeImportBatches'), stage.indexOf('/** Stage only.'))
  assert.match(supersede, /\.eq\('status', 'awaiting_review'\)/)
  assert.match(supersede, /\.neq\('id', input\.keepBatchId\)/)
  assert.match(supersede, /\.eq\('report_type', input\.reportType\)/)
  assert.match(supersede, /status: 'superseded'/)
  // A committed or in-flight batch is never touched.
  assert.doesNotMatch(supersede, /committed|committing/)
})

test('superseding happens only after the new rows are stored', () => {
  const rowsWritten = stage.indexOf("from('opus_import_rows')")
  const superseded = stage.indexOf('await supersedeImportBatches({ tenantId: input.tenantId')
  assert.ok(rowsWritten > -1 && superseded > -1)
  assert.ok(superseded > rowsWritten, 'a failed stage must not displace the batch the owner can still approve')
})

test('a replaced or out-of-date export can never be committed', () => {
  assert.match(commit, /batch\.status === 'superseded'/)
  assert.match(commit, /This export was replaced by a newer one/)
  const guard = commit.indexOf("batch.status === 'superseded'")
  const setCommitting = commit.indexOf("update({ status: 'committing' })")
  assert.ok(guard > -1 && setCommitting > -1 && guard < setCommitting)
  // The newest pending export of the same report is the only approvable one.
  assert.match(commit, /\.eq\('status', 'awaiting_review'\)/)
  assert.match(commit, /\.neq\('id', input\.batchId\)/)
})

test('approval answers 409 instead of silently applying a stale export', () => {
  assert.match(approveRoute, /status: 409/)
  assert.match(approveRoute, /This export was replaced by a newer one/)
})

test('a retried upload still promotes its own batch over older pending exports', () => {
  assert.match(agentRoute, /import \{ findExistingImportBatch, stageImport, supersedeImportBatches \}/)
  const branch = agentRoute.slice(agentRoute.indexOf('if (existing) {'))
  assert.match(branch, /existing\.status === 'awaiting_review'/)
  assert.match(branch, /supersedeImportBatches\(\{ tenantId: credential\.tenantId, reportType: credential\.reportType, keepBatchId: existing\.batchId \}\)/)
})

test('the review screen says replaced and offers no approval', () => {
  assert.match(importsClient, /if \(status === 'superseded'\) return 'Replaced'/)
  assert.match(importsClient, /disabled=\{approving \|\| review\.batch\.status === 'committing' \|\| review\.batch\.status === 'superseded'\}/)
  assert.match(importsClient, /A newer export replaced this one\. Review the latest import instead\./)
})

test('silence is measured from the last due run with a grace period', () => {
  assert.match(watch, /IMPORT_RUN_GRACE_MS = 45 \* 60 \* 1000/)
  assert.match(watch, /previousImportRun\(schedule, now\)/)
  assert.match(watch, /gracePassed && \(!lastUploadAt \|\| new Date\(lastUploadAt\)\.getTime\(\) < new Date\(dueAt\)\.getTime\(\)\)/)
})

test('a silent runner reaches Owner and Admin once per day and changes nothing else', () => {
  const notify = source('lib/opus-import/notify.ts')
  assert.match(watch, /reason: 'import\.missed_run'/)
  assert.match(watch, /deduplicationKey: `import\.missed_run:\$\{day\}`/)
  assert.match(watch, /input\.dueAt\.slice\(0, 10\)/)
  assert.match(notify, /\.in\('key', \['owner', 'admin'\]\)/)
  assert.match(notify, /link: '\/dashboard\/imports'/)
  // A watcher must never stage or apply an import.
  assert.doesNotMatch(watch, /commitImportBatch|stageImport/)
})

test('the silence check requires a real scheduler secret', () => {
  assert.match(watchRoute, /process\.env\.CRON_SECRET/)
  assert.match(watchRoute, /secret\.length < 32/)
  assert.match(watchRoute, /timingSafeEqual/)
  assert.match(watchRoute, /\.eq\('enabled', true\)/)
  assert.doesNotMatch(watchRoute, /commitImportBatch|approveImport|stageImport\(/)
})

test('the schema accepts a replaced export and an import alert', () => {
  assert.match(migration, /'superseded'/)
  assert.match(migration, /opus_import_batches_latest_pending/)
  assert.match(migration, /'import\.missed_run'/)
  // Constraint names are discovered, not guessed, so the change cannot silently no-op.
  assert.match(migration, /FROM pg_constraint con/)
  assert.match(migration, /DROP CONSTRAINT %I/)
})
