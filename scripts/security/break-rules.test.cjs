#!/usr/bin/env node
/* eslint-disable @typescript-eslint/no-require-imports -- Offline break rules. */
/**
 * Required breaks are a rule, not a preference: they come from the location's state, they are
 * reserved, and nothing may be booked over them.
 */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createHarness } = require('./synthetic-harness.cjs')

const load = () => createHarness().load('lib/break-rules.ts')
const H = (hour, minute = 0) => hour * 60 + minute
const total = breaks => breaks.reduce((sum, item) => sum + item.interval.to - item.interval.from, 0)
const breakPolicyFor = state => load().breakPolicyFor(state)
const dayBreaks = (windows, state, busy = []) => load().dayBreaks(windows, state, busy)
const requiredBreaks = (from, to, policy) => load().requiredBreaks([{ from, to }], policy)
const restBreakCount = (hours, policy) => load().restBreakCount(hours, policy)

test('the school\u2019s state decides the rule set, and an unknown state invents nothing', () => {
  assert.equal(breakPolicyFor('CA').jurisdiction, 'CA')
  assert.equal(breakPolicyFor('California').jurisdiction, 'CA')
  assert.equal(breakPolicyFor('co').jurisdiction, 'CO')
  const none = breakPolicyFor('')
  assert.equal(none.jurisdiction, 'none')
  assert.equal(requiredBreaks(H(9), H(21), none).length, 0)
  // It says why, rather than pretending the day needs no breaks.
  assert.match(none.note, /no state set/i)
  const unset = dayBreaks([{ from: H(9), to: H(21) }], 'ZZ')
  assert.equal(unset.policy.jurisdiction, 'none')
  assert.equal(unset.breaks.length, 0)
})

test('California: a 30-minute meal from five hours, before the end of the fifth', () => {
  const california = breakPolicyFor('CA')
  // The school rulebook reads "5 or more hours", so five exactly owes the meal.
  const five = requiredBreaks(H(12), H(17), california)
  assert.equal(five.filter(item => item.kind === 'meal').length, 1)
  // Just under five owes nothing to eat.
  assert.equal(requiredBreaks(H(12), H(14, 50), california).filter(item => item.kind === 'meal').length, 0)
  const over = requiredBreaks(H(12), H(18), california)
  const meal = over.find(item => item.kind === 'meal')
  assert.equal(meal.interval.to - meal.interval.from, 30)
  assert.ok(meal.interval.to <= H(17), `meal ${meal.interval.from}-${meal.interval.to} must end by 17:00`)
})

test('California: a second meal over ten hours, and a third rest past ten', () => {
  const california = breakPolicyFor('CA')
  const long = requiredBreaks(H(12), H(24), california)
  assert.equal(long.filter(item => item.kind === 'meal').length, 2)
  // Three and a half hours earns the first rest, six the second, ten and a half the third, fourteen the
  // fourth. Nothing below three and a half: the Division's floor.
  assert.deepEqual([15, 10.5, 8, 6, 5, 3.5, 3, 2].map(hours => restBreakCount(hours, california)), [4, 3, 2, 1, 1, 1, 0, 0])
  // Twelve hours owes three rests and two lunches. The law sets no cap on the count.
  const twelve = requiredBreaks(H(12), H(24), california)
  assert.equal(twelve.filter(item => item.kind === 'rest').length, 3)
  assert.equal(total(twelve), 2 * 30 + 3 * 10)
})

test('a rest is due at the four-hour mark, and never runs past the end of the shift', () => {
  const california = breakPolicyFor('CA')
  // Working nonstop 16:00–20:00 owes a rest at 20:00 — the one moment it is owed is the moment they
  // leave, so it is the last ten minutes of the shift rather than ten minutes after it ends.
  const four = load().requiredBreaks([{ from: H(16), to: H(20) }], california).filter(item => item.kind === 'rest')
  assert.equal(four.length, 1)
  assert.equal(four[0].interval.from, H(19, 50))
  assert.equal(four[0].interval.to, H(20))
  // The same person working on until 21:00 still takes it at 20:00, not pushed to the middle.
  const five = load().requiredBreaks([{ from: H(16), to: H(21) }], california).filter(item => item.kind === 'rest')
  assert.equal(five[0].interval.from, H(20))
  // Eight hours earns two rests; the meal takes its half hour first, so the first rest follows at 20:30,
  // and the second — due at the eighth hour, which is when the shift ends — closes the day.
  const eight = load().requiredBreaks([{ from: H(16), to: H(24) }], california).filter(item => item.kind === 'rest')
  assert.deepEqual([...eight.map(item => item.interval.from)], [H(20, 30), H(23, 50)])
})

test('a waived 10-minute break is not scheduled; Cohen waives the rests and keeps the lunch', () => {
  // Cohen's real day: front desk 11:30–15:00, lunch, front desk 15:30–19:00. Seven hours is more than
  // six, so the rulebook owes him a lunch and two rests — but he asked to waive the rests.
  const busy = [{ from: H(11, 30), to: H(15) }, { from: H(15, 30), to: H(19) }]
  const earned = load().requiredBreaks(busy, breakPolicyFor('CA'))
  assert.deepEqual([...earned.map(item => item.kind)], ['meal', 'rest', 'rest'])
  const waived = load().requiredBreaks(busy, breakPolicyFor('CA'), { waivesRests: true })
  assert.deepEqual([...waived.map(item => item.kind)], ['meal'])
  assert.equal(waived[0].interval.from, H(15))
  assert.equal(waived[0].interval.to, H(15, 30))
})

test('a waived lunch is still given once the day runs past six hours', () => {
  const california = breakPolicyFor('CA')
  // Five hours, lunch waived: no meal — the rest is still owed, so only the meal is dropped.
  const short = load().requiredBreaks([{ from: H(12), to: H(17) }], california, { waivesMeals: true })
  assert.equal(short.filter(item => item.kind === 'meal').length, 0)
  assert.equal(short.filter(item => item.kind === 'rest').length, 1)
  // Eight hours, lunch waived: the lunch is still owed, and so are the two rests.
  const long = load().requiredBreaks([{ from: H(12), to: H(20) }], california, { waivesMeals: true })
  assert.deepEqual([...long.map(item => item.kind)], ['meal', 'rest', 'rest'])
  assert.match(long[0].label, /still owed past six hours/)
})

test('Colorado is the same thresholds from its own order, with no fixed deadline for the meal', () => {
  const colorado = breakPolicyFor('CO')
  const breaks = requiredBreaks(H(12), H(18), colorado)
  // Six hours owes the meal and one rest under Colorado's own thresholds.
  assert.equal(total(breaks), 30 + 10)
  assert.match(breaks.find(item => item.kind === 'meal').citation, /Colorado/)
  // No due-by hour: the meal may sit later in the day, where California's fifth hour would forbid it.
  const longDay = [{ from: H(12), to: H(23) }]
  const late = load().requiredBreaks(longDay, colorado).find(item => item.kind === 'meal')
  const california = load().requiredBreaks(longDay, breakPolicyFor('CA')).find(item => item.kind === 'meal')
  assert.equal(late.place.to, H(23))
  assert.equal(california.place.to, H(17))
})

test('an hour of work owes no break, however long the availability is', () => {
  // The case that started this: 14:00–21:00 of availability, one hour actually booked.
  const one = dayBreaks([{ from: H(14), to: H(21) }], 'CA', [{ from: H(17), to: H(18) }])
  assert.equal(one.breaks.length, 0)
  // Two and a half hours still owes nothing: a rest is earned by four full hours of work.
  const half = dayBreaks([{ from: H(14), to: H(21) }], 'CA', [{ from: H(15), to: H(17, 30) }])
  assert.equal(half.breaks.length, 0)
  // Four hours earns exactly one, and no meal.
  const four = dayBreaks([{ from: H(14), to: H(21) }], 'CA', [{ from: H(14), to: H(18) }])
  assert.equal(four.breaks.length, 1)
  assert.equal(four.breaks[0].kind, 'rest')
})

test('a break moves off a lesson instead of landing on top of it', () => {
  const california = breakPolicyFor('CA')
  // Six hours of scheduled work with two free hours after the fourth hour.
  const busy = [{ from: H(14), to: H(18) }, { from: H(20), to: H(22) }]
  const { breaks } = dayBreaks([{ from: H(14), to: H(22) }], 'CA', busy)
  for (const item of breaks) {
    if (item.conflict) continue // flagged breaks are drawn where they were due, in red
    for (const lesson of busy) {
      assert.ok(item.interval.to <= lesson.from || item.interval.from >= lesson.to, `${item.label} ${item.interval.from}-${item.interval.to} must not overlap ${lesson.from}-${lesson.to}`)
    }
  }
  assert.equal(breaks.filter(item => item.kind === 'meal').length, 1)
  assert.equal(breaks.filter(item => item.conflict).length, 0)
  assert.equal(california.jurisdiction, 'CA')
})

test('rests land on the four-, eight- and twelve-hour marks and never sit inside a meal', () => {
  // Twelve hours, both meals, three rests: at the fourth, eighth and twelfth hours worked. The last is
  // due at the moment the shift ends, so it is its final ten minutes.
  const breaks = load().requiredBreaks([{ from: H(12), to: H(24) }], breakPolicyFor('CA'))
  const rests = breaks.filter(item => item.kind === 'rest')
  assert.deepEqual([...rests.map(item => item.interval.from)], [H(16), H(20), H(23, 50)])
  for (const rest of rests) {
    for (const meal of breaks.filter(item => item.kind === 'meal')) {
      assert.ok(rest.interval.to <= meal.interval.from || rest.interval.from >= meal.interval.to, 'a rest must not sit inside the meal')
    }
  }
})

test('two breaks never take the same minutes, and a day with no room is flagged', () => {
  const roomy = dayBreaks([{ from: H(14), to: H(21) }], 'CA', [{ from: H(14), to: H(16) }, { from: H(18), to: H(21) }])
  const spans = roomy.breaks.map(item => `${item.interval.from}-${item.interval.to}`)
  assert.equal(new Set(spans).size, spans.length)
  // Back-to-back teaching with no gap at all: every break is reported, all flagged as not fitting.
  const full = dayBreaks([{ from: H(9), to: H(18) }], 'CA', [{ from: H(9), to: H(18) }])
  assert.ok(full.breaks.length > 0)
  assert.equal(full.breaks.every(item => item.conflict), true)
})

test('a day too tight to place anything is shown, not silently dropped', () => {
  // Ten hours of teaching with a single ten-minute hole: the meal cannot fit.
  const busy = [{ from: H(9), to: H(14) }, { from: H(14, 10), to: H(19) }]
  const { breaks } = dayBreaks([{ from: H(9), to: H(19) }], 'CA', busy)
  const meal = breaks.find(item => item.kind === 'meal')
  assert.ok(meal, 'the meal is still reported')
  assert.equal(meal.conflict, true, 'and marked as not fitting')
})

test('a break is paid or not as the rule says, and the day is reserved end to end', () => {
  // Four hours in the morning earn a rest; the lunch follows, and nothing leaves the day.
  const { policy, breaks } = dayBreaks([{ from: H(8), to: H(17) }], 'CA', [{ from: H(9), to: H(13) }, { from: H(15), to: H(16) }])
  assert.equal(policy.mealPaid, false)
  assert.equal(breaks.find(item => item.kind === 'meal').paid, false)
  assert.equal(breaks.find(item => item.kind === 'rest').paid, true)
  for (const item of breaks) {
    assert.ok(item.interval.from >= H(8) && item.interval.to <= H(17), `${item.label} must fall inside the day`)
    assert.match(item.citation, /California/)
  }
})

test('a second lunch cannot be waived once the day runs past twelve hours', () => {
  const california = breakPolicyFor('CA')
  // Eleven hours: the second lunch falls inside the window a waiver may cover.
  const eleven = load().requiredBreaks([{ from: H(11), to: H(22) }], california, { waivesMeals: true })
  assert.equal(eleven.filter(item => item.kind === 'meal').length, 1)
  // Thirteen hours: the waiver reaches no further than twelve, so both lunches are owed.
  const thirteen = load().requiredBreaks([{ from: H(9), to: H(22) }], california, { waivesMeals: true })
  const meals = thirteen.filter(item => item.kind === 'meal')
  assert.equal(meals.length, 2)
  assert.match(meals[0].label, /still owed past six hours/)
  assert.match(meals[1].label, /still owed past twelve hours/)
})
