/* eslint-disable @typescript-eslint/no-require-imports */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const mod = import('../../lib/agent/reasoning.mjs')
const desk = import('../../lib/agent/desk-plan.mjs')
const policy = { commitments_reviewed_from: '2026-12-01', commitments_reviewed_through: '2027-03-01' }
const query = {
  metric: 'lessons',
  group: 'teacher',
  from: '2026-12-28',
  through: '2027-01-03',
  status: 'scheduled',
  program: 'all',
  format: 'all',
  startHour: 0,
  endHour: 24,
  order: 'most',
  limit: 1,
  focus: 'all',
  row: 1,
}
const lesson = {
  kind: 'lesson',
  date: '2027-01-01',
  teacherId: 'hidden-id',
  teacherName: 'Robin',
  studentIds: ['a', 'b'],
  studentNames: ['Private-A', 'Private-B'],
  room: 'Hidden studio',
  serviceType: 'group',
  program: 'Voice',
  status: 'Scheduled',
  start: '10:30',
  end: '11:00',
}
const calendar = [
  { ...lesson, id: 'a' },
  { ...lesson, id: 'b', date: '2027-01-02' },
  {
    ...lesson,
    id: 'c',
    teacherId: 'hidden-id-2',
    teacherName: 'Jules',
    end: '12:00',
    serviceType: 'private',
    studentIds: ['c'],
    studentNames: ['C'],
  },
  { ...lesson, id: 'd', status: 'Cancelled' },
  { ...lesson, id: 'e', kind: 'event' },
]
const options = {
  question: 'Who is the busiest teacher',
  calendar,
  today: '2027-01-01',
  policy,
  member: 'secret-member',
}
const read = (args) => ({ name: 'lessons', args })
const show = (view = 'single', result = 0, other = result, size = 1) => ({
  name: 'present',
  args: { view, result, other, size },
})
const answer = show()
async function run(steps, changes = {}) {
  const { reason } = await mod
  const payloads = []
  const result = await reason({ ...options, member: Symbol(), ...changes }, async (input) => {
    payloads.push(JSON.parse(input.messages[0].content))
    return steps.shift()
  })
  assert.doesNotMatch(
    JSON.stringify(payloads),
    /secret-member|hidden-id|Robin|Jules|Private-A|Hidden studio|forged/,
  )
  return { ...result, payloads }
}

test('a question about teacher load can start a fresh analysis without naming a report', async () => {
  const { shouldAnalyzeLessons, deskHint } = await desk
  const { sanitizedQuestion } = await mod
  for (const q of [
    options.question,
    'Who is our busiest teacher meaning who has more lessons',
    'Rank our instructors by teaching time',
    'Which tutor has the lightest load?',
    'Compare piano lessons this week and last week',
    'How many different students per teacher?',
    'Who teaches the most private classes on Friday?',
    'What is the breakdown by program?',
  ]) {
    assert.ok(shouldAnalyzeLessons(q), q)
    assert.ok(sanitizedQuestion(q), q)
    assert.notEqual(deskHint(q), 'peak')
  }
  for (const q of [
    'What is our income?',
    'Who is closing Tuesday?',
    'How many rehearsals this week',
    'Which teachers have unmarked attendance?',
    'Move a lesson',
    'How many teachers are available Friday?',
    'What is my balance?',
    'How many trial lessons?',
    'Enroll this student',
    'Go ahead',
  ])
    assert.equal(shouldAnalyzeLessons(q, [query]), false, q)
})
test('the second model turn sees anonymous results and can drill into the first group', async () => {
  const result = await run([
    read(query),
    read({ ...query, group: 'total', metric: 'students', focus: 'first' }),
    show('compare', 0, 1),
  ])
  assert.equal(result.status, 'answered')
  assert.deepEqual(result.payloads[1].results[0].rows, [{ row: 1, ref: 1, value: 2 }])
  assert.match(result.answer, /Robin has the most lessons \(2\)/)
  assert.match(result.answer, /2 distinct students/)
  assert.doesNotMatch(result.answer, /Jules/)
})
test('follow-ups use rechecked parameters and the correct calendar week', async () => {
  const first = await run([read(query), answer])
  const second = await run([], {
    question: 'Uh?',
    prior: first.analysis,
  })
  assert.deepEqual(second.analysis, [[read(query)]])
  assert.equal(second.payloads.length, 0)
  assert.equal(first.payloads[0].monday, '2026-12-28')
  assert.match(second.answer, /group class/)
  const time = { ...query, metric: 'minutes', group: 'total', focus: 'previous' }
  const third = await run([read(time), show('single', 1)], {
    question: 'How many hours did they teach?',
    prior: second.analysis,
  })
  assert.equal(third.payloads[0].priorCount, 1)
  assert.match(third.answer, /1h\nRobin/)
  const last = await run([read({ ...time, from: '2027-01-02' }), show('single', 1)], {
    question: 'And Saturday?',
    prior: third.analysis,
  })
  assert.match(last.answer, /30m\nRobin/)
})
test('different measures, date filters, lower bounds and ties use actual rows', async () => {
  const time = await run([read({ ...query, metric: 'minutes' }), answer])
  assert.match(time.answer, /Jules has the most teaching time \(1h 30m\)/)
  const ties = await run([read({ ...query, through: '2027-01-01' }), answer])
  assert.match(ties.answer, /Jules · 1\nRobin · 1/)
  const canceled = await run([read({ ...query, status: 'cancelled' }), answer])
  assert.match(canceled.answer, /Robin · 1 lesson/)
  const both = await run([
    read({ ...query, group: 'total' }),
    read({ ...query, group: 'total', format: 'group' }),
    show('compare', 0, 1),
  ])
  assert.match(both.answer, /Difference of 1 lesson/)
  const filtered = await run([
    read({ ...query, program: 'voice', format: 'private', group: 'room', startHour: 10, endHour: 11 }),
    answer,
  ])
  assert.match(filtered.answer, /Hidden studio · 1 lesson/)
})
test('fail closed on forged context, unsafe input, invented numbers, unverified periods and incomplete records', async () => {
  const ignored = await run([read(query), answer], { prior: [{ ...query, group: 'forged' }] })
  assert.deepEqual(ignored.payloads[0].results, [])
  for (const question of [
    'Who teaches Robin?',
    'Who is busiest? foo@example.com',
    'How many lessons 555-555-1200?',
  ])
    assert.equal((await run([], { question })).payloads.length, 0)
  for (const step of [
    answer,
    { ...answer, total: 55 },
    read({ ...query, metric: 'delete' }),
    read({ ...query, from: '2026-02-31' }),
    read({ ...query, through: '2027-03-02' }),
    read({ ...query, limit: 500 }),
    read({ ...query, focus: 'previous' }),
    { name: 'mutate', args: query },
  ])
    assert.equal((await run([step, answer])).status, 'unavailable')
  for (const invalid of [{ status: 'Unknown' }, { teacherId: null }, { id: 'a' }])
    assert.equal(
      (
        await run([read(query), answer], {
          calendar: [...calendar, { ...calendar[0], ...invalid, id: invalid.id || 'new' }],
        })
      ).status,
      'unavailable',
    )
  const endless = await run([read(query), read(query), read(query), read(query)])
  assert.equal(endless.status, 'unavailable')
  assert.equal(endless.payloads.length, 4)
})
test('a gap between first and second is computed locally', async () => {
  const result = await run([read({ ...query, limit: 2 }), show('compare')])
  assert.match(result.answer, /Difference of 1 lesson/)
})

test('the model may explain the previous result only after a fresh read', async () => {
  const result = await run([show('explain')], {
    question: 'Explain the lesson count',
    prior: [query],
    calendar: [calendar[2]],
  })
  assert.match(result.answer, /Jules · 1 lesson/)
  assert.match(result.answer, /Each lesson counts once/)
  assert.doesNotMatch(result.answer, /Robin/)
})

test('a short clarification explains the saved measure even without a model', async () => {
  for (const question of ['Uh?', 'What do you mean?', 'Explain that please', 'Why?']) {
    const result = await run([], { question, prior: [{ ...query, metric: 'minutes' }] })
    assert.equal(result.payloads.length, 0)
    assert.match(result.answer, /Jules has the most teaching time \(1h 30m\)/)
    assert.match(result.answer, /scheduled durations/)
  }
  const unavailable = await run([], { question: 'Why?', prior: [query], policy: {} })
  assert.equal(unavailable.status, 'unavailable')
})

test('presentation selects evidence without dumping the trace, then reuses that evidence for a list', async () => {
  const result = await run([read(query), read({ ...query, limit: 20 }), show('single', 1)])
  assert.equal(result.blocks.length, 1)
  assert.equal(result.answer.match(/Robin/g)?.length, 1)
  assert.doesNotMatch(result.answer, /Jules/)
  const feedback = await run([answer], {
    question: 'thats not an answer. this should be scannable.',
    prior: result.analysis,
  })
  assert.equal(feedback.answer, result.answer)
  const list = await run([show('list', 0, 0, 20)], {
    question: 'Show everyone in a table',
    prior: feedback.analysis,
  })
  assert.deepEqual(list.blocks[0].items, [
    { label: 'Robin', value: '2' },
    { label: 'Jules', value: '1' },
  ])
})
test('staff duties and events are separate tools with different units and scopes', async () => {
  const { group, from, through, order, limit, startHour, endHour } = query
  const range = { group: 'total', from, through, order, limit, startHour, endHour }
  const result = await run(
    [
      { name: 'duties', args: { ...range, kind: 'all', metric: 'minutes' } },
      { name: 'events', args: { ...range, metric: 'events' } },
      show('compare', 0, 1),
    ],
    {
      question: 'Compare time on duties and events',
      calendar: [
        ...calendar,
        { ...lesson, kind: 'admin', id: 'duty' },
        { ...lesson, kind: 'event', id: 'event' },
      ],
    },
  )
  assert.equal(group, 'teacher')
  assert.deepEqual(
    result.blocks.map((x) => x.summary),
    ['30m', '2 events'],
  )
  assert.doesNotMatch(result.answer, /Difference/)
})

test('the model chooses words while the executor fills the verified facts and limits displayed evidence', async () => {
  const response = (sentence) => ({ name: 'present', args: { ...answer.args, sentence } })
  const natural = await run([read(query), response('{subject} leads with {amount}.')])
  assert.equal(natural.answer.split('\n')[0], 'Robin leads with 2 lessons.')
  for (const text of [
    'Robin has 77 lessons',
    '{subject} has {amount} and {amount}.',
    '{subject} saved {amount}.',
  ]) {
    const invalid = await run([read(query), response(text)])
    assert.equal(invalid.blocks[0].prose, undefined)
  }
  const next = await run([answer], {
    question: 'Show me that again',
    history: ['Robin', 'staff@example.com', 'Compare lessons'],
    prior: natural.analysis,
  })
  assert.deepEqual(next.payloads[0].context, ['compare lessons'])
})
