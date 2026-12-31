import test from 'node:test'
import assert from 'node:assert/strict'
import { createWorkspace, respond, confirm, lessons, lessonRange } from './workspace.mjs'

test('requested time conflicts, comparison and alternatives use the MCP move rules', () => {
  const { school } = createWorkspace()
  const r = respond(school, {}, 'Can we move Sarah’s lesson to Friday at 4?')
  assert.equal(r.text, 'Alex is booked at 4:00 PM. The next opening is Friday at 4:30 PM.')
  assert.equal(lessonRange(r.offer.original), '4:00–4:30 PM')
  assert.equal(lessonRange(r.offer.proposed), '4:30–5:00 PM')
  assert.equal(r.offer.proposed.start, '2027-01-15T16:30')
  assert.deepEqual(r.choices, ['4:45 PM', '5:00 PM'])
  assert.equal(lessons(school)[0].start, r.offer.original.start)
  const next = respond(school, r.context, 'What about 4:45?')
  assert.equal(confirm(school, r.offer).saved, undefined)
  assert.equal(confirm(school, next.offer).saved, true)
  assert.equal(lessons(school)[0].start, '2027-01-15T16:45')
  assert.match(respond(school, {}, 'When is Sarah scheduled?').text, /4:45 PM/)
})
test('no silent booking or change after expiry', () => {
  const { school } = createWorkspace()
  const r = respond(school, {}, 'Sarah Friday at 5', 0)
  assert.equal(respond(school, r.context, 'confirm').saved, undefined)
  assert.match(confirm(school, r.offer, 16 * 60000).text, /expired/)
  assert.equal(lessons(school)[0].start, r.offer.original.start)
})
test('do not offer a break, recurring move or unverified billing', () => {
  const { school } = createWorkspace()
  const r = respond(school, {}, 'Sarah Friday 5:30 pm')
  assert.equal(r.offer.proposed.start, '2027-01-15T18:00')
  assert.doesNotMatch(r.text, /booked/)
  for (const q of ['Every Friday', 'next week', 'how much will they pay?', 'Cancel the lesson'])
    assert.equal(respond(school, r.context, q).offer, undefined)
})
test('a follow-up supplies missing information without losing the time or weekday', () => {
  const { school } = createWorkspace()
  const first = respond(school, {}, 'Move this lesson to Friday at 5')
  assert.deepEqual(first.choices, ['Sarah', 'Leo'])
  const second = respond(school, first.context, 'Sarah')
  assert.equal(second.offer.proposed.start, '2027-01-15T17:00')
  const from = respond(school, {}, 'Move Sarah from Thursday to Friday at 5')
  assert.equal(from.offer.proposed.start, '2027-01-15T17:00')
})

test('switching times keeps the original lesson until the final choice is confirmed', () => {
  const { school } = createWorkspace()
  let choice = respond(school, {}, 'Move Sarah to Friday at 4')
  const original = choice.offer.original.start
  const superseded = []
  for (const value of ['4:45 PM', '5:00 PM', '4:30 PM', '4:45 PM']) {
    superseded.push(choice.offer)
    choice = respond(school, choice.context, value)
    assert.equal(lessons(school)[0].start, original)
  }
  for (const offer of superseded) assert.equal(confirm(school, offer).saved, undefined)
  assert.equal(lessons(school)[0].start, original)
  assert.equal(confirm(school, choice.offer).saved, true)
  assert.equal(lessons(school)[0].start, '2027-01-15T16:45')
})

test('a cost or credit question gets only the requested detail', () => {
  const { school } = createWorkspace()
  const { context } = respond(school, {}, 'Move Sarah to Friday at 4')
  assert.equal(respond(school, context, 'What will this cost?').text, 'This move is free.')
  assert.equal(respond(school, context, 'Does this use a makeup credit?').text, 'This move uses no makeup credit.')
})

test('staff confirmation rejects changed policy, access, conflicts and replay', () => {
  for (const change of [
    school => { school.grants.staff = false },
    school => { school.policy.revision++ },
    school => { school.lessons[2].start = '2027-01-15T16:30' },
    school => { school.lessons[0].revision++ },
  ]) {
    const { school } = createWorkspace()
    const { offer } = respond(school, {}, 'Sarah Friday at 4')
    change(school)
    assert.equal(confirm(school, offer).saved, undefined)
    assert.equal(school.lessons[0].start, offer.original.start)
  }
  const { school } = createWorkspace()
  const { offer } = respond(school, {}, 'Sarah Friday at 4')
  assert.equal(confirm(school, offer).saved, true)
  assert.equal(confirm(school, offer).saved, undefined)
  assert.deepEqual(school.events.map(e => [e.actor, e.status]), [['staff','preview'],['staff','approved']])
})

test('switching to a report withdraws the review and keeps family billing separate', async () => {
  const { topic } = await import('./topic.mjs')
  const { dismiss } = await import('./workspace.mjs')
  const { school } = createWorkspace()
  const { offer } = respond(school, {}, 'Sarah Friday at 4')
  assert.equal(topic('4:45', true), 'schedule')
  assert.equal(topic('How much did we collect last month?', true), 'report')
  assert.equal(topic('How much does Sarah owe?', false), 'individual')
  assert.equal(topic('What will they pay next month?', true), 'individual')
  assert.equal(topic('Split it out by how they paid.', false), 'report')
  dismiss(school, offer)
  assert.equal(confirm(school, offer).saved, undefined)
  assert.equal(school.requests[0].status, 'withdrawn')
})
