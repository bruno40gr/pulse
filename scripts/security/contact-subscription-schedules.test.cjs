/* eslint-disable @typescript-eslint/no-require-imports -- Offline route and projection tests. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createHarness, HEAD, DEMO } = require('./synthetic-harness.cjs')
const id = n => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`
const file = 'app/api/contacts/[id]/subscription-schedules/route.ts'
const url = `http://synthetic.invalid/api/contacts/${id(5)}/subscription-schedules?tenant=${HEAD}`
const params = { params: Promise.resolve({ id: id(5) }) }
function series() {
  const resource = { duration_minutes: 30, teacher_person_id: id(4), location: 'School', room: 'One' }
  return { id: id(10), revision: 2, timezone: 'America/Los_Angeles', starts_on: '2026-12-01', through_date: '2026-12-31', source_subscription_id: 'source-sub', source_client_id: 'source-client', source_staff_id: 'source-staff', proposal_sha256: 'a'.repeat(64), segments: [{ ...resource, effective_from: '2026-12-01', weekday: 3, lesson_time: '17:00:00' }], occurrences: [
    { ...resource, id: id(30), original_date: '2026-12-02', wall_start: '2026-12-02T17:00:00', status: 'confirmed', is_exception: false },
    { ...resource, id: id(31), original_date: '2026-12-09', wall_start: '2026-12-10T14:00:00', status: 'confirmed', is_exception: true },
    { ...resource, id: id(32), original_date: '2026-12-16', wall_start: '2026-12-16T17:00:00', status: 'cancelled', is_exception: true },
  ] }
}
function scenario() {
  return { env: { ENABLE_OPERATIONAL_CALENDAR_CORRECTIONS: 'true' }, authUser: { id: 'auth' }, fixtures: {
    tenants: [{ id: HEAD }], tenant_memberships: [{ id: id(2), tenant_id: HEAD, person_id: id(5), auth_user_id: 'auth', role_id: id(3), status: 'active' }], roles: [{ id: id(3), tenant_id: HEAD, key: 'owner' }], role_permissions: [], permissions: [],
    students: [{ id: id(6), person_id: id(5), tenant_id: HEAD }],
    enrollments: [{ id: id(7), student_id: id(6), tenant_id: HEAD, status: 'active', custom_fields: { status: 'active' } }],
    operational_calendar_series: [{ id: id(10), student_id: id(6), enrollment_id: id(7), tenant_id: HEAD }],
    people: [{ id: id(4), tenant_id: HEAD, first_name: 'Current', last_name: 'Teacher' }],
  }, rpcResults: { operational_calendar_gateway: series() } }
}
async function run(s = scenario(), request = new Request(url), p = params) { const h = createHarness(); h.setScenario(s); const response = await h.load(file).GET(request, p); return { h, response, body: await response.json() } }
test('native bindings use owner gateway and tenant-scoped teacher identities, without writes', async () => {
  const { h, response, body } = await run()
  assert.equal(response.status, 200); assert.match(response.headers.get('cache-control'), /no-store/)
  const schedule = body.schedules[0]
  assert.equal(schedule.enrollment_id, id(7)); assert.equal(schedule.series_id, id(10)); assert.equal(schedule.revision, 2)
  assert.equal(schedule.segments[0].teacher, 'Current Teacher'); assert.equal(schedule.cancelled_occurrences, 1)
  assert.equal(h.getWrites().filter(q => q.operation !== 'rpc').length, 0)
  const rpc = h.getQueries().find(q => q.operation === 'rpc')
  assert.equal(rpc.payload.p_action, 'read'); assert.equal(rpc.payload.p_actor, id(2)); assert.equal(rpc.payload.p_tenant, HEAD)
  for (const q of h.getQueries().filter(q => ['students', 'enrollments', 'operational_calendar_series', 'people'].includes(q.table))) assert.ok(q.filters.some(f => f[0] === 'eq' && f[1] === 'tenant_id' && f[2] === HEAD))
})
test('anonymous, demo, foreign, suspended, non-owner and disabled requests never read schedule storage', async () => {
  const suspended = scenario(); suspended.fixtures.tenant_memberships[0].status = 'suspended'
  const admin = scenario(); admin.fixtures.roles[0].key = 'admin'
  const disabled = scenario(); disabled.env = {}
  for (const [s, request, expected] of [[{}, new Request(url), 401], [{ actor: { access: { kind: 'demo', tenantId: DEMO } } }, new Request(url), 403], [suspended, new Request(url), 403], [admin, new Request(url), 403], [scenario(), new Request(url.replace(HEAD, DEMO)), 403], [disabled, new Request(url), 404]]) {
    const { response, h } = await run(s, request); assert.equal(response.status, expected); assert.ok(!h.getQueries().some(q => ['students', 'enrollments', 'operational_calendar_series'].includes(q.table) || q.operation === 'rpc'))
  }
})
test('bad selectors and foreign students fail before schedule gateway', async () => {
  for (const request of [new Request(`${url}&tenant=${HEAD}`), new Request(`${url}&series_id=${id(10)}`)]) { const { response, h } = await run(scenario(), request); assert.equal(response.status, 400); assert.ok(!h.getQueries().some(q => q.operation === 'rpc')) }
  const s = scenario(); s.fixtures.students[0].tenant_id = DEMO
  assert.equal((await run(s)).response.status, 404)
  assert.equal((await run(scenario(), new Request(url), { params: Promise.resolve({ id: 'bad' }) })).response.status, 400)
})
test('ended and nonstudent enrollments never project a schedule', async () => {
  for (const fields of [{ status: 'ended' }, { custom_fields: { status: 'ended' } }, { plan_name: 'Room booking' }]) {
    const s = scenario(); Object.assign(s.fixtures.enrollments[0], fields)
    const { h, body, response } = await run(s); assert.equal(response.status, 200); assert.deepEqual(body.schedules, []); assert.ok(!h.getQueries().some(q => q.operation === 'rpc'))
  }
})
test('ambiguous, malformed, stale-source and storage failures fail closed without partial cards', async () => {
  const duplicate = scenario(); duplicate.fixtures.operational_calendar_series.push({ ...duplicate.fixtures.operational_calendar_series[0], id: id(11) })
  const invalid = scenario(); invalid.rpcResults.operational_calendar_gateway.revision = -1
  const wrong = scenario(); wrong.rpcResults.operational_calendar_gateway.id = id(99)
  const source = scenario(); source.rpcErrors = { operational_calendar_gateway: { code: 'P0001', message: 'Source ownership or active lifecycle requires review' } }
  const failure = scenario(); failure.errors = { enrollments: { message: 'private storage detail' } }
  const overflow = scenario(); overflow.fixtures.enrollments = Array.from({ length: 101 }, (_, n) => ({ ...overflow.fixtures.enrollments[0], id: id(n + 100) }))
  for (const s of [duplicate, invalid, wrong, source, failure, overflow]) { const { response, body, h } = await run(s); assert.equal(response.status, 503); assert.equal(body.schedules, undefined); assert.ok(!JSON.stringify(body).includes('private storage detail')); assert.equal(h.getWrites().filter(q => q.operation !== 'rpc').length, 0) }
})
test('historical or foreign teacher names do not substitute for verified identity', async () => {
  for (const fields of [{ tenant_id: DEMO }, { custom_fields: { staff_status: 'sunset' } }]) { const s = scenario(); Object.assign(s.fixtures.people[0], fields); const { body } = await run(s); assert.equal(body.schedules[0].segments[0].teacher, null) }
})
test('projection retains future segments, occurrence replacements, cancellations and school-day boundaries', () => {
  const h = createHarness(); const { contactSubscriptionSchedule: project, validSubscriptionSchedules: valid } = h.load('lib/contact-subscription-schedule.ts')
  const s = series(); const names = new Map([[id(4), 'Teacher']])
  s.segments.push({ ...s.segments[0], effective_from: '2026-12-15', lesson_time: '16:00:00' })
  // UTC December 3 is still December 2 in the school's timezone.
  const body = { can_manage: true, schedules: [project(id(7), s, names, new Date('2026-12-03T01:00:00Z'))] }
  assert.equal(valid(body), true); assert.equal(body.schedules[0].upcoming[0].date, '2026-12-02')
  assert.equal(body.schedules[0].upcoming[1].exception, true); assert.equal(body.schedules[0].upcoming[1].time, '14:00')
  assert.equal(body.schedules[0].segments.length, 2); assert.equal(body.schedules[0].cancelled_occurrences, 1)
  assert.equal(project(id(7), s, names, new Date('2027-01-01T12:00:00Z')).upcoming.length, 0)
  for (const mutate of [b => b.schedules.push(b.schedules[0]), b => b.schedules[0].revision = -1, b => b.schedules[0].segments[0].time = '25:00', b => b.schedules[0].timezone = 'Unknown/School', b => b.schedules[0].upcoming[0].exception = 'yes']) { const bad = structuredClone(body); mutate(bad); assert.equal(valid(bad), false) }
})