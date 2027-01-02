const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const source = fs.readFileSync(path.join(__dirname, '../../lib/academy/parent-lesson-client.ts'), 'utf8')
const strip = require('node:module').stripTypeScriptTypes
const js = strip ? strip(source) : require('typescript').transpileModule(source, { compilerOptions: { module: 99, target: 99 } }).outputText
const client = import('data:text/javascript;base64,' + Buffer.from(js).toString('base64'))
const lesson = { occurrenceId: 'occurrence-1', options: { version: 'a'.repeat(64), move: true, cancel: true } }
const quote = { ok: true, lesson: lesson.occurrenceId, changeType: 'move', scope: 'one_time', proposedStart: '2027-01-04T16:30', version: lesson.options.version }
test('bulk reviews verify the exact occurrence and only submit the confirmed one-time quote', async () => {
  const { reviewParentChange, submitParentChange } = await client
  const calls = []
  const changes = { tenant: 'fictional', refresh() {}, transport: async (endpoint, body) => {
    calls.push({ endpoint, body })
    return Response.json(body.action === 'preview' ? quote : { ok: true, request: { occurrenceId: lesson.occurrenceId, clientRequestId: body.clientRequestId, status: 'completed' } })
  } }
  const checked = await reviewParentChange(changes, lesson, 'move', quote.proposedStart)
  const saved = await submitParentChange(changes, lesson, checked, 'idempotency-token')
  assert.equal(saved.status, 'completed')
  assert.deepEqual(calls.map(row => row.endpoint), ['lesson-changes', 'lesson-changes'])
  assert.equal(calls[1].body.scope, 'one_time')
  assert.equal(calls[1].body.version, quote.version)
  assert.equal(calls[1].body.clientRequestId, 'idempotency-token')
})
test('mismatched review and unverified or stale result cannot report success', async () => {
  const { reviewParentChange, submitParentChange } = await client
  const changes = { tenant: 'fictional', refresh() {}, transport: async () => Response.json({ ...quote, lesson: 'unrelated' }) }
  await assert.rejects(reviewParentChange(changes, lesson, 'move', quote.proposedStart))
  changes.transport = async () => Response.json({ ok: true, request: { occurrenceId: 'unrelated', clientRequestId: 'token', status: 'completed' } })
  await assert.rejects(submitParentChange(changes, lesson, quote, 'token'))
  changes.transport = async () => Response.json({ ok: false, error: 'Schedule changed.' }, { status: 409 })
  await assert.rejects(submitParentChange(changes, lesson, quote, 'token'), /Schedule changed/)
})
test('cancellation reviews do not accept a proposed time and pending is not completed', async () => {
  const { reviewParentChange, submitParentChange } = await client
  const cancelQuote = { ...quote, changeType: 'cancel', proposedStart: null }
  const changes = { tenant: 'fictional', refresh() {}, transport: async (endpoint, body) => {
    assert.equal(body.proposedStart, null)
    return Response.json(body.action === 'preview' ? cancelQuote : { ok: true, request: { occurrenceId: lesson.occurrenceId, clientRequestId: body.clientRequestId, status: 'pending' } })
  } }
  const checked = await reviewParentChange(changes, lesson, 'cancel', null)
  assert.equal((await submitParentChange(changes, lesson, checked, 'token')).status, 'pending')
})
