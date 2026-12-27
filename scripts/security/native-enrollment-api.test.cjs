/* eslint-disable @typescript-eslint/no-require-imports -- Offline native enrollment API contracts. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createHarness, HEAD, DEMO } = require('./synthetic-harness.cjs')
const id = n => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`
const file = 'app/api/academy/enrollments/route.ts'
const moduleFile = 'lib/enrollment/native-enrollment.ts'
const params = { params: Promise.resolve({}) }
const url = (query = '') => `http://synthetic.invalid/api/academy/enrollments?tenant=${HEAD}${query}`
const person = { id: `local-${id(40)}`, firstName: 'Fictional', lastName: 'Learner', email: 'fictional@example.test', phone: '', birthday: '', activeTeacher: false }
const lesson = (overrides = {}) => ({ enrollment_id: id(51), series_id: id(52), student_key: person.id, teacher_person_id: id(4), service_id: 'lesson', level_id: 'level1', format: 'private', location_id: 'location', room_id: 'room', starts_on: '2026-12-01', through_date: '2026-12-31', lesson_time: '10:00:00', duration_minutes: 30, frequency: 'Monthly subscription', ...overrides })
const proposal = (overrides = {}) => ({ operation_id: id(50), settings_revision: 0, contact: person, students: [person], lessons: [lesson()], ...overrides })
const dates = ['01', '08', '15', '22', '29']
const catalogue = (values = { formats: '["private"]', durations: '30' }) => ({
  data: { school: { revision: 0, setup: { services: [{ id: 'lesson', values }] } } }, error: null,
})
function result(preview = true) {
  const p = proposal(), resource = { duration_minutes: 30, teacher_person_id: id(4), location: 'Fictional School', room: 'One' }
  return {
    operation_id: p.operation_id, account_id: id(60), contact_person_id: id(41), settings_revision: p.settings_revision + 1, registration_status: 'required', payment_status: 'not_collected',
    ...(preview ? { version: 1, fingerprint: 'a'.repeat(64) } : {}),
    enrollments: [{ enrollment_id: p.lessons[0].enrollment_id, person_id: id(41), student_id: id(42), series: {
      id: p.lessons[0].series_id, revision: 0, timezone: 'America/Los_Angeles', starts_on: p.lessons[0].starts_on, through_date: p.lessons[0].through_date,
      source_subscription_id: `native:enrollment:${p.lessons[0].enrollment_id}`, source_client_id: `native:person:${id(41)}`, source_staff_id: `native:person:${id(4)}`,
      proposal_sha256: 'b'.repeat(64), segments: [{ ...resource, effective_from: p.lessons[0].starts_on, weekday: 2, lesson_time: p.lessons[0].lesson_time }],
      occurrences: dates.map((day, i) => ({ ...(preview ? {} : { id: id(70 + i) }), ...resource, original_date: `2026-12-${day}`, wall_start: `2026-12-${day}T10:00:00`, status: 'confirmed', is_exception: false })),
    } }],
  }
}
const post = (body, headers = {}, target = url()) => new Request(target, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) })
function scenario() {
  return { env: { ENABLE_NATIVE_ENROLLMENT: 'true', ENABLE_OPERATIONAL_CALENDAR_CORRECTIONS: 'true', OPERATIONAL_CALENDAR_PREVIEW_SECRET: 'synthetic-native-enrollment-secret-32b' }, authUser: { id: 'auth' }, fixtures: {
    tenants: [{ id: HEAD }], tenant_memberships: [{ id: id(2), tenant_id: HEAD, person_id: id(5), auth_user_id: 'auth', role_id: id(3), status: 'active' }], roles: [{ id: id(3), tenant_id: HEAD, key: 'owner' }], role_permissions: [], permissions: [],
  }, rpcResult: ({ name, payload }) => payload.p_action === 'inputs' ? catalogue() : name === 'native_enrollment_gateway' && payload.p_action !== 'draft_save' ? { data: result(payload.p_action === 'preview'), error: null } : null }
}
const harness = (s = scenario()) => { const h = createHarness(); h.setScenario(s); return h }
const draftRecord = () => ({ id: id(80), updatedAt: '2026-11-26T00:00:00.000Z', started: true, step: 0, reviewedSteps: [], draft: { contact: null, contactIsStudent: true, studentRelationships: {}, student: null, additionalStudents: [], manager: null, payer: 'student', lessons: [], payment: 'later', consent: { termsAccepted: false, serviceSms: false } } })

test('proposal parsing admits only the exact native editor envelope', () => {
  const { nativeProposal } = harness().load(moduleFile)
  const p = proposal()
  assert.deepEqual(nativeProposal(p), p)
  const bad = [
    { ...p, tenant_id: HEAD }, { ...p, actor: id(2) }, { ...p, operation_id: 'not-a-uuid' },
    { ...p, settings_revision: -1 }, { ...p, settings_revision: 1.5 }, { ...p, settings_revision: '0' },
    { ...p, students: [] }, { ...p, students: [person, person] }, { ...p, lessons: [] },
    { ...p, contact: { ...person, activeTeacher: true } }, { ...p, contact: { ...person, email: '' } },
    { ...p, contact: { ...person, id: 'demo-avery' } },
    { ...p, lessons: [lesson({ frequency: 'Weekly' })] }, { ...p, lessons: [lesson({ starts_on: '2026-02-30' })] },
    { ...p, lessons: [lesson({ through_date: '2027-12-31' })] }, { ...p, lessons: [lesson({ lesson_time: '10:00' })] },
    { ...p, lessons: [lesson({ lesson_time: '23:50:00' })] }, { ...p, lessons: [lesson({ duration_minutes: 4 })] },
    { ...p, lessons: [lesson({ duration_minutes: '30' })] }, { ...p, lessons: [lesson({ student_key: id(99) })] },
    { ...p, lessons: [lesson(), lesson()] }, { ...p, lessons: [lesson({ teacher_person_id: 'source-staff' })] },
    { ...p, lessons: [lesson({ level_id: '' })] }, { ...p, lessons: [lesson({ format: 'semi' })] },
    { ...p, lessons: [lesson({ room_id: '' })] }, { ...p, lessons: [lesson({ frequency: 'À-la-carte', through_date: '2026-12-08' })] },
  ]
  for (const value of bad) assert.equal(nativeProposal(value), null, JSON.stringify(value).slice(0, 90))
  assert.ok(nativeProposal({ ...p, lessons: [lesson({ frequency: 'À-la-carte', through_date: '2026-12-01' })] }))
})

test('group proposals require one shared service, time and series', () => {
  const { nativeProposal } = harness().load(moduleFile)
  const second = { ...person, id: `local-${id(41)}`, firstName: 'Second' }
  const groupLesson = (overrides = {}) => lesson({ enrollment_id: id(53), format: 'group', series_id: id(52), student_key: second.id, ...overrides })
  const group = proposal({
    students: [person, second],
    lessons: [lesson({ format: 'group', series_id: id(52) }), groupLesson()],
  })
  assert.ok(nativeProposal(group))
  assert.equal(nativeProposal({ ...group, lessons: [lesson({ format: 'group' }), groupLesson({ lesson_time: '11:00:00' })] }), null)
  assert.equal(nativeProposal({ ...group, lessons: [lesson({ format: 'group' }), groupLesson({ format: 'private' })] }), null)
  assert.equal(nativeProposal({ ...group, lessons: [lesson({ format: 'group' }), groupLesson({ enrollment_id: lesson().enrollment_id })] }), null)
  const semi = proposal({ students: [person, second], lessons: [lesson({ format: 'semi-private', series_id: id(52) }), groupLesson({ format: 'semi-private' })] })
  assert.ok(nativeProposal(semi))
  const third = { ...person, id: `local-${id(42)}` }
  assert.equal(nativeProposal({ ...semi, students: [person, second, third], lessons: [semi.lessons[0], semi.lessons[1], groupLesson({ enrollment_id: id(54), student_key: third.id, format: 'semi-private' })] }), null)
})

test('anonymous, demo, foreign, suspended and disabled callers fail before storage', async () => {
  const suspended = scenario(); suspended.fixtures.tenant_memberships[0].status = 'suspended'
  const disabled = scenario(); disabled.env.ENABLE_NATIVE_ENROLLMENT = 'false'
  const calendarOff = scenario(); calendarOff.env.ENABLE_OPERATIONAL_CALENDAR_CORRECTIONS = 'false'
  const request = post({ action: 'preview', proposal: proposal() })
  for (const [s, target, status] of [[{}, request, 401], [{ actor: { access: { kind: 'demo', tenantId: DEMO } } }, request, 403], [suspended, request, 403], [calendarOff, request, 404], [disabled, request, 404], [scenario(), post({ action: 'preview', proposal: proposal() }, {}, url().replace(HEAD, DEMO)), 403]]) {
    const h = harness(s), response = await h.load(file).POST(target, params)
    assert.equal(response.status, status)
    assert.equal(h.getQueries().some(q => q.operation === 'rpc'), false)
    assert.match(response.headers.get('cache-control'), /no-store/)
  }
})

test('a teacher-level member reaches the gateway: enrolment is member work, not an owner privilege', async () => {
  const member = scenario(); member.fixtures.roles[0].key = 'instructor'
  const h = harness(member), response = await h.load(file).POST(post({ action: 'preview', proposal: proposal() }), params)
  assert.equal(response.status, 200)
  assert.equal(h.getQueries().some(q => q.operation === 'rpc'), true, 'the gateway was asked')
})

test('body, query, origin, content-type and size checks cannot reach storage', async () => {
  for (const [request, status] of [
    [post({ action: 'preview', proposal: proposal() }, { origin: 'https://foreign.invalid' }), 403],
    [post({ action: 'preview', proposal: proposal() }, { 'sec-fetch-site': 'cross-site' }), 403],
    [post({ action: 'preview', proposal: proposal() }, { 'content-type': 'text/plain' }), 415],
    [post({ action: 'preview', proposal: proposal() }, {}, `${url()}&draft_id=${id(80)}`), 400],
    [post({ action: 'preview', proposal: proposal() }, {}, `${url()}&tenant=${HEAD}`), 400],
    [post({ action: 'preview', proposal: { ...proposal(), tenant_id: HEAD } }), 400],
    [post({ action: 'apply', proposal: proposal() }), 400],
    [post({ action: 'apply', proposal: proposal(), preview_token: 'x', junk: 1 }), 400],
    [post({ action: 'delete', proposal: proposal() }), 400],
    [post({ action: 'draft_save', draft_id: id(80), revision: 0, record: { id: id(81) } }), 400],
    [post({ action: 'draft_save', draft_id: id(80), revision: 0, record: { ...draftRecord(), draft: { ...draftRecord().draft, payment: 'demo_card' } } }), 400],
    [post({ action: 'draft_save', draft_id: id(80), revision: 0, record: { ...draftRecord(), draft: { ...draftRecord().draft, consent: { termsAccepted: true, serviceSms: false } } } }), 400],
    [post({ action: 'draft_save', draft_id: id(80), revision: -1, record: { id: id(80) } }), 400],
    [post({ action: 'preview', proposal: proposal(), junk: 'a'.repeat(60001) }), 413],
    [new Request(url(), { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{bad' }), 400],
  ]) {
    const h = harness(), response = await h.load(file).POST(request, params)
    assert.equal(response.status, status)
    assert.equal(h.getQueries().some(q => q.operation === 'rpc'), false)
  }
})

test('preview and apply bind the verified proposal; apply requires the exact review token', async () => {
  const h = harness(), route = h.load(file), p = proposal()
  const preview = await route.POST(post({ action: 'preview', proposal: p }), params)
  assert.equal(preview.status, 200)
  const body = await preview.json()
  assert.equal(body.expires_in_seconds, 300)
  assert.equal(typeof body.preview_token, 'string')
  const applied = await route.POST(post({ action: 'apply', proposal: p, preview_token: body.preview_token }), params)
  assert.equal(applied.status, 200)
  const calls = h.getQueries().filter(q => q.operation === 'rpc')
  assert.deepEqual(calls.map(q => q.payload.p_action), ['inputs','preview','inputs','apply'])
  const rpcs = calls.filter(q => q.payload.p_action !== 'inputs')
  assert.deepEqual(rpcs.map(q => q.table), ['native_enrollment_gateway', 'native_enrollment_gateway'])
  for (const q of rpcs) {
    assert.equal(q.payload.p_tenant, HEAD)
    assert.equal(q.payload.p_actor, id(2))
    assert.equal(q.payload.p_auth_source, 'supabase')
    assert.deepEqual(JSON.parse(JSON.stringify(q.payload.p_proposal)), p)
  }
  assert.equal(rpcs[1].payload.p_fingerprint, 'a'.repeat(64))
  assert.ok(h.getWrites().every(q => q.operation === 'rpc'))
  const before = calls.length
  for (const [changed, token] of [[{ ...p, lessons: [lesson({ room_id: 'two' })] }, body.preview_token], [p, 'bad-token'], [p, `${body.preview_token}x`], [{ ...p, operation_id: id(51) }, body.preview_token]])
    assert.equal((await route.POST(post({ action: 'apply', proposal: changed, preview_token: token }), params)).status, 409)
  assert.equal(h.getQueries().filter(q => q.operation === 'rpc').length, before)
})

test('preview tokens are bound to reviewer, tenant, source and exact proposal', () => {
  const h = harness(), { nativeEnrollmentApproval } = h.load(moduleFile), { signCalendarPreview: sign, verifyCalendarPreview: verify } = h.load('lib/operational-calendar-correction.ts')
  const identity = { tenantId: HEAD, membershipId: id(2), authSource: 'supabase' }, p = proposal(), secret = 'synthetic-secret-at-least-32-bytes', now = 1000000
  const approval = nativeEnrollmentApproval(p), token = sign(identity, approval, 'a'.repeat(64), secret, now)
  assert.equal(verify(token, identity, approval, secret, now + 299999), 'a'.repeat(64))
  assert.equal(verify(token, identity, approval, secret, now + 300000), null)
  assert.equal(verify(token, { ...identity, membershipId: id(3) }, approval, secret, now), null)
  assert.equal(verify(token, identity, nativeEnrollmentApproval({ ...p, lessons: [lesson({ room_id: 'two' })] }), secret, now), null)
})

test('SQL denials are scrubbed and never presented as confirmation', async () => {
  for (const [code, message, status] of [['P0001', 'Stale school settings revision', 409], ['P0001', 'Calendar resource overlap', 409], ['P0001', 'Enrollment operation already saved; reconcile result', 409], ['XX000', 'private database detail', 503]]) {
    const s = scenario()
    s.rpcResult = ({ payload }) => payload.p_action === 'inputs' ? catalogue() : payload.p_action === 'preview' || payload.p_action === 'apply' ? { data: null, error: { code, message } } : null
    const h = harness(s), response = await h.load(file).POST(post({ action: 'preview', proposal: proposal() }), params)
    assert.equal(response.status, status)
    const text = await response.text()
    assert.ok(!text.includes('private database detail'))
    assert.equal(JSON.parse(text).preview_token, undefined)
    assert.ok(h.getWrites().every(q => q.operation === 'rpc'))
  }
})

test('malformed or incomplete results never produce a usable review', async () => {
  const mutate = [
    r => { r.operation_id = id(99) }, r => { r.account_id = 'account' }, r => { r.contact_person_id = 'person' },     r => { r.registration_status = 'complete' }, r => { r.payment_status = 'paid' }, r => { r.fingerprint = 'bad' },
    r => { r.version = 2 }, r => { r.enrollments = [] }, r => { r.enrollments[0].enrollment_id = id(98) },
    r => { r.enrollments[0].person_id = 'person' }, r => { r.enrollments[0].series.id = id(97) },
    r => { r.enrollments[0].series.revision = 1 }, r => { r.enrollments[0].series.occurrences.pop() },
    r => { r.enrollments[0].series.occurrences[0].status = 'cancelled' },
    r => { r.enrollments[0].series.occurrences[0].wall_start = '2026-12-01T11:00:00' },
    r => { r.enrollments[0].series.segments[0].teacher_person_id = id(99) },
  ]
  for (const change of mutate) {
    const s = scenario(), value = result(true)
    change(value)
    s.rpcResult = ({ payload }) => payload.p_action === 'inputs' ? catalogue() : payload.p_action === 'preview' ? { data: value, error: null } : null
    const h = harness(s), response = await h.load(file).POST(post({ action: 'preview', proposal: proposal() }), params)
    assert.equal(response.status, 503)
    assert.equal((await response.json()).preview_token, undefined)
  }
})

test('identity directory never substitutes sample people or unqualified instructors', async () => {
  const value = (overrides = {}) => ({
    school: { revision: 3, bindings: [{ location_id: 'location', room_id: 'room', calendar_location: 'Fictional School', calendar_room: 'One' }], instructors: [{ id: id(4) }], setup: {
      school: [{ id: 'school', values: { timezone: 'America/Los_Angeles', level1: 'Foundation' } }],
      services: [{ id: 'lesson', values: { name: 'Custom instrument', durations: '30, 50', formats: '["private","semi"]', levelIds: '["level1"]' } }],
      locations: [{ id: 'location', values: { name: 'Fictional School' }, rooms: [{ id: 'room', capacity: '2', serviceIds: ['lesson'] }] }],
      teachers: [{ id: id(4), values: { name: 'Fictional Teacher', serviceIds: '["lesson"]', availability: '[]' } }, { id: id(6), values: { name: 'Unqualified', serviceIds: '[]', availability: '[]' } }],
      calendarPolicy: [{ id: 'policy', values: { policy: JSON.stringify({ version: 1, commitments_reviewed_from: '2026-12-01', commitments_reviewed_through: '2026-12-31', series: [], blocks: [] }) } }],
    } },
    people: [{ id: id(4), first_name: 'Fictional', last_name: 'Teacher', email: 'teacher@example.test', phone: null, date_of_birth: null, custom_fields: { staff_status: 'active' } }, { id: id(7), first_name: 'Fictional', last_name: 'Learner', email: 'learner@example.test', phone: null, date_of_birth: null, custom_fields: {} }, { id: 'demo-avery', first_name: 'Avery', last_name: 'Lane', email: 'avery@example.test', phone: null, date_of_birth: null, custom_fields: {} }],
    students: [{ id: id(8), person_id: id(7), account_id: id(9) }], holders: [{ person_id: id(7), account_id: id(9) }],
    instructors: [{ person_id: id(4) }, { person_id: id(6) }], series: [{ id: id(80), student_id: id(8) }],
    occurrences: [{ series_id: id(80), teacher_person_id: id(4), wall_start: '2026-12-02T10:00:00', duration_minutes: 30, location: 'Fictional School', room: 'One', status: 'confirmed' }],
    ...overrides,
  })
  const load = async data => {
    const s = scenario()
    s.rpcResult = ({ payload }) => payload.p_action === 'inputs' ? { data, error: null } : null
    const h = harness(s), response = await h.load(file).GET(new Request(url()), params)
    return { status: response.status, body: response.status === 200 ? await response.json() : null }
  }
  const ok = await load(value())
  assert.equal(ok.status, 200)
  assert.deepEqual(ok.body.people.map(p => p.id).sort(), [id(7)])
  assert.deepEqual(ok.body.teachers.map(t => t.id), [id(4)])
  assert.deepEqual(ok.body.levels, [{ id: 'level1', name: 'Foundation' }])
  assert.equal(ok.body.services.length, 1, 'Private remains selectable on a multi-format service')
  const withGroup = value()
  withGroup.school.setup.services.push({ id: 'group', values: { name: 'Little Rockers', durations: '45', formats: '["group"]', levelIds: '["level1"]' } })
  assert.deepEqual((await load(withGroup)).body.services.map(service => service.id), ['lesson', 'group'], 'Group service is available to the composer')
  assert.equal(ok.body.people.some(p => p.id === 'demo-avery'), false)
  assert.deepEqual(ok.body.rooms, [{ location_id: 'location', room_id: 'room', name: 'Fictional School / One', capacity: 2, service_ids: ['lesson'] }])
  // An existing confirmed occurrence without a reviewed binding cannot be verified at all.
  const unbound = value(); unbound.occurrences = [{ ...unbound.occurrences[0], room: 'Unbound' }]
  assert.equal((await load(unbound)).status, 503)
  const noPolicy = value(); noPolicy.school.setup.calendarPolicy = []
  assert.equal((await load(noPolicy)).status, 200, 'A missing calendar policy no longer blocks the composer')
  const noInstructors = value(); noInstructors.instructors = []
  assert.deepEqual((await load(noInstructors)).body.teachers, [])
  // An existing confirmed occurrence without a reviewed binding cannot be verified at all.
  const noRooms = value(); noRooms.school.bindings = []
  assert.equal((await load(noRooms)).status, 503)
  const noServices = value(); noServices.school.setup.services = []
  assert.deepEqual((await load(noServices)).body.services, [])
  const inactive = value(); inactive.people[0] = { ...inactive.people[0], custom_fields: { staff_status: 'sunset' } }
  assert.deepEqual((await load(inactive)).body.teachers, [])
})

test('saved operation and draft reads fail closed instead of inventing state', async () => {
  const get = async (query, data) => {
    const s = scenario(); s.rpcResult = ({ payload }) => payload.p_action === 'result' || payload.p_action === 'draft_read' ? { data, error: null } : null
    const h = harness(s), response = await h.load(file).GET(new Request(url(query)), params)
    return { status: response.status, body: response.status === 200 ? await response.json() : null }
  }
  const saved = await get(`&operation_id=${id(50)}`, { saved: true, proposal: proposal(), result: result(false) })
  assert.equal(saved.status, 200)
  assert.equal(saved.body.result.payment_status, 'not_collected')
  for (const [query, data] of [
    [`&operation_id=${id(50)}`, { saved: true, proposal: proposal(), result: { ...result(false), payment_status: 'paid' } }],
    [`&operation_id=${id(50)}`, { saved: true, proposal: { ...proposal(), lessons: [] }, result: result(false) }],
    [`&operation_id=${id(50)}`, { saved: 'yes' }],
    [`&operation_id=nope`, { saved: false }],
    [`&draft_id=${id(80)}`, { revision: 4, record: { id: id(80), draft: { lessons: [] } } }],
  ]) assert.ok([400, 503].includes((await get(query, data)).status))
  const empty = await get(`&draft_id=${id(80)}`, { revision: 0, record: null })
  assert.equal(empty.status, 200)
  assert.equal(empty.body.record, null)
  const restored = await get(`&draft_id=${id(80)}`, { revision: 2, record: draftRecord() })
  assert.equal(restored.status, 200)
  assert.equal(restored.body.revision, 2)
})

test('a draft is stored against one owner and revision, never as a booking', async () => {
  const s = scenario()
  s.rpcResult = ({ payload }) => payload.p_action === 'draft_save' ? { data: { revision: payload.p_proposal.revision + 1 }, error: null } : null
  const h = harness(s), route = h.load(file), record = draftRecord()
  const saved = await route.POST(post({ action: 'draft_save', draft_id: id(80), revision: 0, record }), params)
  assert.equal(saved.status, 200)
  assert.equal((await saved.json()).revision, 1)
  const rpc = h.getQueries().filter(q => q.operation === 'rpc')
  assert.equal(rpc.length, 1)
  assert.equal(rpc[0].payload.p_action, 'draft_save')
  assert.equal(rpc[0].payload.p_operation, id(80))
  assert.deepEqual(JSON.parse(JSON.stringify(rpc[0].payload.p_proposal)), { revision: 0, record })
  assert.ok(h.getWrites().every(q => q.operation === 'rpc'), 'No enrollment, series or student row is written by a draft')
})


test('a minor cannot be the payer of their own enrollment (no child-named household)', () => {
  const moduleFile = 'lib/enrollment/native-enrollment.ts'
  const { studentIsOwnPayer } = harness().load(moduleFile)
  const child = { id: 'aidan', birthday: '2016-05-04' }
  const adult = { id: 'binh', birthday: '1985-02-11' }
  // The pattern behind the duplicate containers: Quach, Berns.
  assert.equal(studentIsOwnPayer(child, [{ id: 'aidan' }]), true)
  // Adult self-enrollment stays allowed.
  assert.equal(studentIsOwnPayer(adult, [{ id: 'binh' }]), false)
  // A guardian paying for a child is the normal case.
  assert.equal(studentIsOwnPayer({ id: 'karen', birthday: '1987-09-01' }, [{ id: 'aidan' }]), false)
  // Unknown birthday is not treated as a minor.
  assert.equal(studentIsOwnPayer({ id: 'aidan', birthday: '' }, [{ id: 'aidan' }]), false)
  const route = require('node:fs').readFileSync(require('node:path').join(__dirname, '../../app/api/academy/enrollments/route.ts'), 'utf8')
  assert.match(route, /studentIsOwnPayer\(proposal\.contact, proposal\.students\)/)
})


test('preview and apply reject unsupported pairs even with a formerly valid token', async () => {
  const s = scenario(), original = s.rpcResult
  const values = { formats: '["group","private"]', durations: '30, 45', offeredPairs: '[{"format":"private","minutes":30},{"format":"group","minutes":45}]' }
  s.rpcResult = q => q.payload.p_action === 'inputs' ? catalogue(values) : original(q)
  const h = harness(s), route = h.load(file)
  for (const [format, duration_minutes] of [['private',45],['group',30]]) {
    const p = proposal({ lessons: [lesson({ format, duration_minutes })] })
    assert.equal((await route.POST(post({ action: 'preview', proposal: p }), params)).status, 409)
  }
  const preview = await route.POST(post({ action: 'preview', proposal: proposal() }), params)
  assert.equal(preview.status, 200)
  values.offeredPairs = '[{"format":"private","minutes":45},{"format":"group","minutes":30}]'
  assert.equal((await route.POST(post({ action: 'apply', proposal: proposal(), preview_token: (await preview.json()).preview_token }), params)).status, 409)
  assert.equal(h.getQueries().some(q => q.payload?.p_action === 'apply'), false)
})
