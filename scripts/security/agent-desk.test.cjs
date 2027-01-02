/* eslint-disable @typescript-eslint/no-require-imports */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createHarness } = require('./synthetic-harness.cjs')
const { deskAnswer } = createHarness().load('lib/agent/desk.ts')
const now = new Date('2027-01-02T02:00:00Z')
const setup = {
  school: [{ values: { timezone: 'America/Los_Angeles' } }],
  calendarPolicy: [
    {
      values: {
        policy: JSON.stringify({
          commitments_reviewed_from: '2026-12-01',
          commitments_reviewed_through: '2027-05-01',
        }),
      },
    },
  ],
  locations: [
    {
      values: { hours: JSON.stringify([{ day: 5, open: '08:00', close: '15:00' }]) },
      rooms: [{ id: 'blue', name: 'Blue' }],
    },
  ],
  teachers: [{ id: 't', values: { timeOff: '[]' } }],
}
const row = {
  kind: 'lesson',
  id: 'a',
  date: '2027-01-02',
  start: '10:00',
  end: '11:00',
  teacherId: 't',
  teacherName: 'Sam',
  serviceType: 'private',
  program: 'Piano',
  studentIds: ['a'],
  studentNames: ['A'],
  room: 'Performance Room',
  roomId: 'blue',
  status: 'Scheduled',
}
const rows = [
  row,
  { ...row, id: 'b', serviceType: 'group', program: 'Band', studentIds: ['a', 'b'], studentNames: ['A', 'B'] },
  { ...row, id: 'c', program: 'Bass', studentIds: ['c'], studentNames: ['C'] },
  { ...row, id: 'd', date: '2026-12-31' },
  { ...row, id: 'e', date: '2027-01-04' },
  { ...row, id: 'f', date: '2027-01-01', status: 'Cancelled' },
  { ...row, id: 'g', kind: 'admin', title: 'Closing', date: '2027-01-05' },
  { ...row, id: 'h', kind: 'front-desk', title: 'Front desk' },
]
const reads = { bookings: () => [], marks: async () => [], members: async () => [] }
const run = (q, tool, prior, records = rows, read = reads) => deskAnswer(q, tool, prior, records, setup, read, now)

test('desk keeps filters, dates and school scope across the 25 generic prompts', async () => {
  const { cases } = await import('../reporting-ask/desk-cases.mjs')
  const { deskPlan } = await import('../../lib/agent/desk-plan.mjs')
  const expected = [
    /3 students/,
    /2 students/,
    /10:00 AM/,
    /Sam/,
    /outside/,
    /1 cancelled/,
    /unmarked/,
    /trial bookings/,
    /No scheduled lessons overlap/,
    /3:00 PM/,
    /1 student is/,
    /waitlist/,
    /3 students/,
    /1 student is/,
    /1 student is scheduled for piano on Monday/,
    /Sam/,
    /No lessons/,
    /outside/,
    /outside/,
    /11:00 AM/,
    /C has bass/,
    /1 Band/,
    /Saturday.*1h/,
    /Sam/,
    /coverage gaps/,
  ]
  let prior
  for (const [i, [q, tool]] of cases.entries()) {
    const plan = await deskPlan(q, prior?.tool, 'synthetic', undefined, async () => JSON.stringify({ tool }))
    assert.equal(plan?.via, ['hours', 'closing'].includes(tool) ? 'local' : 'model', q)
    assert.equal(plan.tool, tool, q)
    const answer = await run(q, plan.tool, prior)
    assert.match(answer.answer, expected[i], q)
    if (answer.schedule) prior = answer.schedule
  }
})

test('desk rejects private input, bad model output, partial records and unsafe follow-ups', async () => {
  const { deskPlan } = await import('../../lib/agent/desk-plan.mjs')
  let calls = 0
  const model = async () => {
    calls++
    return '{"tool":"absent","sql":"unexpected"}'
  }
  const blocked = await deskPlan('How many students with Sam tomorrow?', null, 'scope', undefined, model)
  assert.equal(blocked.tool, 'clarify')
  assert.equal(calls, 0)
  assert.equal((await deskPlan('Who is teaching tomorrow?', null, 'scope', undefined, model)).via, 'local')
  assert.equal((await run('How many students tomorrow Monday?', 'students')).status, 'clarify')
  assert.equal(
    (await run('Students tomorrow', 'students', null, [{ ...row, studentIds: [] }])).status,
    'unavailable',
  )
  assert.equal((await run('Who is teaching 2031-01-01?', 'teachers')).status, 'unavailable')
  assert.match(
    (
      await run('Who missed lessons yesterday?', 'absent', null, rows, {
        ...reads,
        marks: async () => [{ occurrence_id: 'd', student_person_id: 'a', status: 'No-show' }],
      })
    ).answer,
    /include A/,
  )
  assert.match((await run('Which rooms are empty at 10am Saturday?', 'rooms')).answer, /All rooms have bookings/)
  assert.match((await run('Which rooms are empty at 11am Saturday?', 'rooms')).answer, /Blue/)
  assert.match(
    (await run('Find bass players for a band', 'players', null, rows, { ...reads, members: async () => ['c'] }))
      .answer,
    /No bass students/,
  )
})

test('school language and follow-ups reach the model without addresses or names', async () => {
  const { deskPrompt } = await import('../../lib/agent/desk-plan.mjs')
  for (const q of [
    "Who's on closing duty Tuesday?",
    'How many students will be here tomorrow?',
    'What time do lessons begin Saturday?',
    'Which rooms are unoccupied at 2pm?',
  ])
    assert.ok(deskPrompt(q), q)
  for (const q of ['Find Sarah Smith', 'Send to staff@example.org', 'call 555-555-0101'])
    assert.equal(deskPrompt(q), null)
})

test('school hours and closing duties stay separate when the model confuses them', async () => {
  const { deskPlan } = await import('../../lib/agent/desk-plan.mjs')
  let calls = 0
  const model = async () => {
    calls++
    return '{"tool":"clarify"}'
  }
  for (const [q, expected] of [
    ['What time do we close Saturday?', 'hours'],
    ['When does the school open Saturday?', 'hours'],
    ['Who is closing Tuesday?', 'closing'],
    ["Who's on closing duty Tuesday?", 'closing'],
    ['Who closes Tuesday?', 'closing'],
  ]) {
    const plan = await deskPlan(q, null, 'test', undefined, model)
    assert.equal(plan.tool, expected)
    const result = await run(q, plan.tool)
    assert.match(result.answer, expected === 'hours' ? /8:00 AM to 3:00 PM/ : /Closing duty.*Sam/)
  }
  assert.equal(calls, 0)
})

test('Insights excludes cancellations and protects unknown attendance', () => {
  const {computeAttendanceSignals} = createHarness().load('lib/attendance-signals.ts')
  const history = ['attended','no_show','staff canceled','no_show'].map((status,i)=>({status,session_date:'2026-12-2'+i}))
  const result = computeAttendanceSignals(history,now.getTime())
  assert.equal(result.consecutive_missed,2)
  assert.equal(result.last_4_weeks,'1/3')
  assert.equal(computeAttendanceSignals([...history,{session_date:'2026-12-24',status:'unknown'}],now.getTime()).consecutive_missed,0)
})

test('attention includes only completed lessons and carries the date into a reminder', async () => {
  const { deskPlan } = await import('../../lib/agent/desk-plan.mjs')
  const q='Who needs my attention today?'
  const plan=await deskPlan(q)
  const records=[{...row,date:'2027-01-01',studentIds:['a','b'],studentNames:['A','B']},{...row,id:'later',date:'2027-01-01',start:'19:00',end:'20:00'}]
  const read={...reads,marks:async ids=>{ assert.equal(ids.join(','),'a');return [{occurrence_id:'a',student_person_id:'a',status:'Excused absence'}] }}
  const result=await run(q,plan.tool,null,records,read)
  assert.match(result.answer,/Sam \(1\)/)
  assert.match(result.answer,/Excused absences · 1/)
  const remind=await deskPlan('Draft a reminder',result.schedule.tool)
  assert.match((await run('Draft a reminder',remind.tool,result.schedule,records,read)).answer,/Please finish marking/)
  assert.equal((await deskPlan('Who missed two lessons in a row?')).tool,'attendanceHistory')
})
