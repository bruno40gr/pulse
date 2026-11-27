/* eslint-disable @typescript-eslint/no-require-imports -- Offline shared enrollment contracts. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync, readdirSync } = require('node:fs')
const { resolve } = require('node:path')
const { createHarness } = require('./synthetic-harness.cjs')
const read = file => readFileSync(resolve(__dirname, '../..', file), 'utf8')

test('shared editor and domain have no dependency on Beta runtime modules', () => {
  for (const dir of ['components/enrollment', 'lib/enrollment']) {
    for (const name of readdirSync(resolve(__dirname, '../..', dir))) {
      assert.doesNotMatch(read(`${dir}/${name}`), /@\/beta-source/)
    }
  }
  const adapter = read('beta-source/app/content-studio-prototype/enrollment/StaffEnrollment.tsx')
  assert.match(adapter, /@\/components\/enrollment\/StaffEnrollment/)
  assert.match(adapter, /services=\{props.services \?\? calendar\?\.services\}/)
  assert.doesNotMatch(adapter, /saveLocalEnrollment|useState/)
})

test('legacy Beta model imports resolve to the same canonical objects', () => {
  const h = createHarness()
  for (const name of ['academy-staff-enrollment', 'academy-enrollment-drafts', 'academy-enrollment-pricing', 'academy-enrollment-schedule', 'academy-calendar-layout']) {
    const legacy = h.load(`beta-source/lib/${name}.ts`)
    const canonical = h.load(`lib/enrollment/${name}.ts`)
    for (const key of Object.keys(canonical)) assert.equal(legacy[key], canonical[key], `${name}.${key}`)
  }
  assert.equal(h.load('beta-source/lib/academy-calendar-booking.ts').EnrollmentTimeError, h.load('lib/enrollment/enrollment-errors.ts').EnrollmentTimeError)
})

test('save gate locks synchronously, waits for confirmation and suppresses duplicate callbacks', async () => {
  const { createEnrollmentSaveGate } = createHarness().load('lib/enrollment/enrollment-save.ts')
  const gate = createEnrollmentSaveGate()
  let confirm, calls = 0, completed = false
  const first = gate.run(() => { calls++; return new Promise(resolve => { confirm = resolve }) })
  first.then(() => { completed = true })
  assert.equal(gate.pending, true)
  assert.equal(await gate.run(() => { calls++ }), false)
  assert.equal(calls, 1)
  assert.equal(completed, false)
  confirm()
  assert.equal(await first, true)
  assert.equal(gate.pending, false)
  assert.equal(completed, true)
})

test('synchronous and asynchronous errors propagate without a false confirmation', async () => {
  const { createEnrollmentSaveGate } = createHarness().load('lib/enrollment/enrollment-save.ts')
  for (const asyncError of [false, true]) {
    const gate = createEnrollmentSaveGate(), error = new Error('Save not confirmed')
    await assert.rejects(gate.run(() => { if (asyncError) return Promise.reject(error); throw error }), e => e === error)
    assert.equal(gate.pending, false)
    assert.equal(await gate.run(() => {}), true)
  }
})

test('completion-only hosts are awaited; save-and-close remains distinct from completion', () => {
  const source = read('components/enrollment/StaffEnrollment.tsx')
  assert.match(source, /const complete = onComplete \|\| onSaveAndClose/)
  assert.match(source, /await persist\(\(\) => complete\(saveLocalEnrollment\(draft, native \? services \|\| \[\] : undefined\)/)
  assert.match(source, /persist\(\(\) => onSaveAndClose\(draft, step, reviewedSteps\)\)/)
  assert.match(source, /fieldset disabled=\{saving\}/)
  assert.match(source, /academyTeachers \?\? \(native \? \[\] : scheduleTeachers\)/)
  assert.doesNotMatch(source, /academyTeachers\?\.length/)
})
test('the native host publishes only after a confirmed receipt and Contacts refreshes from it', () => {
  const host = read('components/enrollment/NativeEnrollmentHost.tsx')
  const reconcile = host.slice(host.indexOf('async function reconcile'), host.indexOf('async function apply'))
  assert.ok(reconcile, 'reconcile exists')
  assert.match(reconcile, /validNativeResult\(status\.result, p!, false\)/)
  assert.match(reconcile, /publish\(tenantId, status\.result\)/)
  // A successful HTTP apply alone never becomes confirmed UI state.
  assert.doesNotMatch(host.slice(host.indexOf('async function apply'), host.indexOf('async function reconcile')), /setSaved\(/)
  assert.match(host, /await reconcile\(\)/)
  const contacts = read('app/dashboard/contacts/page.tsx')
  assert.match(contacts, /const ENROLLMENT_PATH = '\/dashboard\/enrollment'/)
  assert.match(contacts, /window\.addEventListener\(nativeEnrollmentEvent, refresh\)/)
  assert.match(contacts, /window\.addEventListener\(subscriptionScheduleEvent, refresh\)/)
  assert.match(contacts, /setContacts\(rows\)/)
})

test('Contacts refresh scopes window and broadcast messages and ignores stale or unmounted responses', async () => {
  const ts = require('typescript')
  const source = read('app/dashboard/contacts/page.tsx')
  const marker = source.indexOf('const enrollmentChannel =')
  const start = source.lastIndexOf('  useEffect(() => {', marker)
  const end = source.indexOf('  }, [tenantId, simulated])', marker) + '  }, [tenantId, simulated])'.length
  const effect = ts.transpile(source.slice(start, end), { target: ts.ScriptTarget.ES2020 })
  const listeners = new Map(), channels = [], requests = [], updates = [], capabilities = []
  class Broadcast {
    constructor(name) { this.name = name; channels.push(this) }
    close() { this.closed = true }
  }
  let cleanup
  const run = new Function('useEffect', 'simulated', 'tenantId', 'fetch', 'setContacts', 'setCapabilities', 'contactCapabilities', 'window', 'BroadcastChannel', 'nativeEnrollmentEvent', 'subscriptionScheduleEvent', effect)
  run(fn => { cleanup = fn() }, false, 'school-one', (_url, options) => new Promise(resolve => requests.push({ resolve, options })), rows => updates.push(rows), value => capabilities.push(value), () => 'verified', { addEventListener: (name, fn) => listeners.set(name, fn), removeEventListener: name => listeners.delete(name) }, Broadcast, 'enrollment', 'schedule')
  const refresh = listeners.get('enrollment')
  refresh({ detail: { tenantId: 'foreign-school' } })
  refresh({ detail: {} })
  channels[0].onmessage(new MessageEvent('message', { data: { tenantId: 'foreign-school' } }))
  assert.equal(requests.length, 0)
  refresh({ detail: { tenantId: 'school-one' } })
  channels[0].onmessage(new MessageEvent('message', { data: { tenantId: 'school-one' } }))
  assert.equal(requests.length, 2)
  requests[1].resolve({ ok: true, json: async () => ['new roster'] })
  await new Promise(resolve => setImmediate(resolve))
  requests[0].resolve({ ok: true, json: async () => ['old roster'] })
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(updates, [['new roster']])
  assert.deepEqual(capabilities, ['verified'])
  refresh({ detail: { tenantId: 'school-one' } })
  cleanup()
  requests[2].resolve({ ok: true, json: async () => ['after unmount'] })
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(updates, [['new roster']])
  assert.equal(requests[2].options.signal.aborted, true)
  assert.equal(listeners.size, 0)
  assert.ok(channels.every(channel => channel.closed))
})
