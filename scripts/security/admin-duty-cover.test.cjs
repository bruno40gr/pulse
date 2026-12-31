#!/usr/bin/env node
/* eslint-disable @typescript-eslint/no-require-imports -- ODE-74 cover shortlists and cancellation visibility tests. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createHarness } = require('./synthetic-harness.cjs')

const plain = value => JSON.parse(JSON.stringify(value))
const H = (hour, minute = 0) => hour * 60 + minute

test('opening and closing windows identify who can open and close without scanning every column', () => {
  const { openingWindow, closingWindow, windowShortlist } = createHarness().load('lib/admin-duty-coverage.ts')
  const hours = { from: H(12), to: H(21) }
  assert.deepEqual(plain(openingWindow(hours)), { from: H(12), to: H(12, 30) })
  assert.deepEqual(plain(closingWindow(hours)), { from: H(20, 30), to: H(21) })

  const roster = [
    { id: 's-open', name: 'Avery', dutyIds: ['d-open'], windows: [{ from: H(12), to: H(17) }], busy: [], phone: '555-0101', email: 'avery@example.com' },
    { id: 's-close', name: 'Blake', dutyIds: ['d-close'], windows: [{ from: H(16), to: H(21) }], busy: [], phone: '555-0102', email: 'blake@example.com' },
    { id: 's-busy', name: 'Casey', dutyIds: ['d-open', 'd-close'], windows: [{ from: H(12), to: H(21) }], busy: [{ interval: { from: H(12), to: H(13) }, why: 'lesson' }] },
  ]

  const openList = plain(windowShortlist(openingWindow(hours), roster, { dutyId: 'd-open' }))
  assert.equal(openList[0].staffId, 's-open')
  assert.equal(openList[0].free, true)
  assert.equal(openList[0].phone, '555-0101')
  assert.equal(openList.find(item => item.staffId === 's-busy').free, false)
  assert.match(openList.find(item => item.staffId === 's-busy').reason, /^Busy · lesson/)
  assert.equal(openList.find(item => item.staffId === 's-close').qualified, false)

  const closeList = plain(windowShortlist(closingWindow(hours), roster, { dutyId: 'd-close' }))
  assert.deepEqual(closeList.filter(item => item.free).map(item => item.staffId), ['s-close', 's-busy'].sort((a, b) => a === 's-close' ? -1 : 1))
})

test('same-day sick cover excludes the absent staff member, ranks free qualified cover first, and preserves contact details', () => {
  const { windowShortlist } = createHarness().load('lib/admin-duty-coverage.ts')
  const roster = [
    { id: 's-sick', name: 'Jordan', dutyIds: ['front'], windows: [{ from: H(13), to: H(18) }], busy: [], phone: '555-0199' },
    { id: 's-free', name: 'Morgan', dutyIds: ['front'], windows: [{ from: H(13), to: H(18) }], busy: [], phone: '555-0103', email: 'morgan@example.com', freedSlots: [{ from: H(14), to: H(15), reason: 'Freed by late cancellation', late: true }] },
    { id: 's-unqual', name: 'Riley', dutyIds: ['gear'], windows: [{ from: H(13), to: H(18) }], busy: [] },
  ]
  const list = plain(windowShortlist({ from: H(14), to: H(15) }, roster, { dutyId: 'front', excludeStaffId: 's-sick' }))
  assert.equal(list.some(item => item.staffId === 's-sick'), false)
  assert.equal(list[0].staffId, 's-free')
  assert.equal(list[0].free, true)
  assert.equal(list[0].phone, '555-0103')
  assert.equal(list[0].email, 'morgan@example.com')
  assert.equal(list[0].freedLate, true)
  assert.match(list[0].reason, /Freed by late cancellation/)
  assert.equal(list[1].qualified, false)
})

test('loadDutyDay surfaces late-cancelled slots with reasons, staff contact info, opening/closing, and event shortlists', async () => {
  const { loadDutyDay } = createHarness().load('lib/admin-duty-day.ts')
  const staffA = '11111111-1111-4111-8111-111111111111'
  const staffB = '22222222-2222-4222-8222-222222222222'
  const date = '2026-12-08' // Tuesday

  const workspace = {
    state: {
      setup: {
        locations: [{ id: 'loc-1', values: { state: 'CA', hours: JSON.stringify([{ day: 1, open: '12:00', close: '20:00' }]) } }],
        adminResponsibilities: [
          { id: 'duty-open', values: { name: 'Opening', enabled: 'Yes' } },
          { id: 'duty-close', values: { name: 'Closing', enabled: 'Yes' } },
        ],
        teachers: [
          { id: staffA, values: { name: 'Elena Diaz', locationIds: JSON.stringify(['loc-1']), adminResponsibilityIds: JSON.stringify(['duty-open', 'duty-close']), availability: JSON.stringify([{ day: 1, from: H(12), to: H(20) }]) } },
          { id: staffB, values: { name: 'Marco Silva', locationIds: JSON.stringify(['loc-1']), adminResponsibilityIds: JSON.stringify(['duty-close']), availability: JSON.stringify([{ day: 1, from: H(14), to: H(20) }]) } },
        ],
      },
    },
  }

  const fakeClient = {
    from(table) {
      if (table === 'academy_workspaces') {
        return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: workspace, error: null }) }) }) }
      }
      if (table === 'operational_calendar_occurrences') {
        return {
          select: () => ({
            eq: () => ({
              eq: async () => ({
                data: [
                  { id: 'occ-active', teacher_person_id: staffB, wall_start: '2026-12-08 15:00:00', duration_minutes: 60, status: 'confirmed', source_evidence: {} },
                  { id: 'occ-late', teacher_person_id: staffA, wall_start: '2026-12-08 15:00:00', duration_minutes: 30, status: 'cancelled', source_evidence: {} },
                ],
                error: null,
              }),
            }),
          }),
        }
      }
      if (table === 'people') {
        return {
          select: () => ({
            eq: () => ({
              in: async () => ({
                data: [
                  { id: staffA, phone: '555-1001', email: 'elena@example.com' },
                  { id: staffB, phone: '555-1002', email: 'marco@example.com' },
                ],
                error: null,
              }),
            }),
          }),
        }
      }
      throw new Error(`Unexpected table ${table}`)
    },
    async rpc(name) {
      if (name === 'operational_admin_gateway') return { data: { assignments: [] }, error: null }
      if (name === 'duty_day_context') {
        return {
          data: {
            cancellations: [
              { occurrence_id: 'occ-late', teacher_person_id: staffA, wall_start: '2026-12-08 15:00:00', duration_minutes: 30, changed_at: '2026-12-08T12:30:00Z', reason: 'Same-day parent cancellation', is_late: true },
            ],
            events: [
              { id: 'evt-1', name: 'Winter Recital Rehearsal', event_type_name: 'Recital', location_id: 'loc-1', starts_at: '15:00:00', duration_minutes: 60, minimum_staff: 1 },
            ],
          },
          error: null,
        }
      }
      return { data: null, error: null }
    },
  }

  const day = plain(await loadDutyDay({ client: fakeClient, tenantId: '00000000-0000-0000-0000-000000000001', actor: staffA, date }))

  // Opening & closing verdicts
  assert.equal(day.opening.verdicts[0].staffId, staffA)
  assert.equal(day.opening.verdicts[0].free, true)
  assert.equal(day.opening.verdicts[0].phone, '555-1001')
  assert.equal(day.closing.verdicts.filter(item => item.free).length, 2)

  // Late cancellation freed slot surfaced with reason
  assert.equal(day.cancellations.length, 1)
  assert.equal(day.cancellations[0].staffName, 'Elena Diaz')
  assert.equal(day.cancellations[0].late, true)
  assert.match(day.cancellations[0].reason, /Late cancellation/)

  // Event staffing shortlist: Elena is free (her 15:00 lesson was late-cancelled), Marco is busy teaching 15:00–16:00
  assert.equal(day.events.length, 1)
  assert.equal(day.events[0].name, 'Winter Recital Rehearsal')
  assert.equal(day.events[0].verdicts[0].staffId, staffA)
  assert.equal(day.events[0].verdicts[0].free, true)
  assert.equal(day.events[0].verdicts[0].freedLate, true)
  assert.equal(day.events[0].verdicts[1].staffId, staffB)
  assert.equal(day.events[0].verdicts[1].free, false)
  assert.match(day.events[0].verdicts[1].reason, /Busy · lesson/)
})
