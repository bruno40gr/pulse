/* eslint-disable @typescript-eslint/no-require-imports -- Offline admin duty coverage. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createHarness } = require('./synthetic-harness.cjs')
const moduleFile = 'lib/admin-duty-coverage.ts'

const load = () => createHarness().load(moduleFile)
/** The module is loaded in another realm, so compare plain copies, not prototypes. */
const plain = value => JSON.parse(JSON.stringify(value))
const staff = (overrides = {}) => ({ id: 'staff-1', name: 'Ana', dutyIds: [], windows: [{ from: 12 * 60, to: 21 * 60 }], busy: [], ...overrides })

test('free windows subtract teaching and other duties, and drop empty gaps', () => {
  const { freeWindows } = load()
  const day = [{ from: 12 * 60, to: 21 * 60 }]
  assert.deepEqual(plain(freeWindows(day, [])), [{ from: 720, to: 1260 }])
  assert.deepEqual(plain(freeWindows(day, [{ from: 12 * 60, to: 13 * 60 }])), [{ from: 780, to: 1260 }])
  assert.deepEqual(plain(freeWindows(day, [{ from: 13 * 60, to: 14 * 60 }])), [{ from: 720, to: 780 }, { from: 840, to: 1260 }])
  assert.deepEqual(plain(freeWindows(day, [{ from: 12 * 60, to: 21 * 60 }])), [])
  // A lesson outside the working window changes nothing.
  assert.deepEqual(plain(freeWindows(day, [{ from: 8 * 60, to: 9 * 60 }])), [{ from: 720, to: 1260 }])
})

test('opening and closing take their window from the location hours, not from a guess', () => {
  const { dutyWindow } = load()
  const hours = { from: 12 * 60, to: 21 * 60 }
  assert.deepEqual(plain(dutyWindow('Opening', hours, 60)), { from: 720, to: 780 })
  assert.deepEqual(plain(dutyWindow('Closing', hours, 60)), { from: 1200, to: 1260 })
  assert.deepEqual(plain(dutyWindow('Front desk', hours, 60)), { from: 720, to: 1260 })
  assert.equal(dutyWindow('Opening', null), null)
})

test('a verdict explains itself instead of just saying no', () => {
  const { dutyCoverage } = load()
  const window = { from: 12 * 60, to: 13 * 60 }
  const verdicts = dutyCoverage('opening', window, [
    staff({ id: 'a', name: 'Ana' }),
    staff({ id: 'b', name: 'Ben', busy: [{ interval: { from: 11 * 60, to: 13 * 60 }, why: 'lesson cancelled 14:00' }] }),
    staff({ id: 'c', name: 'Cleo', dutyIds: ['front-desk'] }),
    staff({ id: 'd', name: 'Dev', windows: [] }),
    staff({ id: 'e', name: 'Eli', windows: [{ from: 15 * 60, to: 18 * 60 }] }),
  ])
  const by = Object.fromEntries(verdicts.map(item => [item.staffId, item]))
  assert.deepEqual(plain(by.a), plain({ staffId: 'a', name: 'Ana', qualified: true, free: true, reason: 'Free 12:00–21:00' }))
  assert.equal(by.b.free, false)
  assert.match(by.b.reason, /^Busy · lesson cancelled 14:00 11:00–13:00$/)
  assert.equal(by.c.reason, 'Not qualified for this duty')
  assert.equal(by.d.reason, 'Not working that day')
  assert.equal(by.e.reason, 'Only free 15:00–18:00')
})

test('an explicit duty list restricts, and an empty list does not', () => {
  const { dutyCoverage } = load()
  const window = { from: 12 * 60, to: 13 * 60 }
  const restricted = dutyCoverage('closing', window, [staff({ dutyIds: ['closing'] }), staff({ id: 'b', name: 'Ben', dutyIds: ['front-desk'] })])
  assert.deepEqual(plain(restricted.map(item => [item.name, item.qualified])), [['Ana', true], ['Ben', false]])
})
