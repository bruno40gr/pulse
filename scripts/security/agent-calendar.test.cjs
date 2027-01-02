/* eslint-disable @typescript-eslint/no-require-imports */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createHarness } = require('./synthetic-harness.cjs')
const { availabilityAnswer } = createHarness().load('lib/agent/availability.ts')
const day = '2027-01-15'
const now = new Date('2027-01-12T17:00:00Z')
const teacher = { id: 'alex', name: 'Alex Smith', instruments: ['Piano'], values: {
  name: 'Alex Smith', availability: JSON.stringify([{ day: 4, from: 840, to: 1080 }]),
  assignments: JSON.stringify([{ serviceId: 'piano' }]), location: 'main',
} }
const service = { id: 'piano', values: { name: 'Piano', formats: '["private"]', durations: '30,45,60' } }
const school = {
  timezone: 'America/Los_Angeles', starts_on: '2027-01-01', through_date: '2027-02-28',
  services: [service], teachers: [teacher], rooms: [{ room_id: 'a', location_id: 'main', name: 'Main / A', service_ids: ['piano'], capacity: 2 }],
  occurrences: [{ teacher_id: 'alex', person_id: 'another', wall_start: day + 'T16:00:00', duration: 30 }], blocks: [],
}
const workspace = { snapshot: { data: { lessons: [], students: [], calendarBookings: [] } }, setup: {
  teachers: [teacher], services: [service], locations: [{ id: 'main', rooms: [{ id: 'a', name: 'A', capacity: '2', allServices: true }] }], policies: [],
} }
const question = 'Find me Alex next availability for piano on Friday at 4pm'
const ask = (q = question, prior, calendar = [], patch = {}) => availabilityAnswer({ ...school, ...patch }, calendar, workspace, q, prior, now)
test('one-off openings use school dates, teacher occupancy, room fit and duration', () => {
  const first = ask()
  assert.match(first.answer, /4:00 PM is unavailable.*4:30 PM.*5:00 PM.*5:30 PM/)
  assert.equal(first.schedule.day, day)
  assert.equal(first.openings.notice, '4:00 PM is unavailable.')
  assert.equal(first.openings.slots[0].room, 'Main / A')
  assert.equal(first.openings.slots[0].start, '4:30 PM')
  assert.equal(first.openings.slots[0].end, '5:00 PM')
  assert.equal(first.answer.split('Main / A').length, 2)
  assert.doesNotMatch(first.answer, /another/)
  const longer = ask('60 minutes', first.schedule)
  assert.equal(longer.openings.slots.length, 2)
  assert.equal(longer.openings.slots[1].end, '6:00 PM')
  assert.match(longer.answer, /60-minute lesson.*4:30 PM.*5:00 PM/)
  assert.doesNotMatch(longer.answer, /5:30 PM/)
  assert.match(ask('4:45pm', first.schedule).answer, /half hour.*5:00 PM/)
  assert.match(ask('5pm', first.schedule).answer, /5:00 PM/)
})
test('duties, multi-teacher events, room conflicts and PTO remove options', () => {
  const event = { kind: 'event', date: day, start: '16:30', end: '17:00', studentIds: [] }
  for (const extra of [{ teacherIds: ['other','alex'] }, { teacherId: 'alex', kind: 'admin' }, { roomId: 'a' }]) {
    assert.doesNotMatch(ask(question, null, [{ ...event, ...extra }]).answer, /4:30 PM/)
  }
  const absent = { ...teacher, values: { ...teacher.values, timeOff: JSON.stringify([{ start: day, end: day, allDay: true }]) } }
  assert.match(ask(question, null, [], { teachers: [absent] }).answer, /no matching/)
  assert.match(ask(question, null, [], { rooms: [] }).answer, /suitable room/)
})
test('ambiguous teachers, recurring moves and unreviewed dates produce no openings', () => {
  assert.equal(ask(question, null, [], { teachers: [teacher, { ...teacher, name: 'Alex Brown' }] }).status, 'clarify')
  assert.equal(ask(question + ' every week').status, 'clarify')
  assert.equal(ask(question, null, [], { through_date: '2027-01-14' }).status, 'clarify')
})

const { studentLesson } = createHarness().load('lib/agent/student-lesson.ts')
const sarah = { id: 'sarah', firstName: 'Sarah', lastName: 'Moore' }
const original = {
  id: 'o1', seriesRevision: 2, status: 'Scheduled', date: '2027-01-14', start: '16:00', end: '16:45',
  kind: 'lesson', serviceType: 'private', privateMakeup: false, serviceId: 'piano', program: 'Piano',
  studentIds: ['sarah'], teacherId: 'alex', enrollmentId: 'enroll',
}
const move = "Move Sarah's next piano lesson to Friday at 4pm"
const studentAsk = (q, prior, rows = [original], read = () => { throw Error('unexpected credit read') }, patch = {}) =>
  studentLesson({ ...school, people: [sarah], ...patch }, rows, workspace, q, prior, read, now)

test('a move keeps the actual duration, checks the student and revalidates the source on follow-up', async () => {
  const other = { ...original, id: 'busy', date: day, start: '16:30', end: '17:00', serviceId: 'voice', teacherId: 'different' }
  const first = await studentAsk(move, null, [original, other])
  assert.equal(first.openings.duration, 45)
  assert.equal(first.openings.slots[0].start, '5:00 PM')
  assert.match(first.openings.notice, /Sarah Moore.*Jan 14.*4:00 PM/)
  const second = await studentAsk('4:30 PM', first.schedule)
  assert.equal(second.openings.slots[0].start, '4:30 PM')
  const changed = await studentAsk('5pm', second.schedule, [{ ...original, seriesRevision: 3 }])
  assert.equal(changed.status, 'clarify')
  assert.equal((await studentAsk('60 minutes', first.schedule)).status, 'clarify')
  assert.equal((await studentAsk(move, null, [original], undefined, { occurrences: [...school.occurrences,
    { person_id: 'sarah', teacher_id: 'different', wall_start: day + 'T16:30:00', duration: 30 }] })).openings.slots[0].start, '5:00 PM')
})

test('ambiguous names, weekly moves, booked makeups and wrong dates never produce student options', async () => {
  const duplicate = { ...sarah, id: 'sarah2', lastName: 'Lane' }
  assert.equal((await studentAsk(move, null, [original], undefined, { people: [sarah, duplicate] })).status, 'clarify')
  assert.equal((await studentAsk("Move Sarah Lane's piano lesson to Friday")).status, 'clarify')
  assert.equal((await studentAsk(move + ' every week')).status, 'clarify')
  assert.equal((await studentAsk(move, null, [{ ...original, privateMakeup: true }])).status, 'clarify')
  assert.equal((await studentAsk("Move Sarah’s Tuesday piano lesson to Friday at 4pm")).status, 'clarify')
})

test('extra makeups check unused credit expiry and use the credit-specific times endpoint only', async () => {
  const credit = { credit: 'c', minutes: 30, timezone: school.timezone, expires: '2027-01-20T02:00:00Z', booking: null, scheduled: null }
  const calls = []
  const read = async args => {
    calls.push(args.action)
    if (args.action === 'list') {
      assert.equal(args.enrollment, 'enroll')
      return { credits: [credit, { ...credit, booking: 'b' }, { ...credit, expires: '2026-12-31T00:00:00Z' }] }
    }
    assert.equal(args.credit, 'c')
    assert.equal(args.start, day + 'T16:00')
    return { times: [day + 'T16:45'] }
  }
  const first = await studentAsk(move)
  assert.match((await studentAsk('Is this a makeup or reschedule?', first.schedule)).answer, /one-time reschedule/)
  const info = await studentAsk('Does she have a makeup credit?', first.schedule, [original], read)
  assert.match(info.answer, /1 unused.*Jan 19, 2027/)
  assert.equal(info.openings.slots[0].start, '4:45 PM')
  assert.equal(info.openings.slots[0].end, '5:15 PM')
  assert.equal(info.openings.duration, 30)
  assert.match((await studentAsk('Is this a makeup or reschedule?', info.schedule)).answer, /extra makeup/)
  assert.equal(info.openings.student, 'Sarah Moore')
  const times = await studentAsk('Friday at 4pm', info.schedule, [original], read)
  assert.match(times.answer, /Extra 30-minute.*4:45 PM/)
  assert.deepEqual(calls, ['list', 'times', 'list', 'times'])
  const friday = await studentAsk('Friday', info.schedule, [original], read)
  assert.match((await studentAsk('4pm', friday.schedule, [original], read)).answer, /4:45 PM/)
  assert.match((await studentAsk('2027-01-22 at 4pm', info.schedule, [original], read)).answer, /past the credit/)
  assert.equal(calls.at(-1), 'list')
  assert.equal((await studentAsk('Does Sarah have a makeup credit?', null, [original], async () => ({ credits: [] }))).answer.includes('no unused'), true)
})

test('inquiry carries format and prices through a draft and rejects a final-week conflict', () => {
  const { inquiry } = createHarness().load('lib/agent/inquiry.ts')
  const services = [{id:'piano',values:{name:'Piano',formats:'["private","semi"]',durations:'30',planIds:'["p"]'}}]
  const plans = [{id:'p',values:{kind:'Subscription',basis:'Per scheduled lesson',cadence:'Monthly',
    durationPrices:'[{"minutes":30,"price":"42"}]',formatDurationPrices:'[{"format":"semi","minutes":30,"price":"33"}]'}}]
  const check = (q,prior,calendar=[],rates=plans,capacity=3) => inquiry({...school,rooms:school.rooms.map(r=>({...r,capacity})),services,occurrences:[],through_date:'2027-04-01'},
    calendar,{...workspace,setup:{...workspace.setup,locations:[{id:"main",rooms:[{id:"a",name:"A",capacity:String(capacity),allServices:true}]}],services,plans:rates}},q,prior,now)
  const first = check('Which piano teachers are available Friday at 4pm?')
  assert.match(first.answer,/\$42/)
  const semi = check('How much for 30 minutes semi-private?',first.schedule)
  assert.match(check("Draft a reply",semi.schedule,[],plans,2).answer,/suitable room/)
  const draft = check('Draft a reply',semi.schedule).answer.split('Draft reply')[1]
  assert.match(draft,/\$33.*Friday at 4:00 PM/)
  assert.doesNotMatch(draft,/Alex|booked|confirmed/)
  const busy = [{kind:'admin',date:'2027-03-05',start:'16:00',end:'18:00',teacherId:'alex',studentIds:[]}]
  assert.match(check('Draft a reply',semi.schedule,busy).answer,/No consistent time/)
  assert.doesNotMatch(check('Draft a reply',semi.schedule,[],[]).answer,/\$/)
})

test('inquiry filters by service-specific level and keeps an unsupported request blocked', () => {
  const { inquiry } = createHarness().load('lib/agent/inquiry.ts')
  const levels = [1,2].map(n => ({id:'level'+n,name:'Level '+n}))
  const services = [{...service,values:{...service.values,levelIds:'["level1","level2"]'}}]
  const teachers = [{...teacher,values:{...teacher.values,serviceIds:'["piano"]',assignments:'[{"serviceId":"piano","maxLevel":1}]'}}]
  const catalogueSettings = JSON.stringify({version:1,enabledLevels:['level1','level2'],materials:[],discounts:[],
    discountPolicy:{combination:'best',order:'fixed-first'}})
  const setup = {...workspace.setup,services,teachers,school:[{values:{catalogueSettings}}]}
  const check = (q,previous) => inquiry({...school,levels,services,teachers,through_date:'2027-04-01'},[],{...workspace,setup},q,previous,now)
  const first = check('Which piano teachers are available Friday at 4pm for level 1?')
  assert.match(first.answer,/Level 1 teacher qualifications verified/)
  assert.doesNotMatch(first.answer,/played before/)
  const high = check('Level 2',first.schedule)
  assert.match(high.answer,/couldn’t verify a teacher/)
  const unsupported = check('Level 4',high.schedule)
  assert.doesNotMatch(check('Draft a reply',unsupported.schedule).answer,/Draft reply|Alex/)
  assert.match(check('Level 1',unsupported.schedule).answer,/Alex/)
})

test('inquiry uses a bounded model decision without forwarding personal details', async () => {
  const { interpretInquiry } = await import('../../lib/agent/inquiry-plan.mjs')
  const q = 'My daughter Julie, age 8, never played piano. We are interested in lessons after school Fridays. Contact julie@example.org'
  let input
  const run = output => interpretInquiry(q,false,'member',undefined,async data => {input=data;return JSON.stringify(output)})
  assert.equal(await run({action:'clarify'}),'clarify')
  assert.doesNotMatch(JSON.stringify(input.messages),/julie|example|8|@/i)
  assert.equal(await run({action:'inquiry',price:999}),'inquiry')
  const { inquiry } = createHarness().load('lib/agent/inquiry.ts')
  const check = (question,prior) => inquiry({...school,through_date:'2027-04-30'},[],workspace,question,prior,now)
  const first = check(q)
  assert.match(first.answer,/3:00 PM/)
  assert.doesNotMatch(first.answer,/played before|Julie/)
  const partial = check('What is the price of piano lessons?')
  assert.match(partial.answer,/weekday and start time/)
  assert.match(check('Friday at 4pm',partial.schedule).answer,/4:30 PM/)
})

test('existing enrollment and makeup mail stay outside inquiry interpretation', async () => {
  const { interpretInquiry } = await import('../../lib/agent/inquiry-plan.mjs')
  let calls = 0
  const attempt = q => interpretInquiry(q,false,'member',undefined,async()=>{calls++; return '{"action":"inquiry"}'})
  assert.equal(await attempt('My daughter is enrolled in voice lessons. Can we discuss pricing?'),'other')
  assert.equal(await attempt('Can we move a makeup to Thursday or Friday?'),'other')
  assert.equal(calls,0)
  assert.equal(await attempt('Looking for pricing and schedule options on Tuesday or Wednesday'),'inquiry')
  assert.equal(calls,1)
})

test('Calendar handoff rechecks the source and only reads credits for an extra lesson', async () => {
  const prior = (await studentAsk(move)).schedule
  const calls = []
  const check = (q, rows, credits = []) => studentLesson({...school,people:[sarah]},rows,workspace,q,prior,async input=>{
    calls.push(input.action)
    return {credits}
  },now,true)
  const regular = await check('Confirm the move',[original])
  assert.match(regular.answer,/Jan 14, 2027.*Reschedule lesson/)
  assert.equal(regular.schedule.makeup,false)
  assert.equal(regular.openCalendar,true)
  assert.equal((await check("Proceed",[])).openCalendar,undefined)
  assert.equal((await studentAsk(move)).openCalendar,undefined)
  assert.equal((await check('Proceed',[{...original,seriesRevision:3}])).status,'clarify')
  assert.deepEqual(calls,[])
  const credit = { credit:'c',minutes:30,timezone:school.timezone,expires:'2027-01-20T02:00:00Z',booking:null,scheduled:null }
  const empty = await check('Book a makeup',[original],[{...credit,booking:'b'},{...credit,expires:'2026-12-31T00:00:00Z'}])
  assert.match(empty.answer,/no unused/)
  assert.equal(empty.schedule,undefined)
  assert.equal(empty.openCalendar,undefined)
  const extra = await check('Book a makeup',[original],[credit])
  assert.match(extra.answer,/choose Makeups/)
  assert.equal(extra.schedule.makeup,true)
  assert.equal(extra.openCalendar,true)
  assert.deepEqual(calls,['list','list'])
})

test('a weekday in an attendance or closing question does not continue an inquiry', async () => {
  const {interpretInquiry} = await import('../../lib/agent/inquiry-plan.mjs')
  let calls = 0
  for (const q of ['Who missed lessons Friday?', 'Who closes on Thursday?', 'Which teachers have unmarked attendance Friday?']) {
    assert.equal(await interpretInquiry(q,true,'owner',undefined,async()=>{calls++;return '{"action":"continue"}'}),'other')
  }
  assert.equal(calls,0)
})
