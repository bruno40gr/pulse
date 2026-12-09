#!/usr/bin/env node
/* eslint-disable @typescript-eslint/no-require-imports -- Offline duty grouping. */
/**
 * The same day, read by duty instead of by person: who is covering what, and — the reason the view
 * exists — which duties have nobody on them at all.
 */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createHarness } = require('./synthetic-harness.cjs')

const load = () => createHarness().load('lib/admin-duty-day.ts')
const H = (hour, minute = 0) => hour * 60 + minute
const person = (id, name, blocks) => ({ id, name, locationIds: [], windows: [], blocks, gaps: [] })
const duty = (id, name) => ({ id, name })
const block = (dutyId, from, to) => ({ kind: 'duty', dutyId, from, to, label: 'Duty', assignmentId: `${dutyId}-${from}` })

test('a duty column holds every block of that duty, whoever covers it, in time order', () => {
  const staff = [
    person('cohen', 'Cohen Roden', [block('front', H(11, 30), H(15)), block('front', H(15, 30), H(19))]),
    person('isaias', 'Isaias Pallib', [block('front', H(9), H(10))]),
  ]
  const front = load().dutiesByColumn(staff, [duty('front', 'Front desk')])[0]
  assert.equal(front.name, 'Front desk')
  assert.deepEqual(front.blocks.map(item => `${item.from} ${item.personName}`), [`${H(9)} Isaias Pallib`, `${H(11, 30)} Cohen Roden`, `${H(15, 30)} Cohen Roden`])
  // Three blocks covering four and a half hours.
  assert.equal(front.covered, 60 + 210 + 210)
})

test('a duty nobody covers keeps its column, because the hole is the finding', () => {
  const columns = load().dutiesByColumn([person('cohen', 'Cohen Roden', [block('front', H(11, 30), H(15))])], [duty('front', 'Front desk'), duty('cover', 'Cover Admin Break')])
  assert.deepEqual(columns.map(column => column.name), ['Front desk', 'Cover Admin Break'])
  const empty = columns.find(column => column.name === 'Cover Admin Break')
  assert.equal(empty.blocks.length, 0)
  assert.equal(empty.covered, 0)
})

test('only duties belong in a duty column: lessons and breaks stay out of it', () => {
  const staff = [person('cohen', 'Cohen Roden', [
    { kind: 'lesson', from: H(13), to: H(14), label: 'Piano' },
    { kind: 'break', from: H(15), to: H(15, 30), label: '30-minute meal break' },
    block('front', H(11, 30), H(13)),
  ])]
  const front = load().dutiesByColumn(staff, [duty('front', 'Front desk')])[0]
  assert.equal(front.blocks.length, 1)
  assert.equal(front.covered, H(13) - H(11, 30))
})

test('a short gap is filled, never silently refused', () => {
  const H2 = (hour, minute = 0) => hour * 60 + minute
  // Alyssa's real gap on 9 Dec: 18:40–19:00. The board used to place nothing here at all, because the
  // requested length was longer than the gap and the click did nothing.
  const short = load().placementInGap([], H2(18, 40), H2(19))
  assert.equal(short.start, H2(18, 40))
  assert.equal(short.minutes, 20)
  // Ten minutes is still a placement: covering a mandatory break is exactly this long.
  const cover = load().placementInGap([], H2(15), H2(15, 10))
  assert.equal(cover.minutes, 10)
  // Less than a step holds nothing, and says so rather than pretending.
  assert.equal(load().placementInGap([], H2(15), H2(15, 5)), null)
})

test('time choices stay in the gap and End follows the selected Start', () => {
  const { dutyTimeChoices } = load()
  const slot = { from: H(18, 40), to: H(19) }
  const choices = start => JSON.parse(JSON.stringify(dutyTimeChoices(slot, start)))
  assert.deepEqual(choices(H(18, 40)), { starts: [1120, 1130], ends: [1130, 1140] })
  assert.deepEqual(choices(H(18, 50)), { starts: [1120, 1130], ends: [1140] })
  assert.deepEqual(choices(H(18, 30)).ends, [])
  assert.deepEqual(JSON.parse(JSON.stringify(dutyTimeChoices({ from: 1117, to: 1134 }, 1120))), { starts: [1120], ends: [1130] })
})

test('short gaps cannot be placed or swapped to an ordinary duty', () => {
  const { minimumDutyMinutes, fitDutyTimes, placementInGap, dutyTimeChoices } = load()
  for (const to of [1130, 1140]) {
    const slot = { from: 1120, to }
    assert.equal(placementInGap([], slot.from, to, 10, minimumDutyMinutes('front')), null)
    assert.equal(fitDutyTimes(slot, slot.from, to, 'front'), null)
    assert.equal(fitDutyTimes(slot, slot.from, to, 'duty-cover-break').to, to)
  }
  const slot = { from: 1120, to: 1160 }
  assert.equal(dutyTimeChoices(slot, 1120, minimumDutyMinutes('front')).ends.join(','), '1150,1160')
  assert.equal(fitDutyTimes(slot, 1140, 1160, 'front').from, 1130)
})

test('draft bounds intersect the original gap, current availability, and neighbouring drafts', () => {
  const { draftDutySlot } = load()
  const draft = { from: 1120, to: 1130, slot: { from: 1120, to: 1150 } }
  const gaps = [{ from: 1100, to: 1147 }]
  assert.deepEqual(JSON.parse(JSON.stringify(draftDutySlot(draft, gaps, []))), { from: 1120, to: 1140 })
  assert.deepEqual(JSON.parse(JSON.stringify(draftDutySlot(draft, gaps, [{ from: 1130, to: 1140 }]))), { from: 1120, to: 1130 })
  assert.equal(draftDutySlot(draft, gaps, [{ from: 1125, to: 1135 }]), undefined)
})

test('a second placement starts after the first and takes the rest of the gap', () => {
  const H2 = (hour, minute = 0) => hour * 60 + minute
  const first = { from: H2(15), to: H2(15, 30) }
  const second = load().placementInGap([first], H2(15), H2(16))
  assert.equal(second.start, H2(15, 30))
  assert.equal(second.minutes, 30)
  // Nothing left once the gap is covered.
  assert.equal(load().placementInGap([first, { from: H2(15, 30), to: H2(16) }], H2(15), H2(16)), null)
})

test('a gap covered by a staged placement offers nothing to add', () => {
  const H2 = (hour, minute = 0) => hour * 60 + minute
  const gap = { from: H2(16), to: H2(17) }
  // Half covered: the free half is still offered, and starts after the staged block.
  const half = load().freeRanges([gap], [{ from: H2(16), to: H2(16, 30) }])
  assert.deepEqual(half.map(item => `${item.from}-${item.to}`), [`${H2(16, 30)}-${H2(17)}`])
  // Fully covered: nothing is offered under it, which is what caused the overlapping placements.
  assert.equal(load().freeRanges([gap], [{ from: H2(16), to: H2(17) }]).length, 0)
  // A placement elsewhere in the day does not touch this gap.
  assert.deepEqual(load().freeRanges([gap], [{ from: H2(9), to: H2(10) }]).map(item => item.from), [H2(16)])
})
