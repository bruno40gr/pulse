/* eslint-disable @typescript-eslint/no-require-imports -- Synthetic offline source evidence, no database access. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const { createHarness } = require('./synthetic-harness.cjs')
const h = createHarness()
const { readSubscriptionLifecycleEvidence: read } = h.load('lib/subscription-lifecycle-evidence.ts')
const header = 'Id,Client Id,Primary Staff Id,Status,Start Date,End Date,Hold set,Hold Start Date,Hold End Date,Client Name\n'
const subscription = '00000000-0000-0000-0000-000000000011'
const client = '00000000-0000-0000-0000-000000000012'
const staff = '00000000-0000-0000-0000-000000000013'
const row = (options = {}) => `${options.id ?? subscription},${client},${options.staff ?? staff},${options.status ?? 'Active'},5/1/2026 12:00:00 AM,${options.end ?? 'No end'},${options.hold ?? 'true'},12/1/2026 12:00:00 AM,1/1/2027 11:59:59 PM,Synthetic Pupil\n`

test('captures exact hold evidence without classifying freeze or inferring return and timezone', () => {
  const csv = header + row(), evidence = read(csv)
  assert.equal(evidence.version, 1)
  assert.equal(evidence.source_sha256, createHash('sha256').update(csv).digest('hex'))
  assert.equal(evidence.rows[0].source_row, 2)
  assert.equal(evidence.rows[0].raw.ends_at, 'No end')
  assert.equal(evidence.rows[0].raw.hold_ends_at, '1/1/2027 11:59:59 PM')
  assert.equal(evidence.rows[0].raw.hold_set, 'true')
  assert.doesNotMatch(JSON.stringify(evidence), /Synthetic Pupil|timezone|returns_on|frozen/)
  assert.equal(h.getWrites().length, 0)
  assert.equal(h.getQueries().length, 0)
})

test('retains ended and unknown status rows and intraday ends rather than filtering or rounding', () => {
  const evidence = read(header + row({ status: 'Ended', end: '11/19/2026 05:00:00 PM', staff: '' }) + row({ id: '00000000-0000-0000-0000-000000000014', status: 'Unreviewed status', hold: 'unknown' }))
  assert.equal(evidence.rows.length, 2)
  assert.equal(evidence.rows[0].raw.status, 'Ended')
  assert.equal(evidence.rows[0].raw.ends_at, '11/19/2026 05:00:00 PM')
  assert.equal(evidence.rows[0].staff_id, null)
  assert.equal(evidence.rows[1].raw.hold_set, 'unknown')
})

test('fails closed for malformed CSV, missing headers, bad IDs and duplicate IDs across statuses', () => {
  for (const csv of [header + row() + row({ status: 'Ended' }), header + row({ id: 'bad' }), header + row({ staff: 'bad' }), 'Id,Status\nx,Active\n', header + row().trimEnd() + ',extra\n', header + '"unterminated']) {
    assert.throws(() => read(csv), /Invalid|duplicate/)
  }
})

test('snapshot evidence is deterministic but neither filename order nor absent rows authorize changes', () => {
  const csv = header + row()
  assert.equal(read(csv).source_sha256, read(csv).source_sha256)
  assert.notEqual(read(csv).source_sha256, read(csv.replace('No end', '11/30/2026 11:59:59 PM')).source_sha256)
  assert.equal(read(header).rows.length, 0)
  assert.deepEqual(Object.keys(read(header)).sort(), ['rows', 'source_sha256', 'version'])
  assert.equal(h.getQueries().length, 0)
})

test('rejects duplicate headers before CSV header renaming can hide ambiguity', () => {
  assert.throws(() => read(header.replace('Client Name', 'End Date') + row()), /Invalid/)
  assert.throws(() => read(header.replace('Client Name', ' End Date ') + row()), /Invalid/)
})