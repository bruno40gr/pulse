/* eslint-disable @typescript-eslint/no-require-imports -- Pure guard and source contracts. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { createHarness } = require('./synthetic-harness.cjs')

const autoApply = createHarness().load('lib/opus-import/auto-apply.ts')

function source(relative) {
  return fs.readFileSync(path.join(__dirname, '../..', relative), 'utf8')
}

const agentRoute = source('app/api/agent/import/route.ts')
const schedule = source('lib/opus-import/schedule.ts')
const migration = source('supabase/migrations/202612030400_opus_import_auto_apply.sql')

function blocker(overrides) {
  return autoApply.autoApplyBlocker({ total: 400, review: 2, createEnrollments: 3, createOneOffContacts: 0, previousAppliedTotal: 410, ...overrides })
}

test('an ordinary export applies without a human', () => {
  assert.equal(blocker({}), null)
  assert.equal(blocker({ review: 5, total: 400 }), null)
})

test('too many undecided rows holds the whole export', () => {
  assert.match(blocker({ total: 100, review: 16 }), /16 of 100 rows need a person/)
  // A couple of review rows in a big file is normal and does not block.
  assert.equal(blocker({ total: 1000, review: 2 }), null)
})

test('a suspiciously small export looks truncated and is held', () => {
  assert.match(blocker({ total: 120, previousAppliedTotal: 400 }), /looks incomplete/)
  // Small files are compared only once they were large enough to be meaningful.
  assert.equal(blocker({ total: 4, previousAppliedTotal: 12 }), null)
  assert.equal(blocker({ total: 400, previousAppliedTotal: null }), null)
})

test('a burst of brand-new enrollments waits for a person', () => {
  assert.match(blocker({ createEnrollments: 21 }), /21 new enrollments/)
  assert.equal(blocker({ createEnrollments: 20 }), null)
})

test('a burst of one-off contacts is held separately and says so', () => {
  assert.match(blocker({ createOneOffContacts: 6 }), /6 new one-off contacts/)
  assert.equal(blocker({ createOneOffContacts: 5 }), null)
  // Each cap names what it counts, so a held notice is never mislabelled.
  assert.doesNotMatch(blocker({ createOneOffContacts: 6 }), /enrollment/)
})

test('an empty export applies nothing', () => {
  assert.match(blocker({ total: 0 }), /no rows/)
})

test('only a pending export is ever applied', () => {
  const body = source('lib/opus-import/auto-apply.ts')
  assert.match(body, /batch\.status !== 'awaiting_review'/)
  // Review rows are never applied, even here.
  assert.match(body, /approveNewEnrollments: true/)
  assert.match(body, /reason: 'import\.held'/)
  assert.match(body, /reason: 'import\.applied'/)
  assert.match(body, /deduplicationKey: `import\.applied:\$\{input\.batchId\}`/)
})

test('the tenant setting decides, and a failure never loses the export', () => {
  const engine = source('lib/opus-import/auto-apply.ts')
  assert.match(engine, /if \(!schedule\.autoApply\) return null/)
  assert.match(engine, /The export is staged and unchanged\./)
  assert.match(agentRoute, /export const maxDuration = 300/)
  assert.match(agentRoute, /auto_apply: applied/)
})

test('a signed-in upload uses the same path as a token upload', () => {
  const adminRoute = source('app/api/imports/opus/route.ts')
  assert.match(adminRoute, /const runner = await authenticateImportRunner\(request\)/)
  assert.match(adminRoute, /const access = await requireImportAdministrator\(request\)/)
  assert.match(adminRoute, /uploader = \{ tenantId: access\.tenantId, tokenId: null \}/)
  assert.match(adminRoute, /Cross-origin uploads are not allowed\./)
  assert.match(adminRoute, /await stageImport\(\{/)
  assert.match(adminRoute, /await attemptAutoApply\(uploader\.tenantId, staged\.batchId\)/)
  // The browser upload can never approve or commit on its own.
  assert.doesNotMatch(adminRoute, /commitImportBatch|approve/)
  // A batch with no token is reported as a browser upload, not a manual one.
  assert.match(adminRoute, /const source = !batch\.uploaded_by_token_id \? 'browser'/)
})

test('editing the schedule cannot silently switch unattended apply off', () => {
  assert.match(schedule, /if \(Object\.hasOwn\(raw, 'auto_apply'\) \|\| Object\.hasOwn\(raw, 'autoApply'\)\) payload\.auto_apply = schedule\.autoApply/)
  assert.match(schedule, /autoApply: false,/)
  assert.match(schedule, /autoApply: value\.auto_apply === true \|\| value\.autoApply === true/)
})

test('the schema stores the setting and the notice reasons', () => {
  assert.match(migration, /ADD COLUMN IF NOT EXISTS auto_apply boolean NOT NULL DEFAULT false/)
  assert.match(migration, /'import\.applied'/)
  assert.match(migration, /'import\.held'/)
})
