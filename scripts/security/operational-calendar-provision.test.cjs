/* eslint-disable @typescript-eslint/no-require-imports -- Offline provisioning API and request contracts. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createHarness, HEAD, DEMO } = require('./synthetic-harness.cjs')
const id = n => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`
const file = 'app/api/contacts/[id]/provision-schedule/route.ts'
const moduleFile = 'lib/operational-calendar-provision.ts'
const url = `http://synthetic.invalid/api/contacts/${id(5)}/provision-schedule?tenant=${HEAD}`
const params = { params: Promise.resolve({ id: id(5) }) }
const proposal = () => ({ enrollment_id: id(8), series_id: id(10), settings_revision: 2, reason: 'Synthetic owner source review', starts_on: '2026-12-01', through_date: '2026-12-31', weekday: 2, lesson_time: '10:00:00', duration_minutes: 30, teacher_person_id: id(4), location_id: 'school', room_id: 'one', service_id: 'lesson', required_people: 2 })
function result(preview = true) {
  const p = proposal(), resource = { duration_minutes: 30, teacher_person_id: id(4), location: 'School', room: 'One' }
  return { ...(preview ? { version: 1, fingerprint: 'a'.repeat(64) } : {}), settings_revision: 3, series: { id: id(10), revision: 0, timezone: 'America/Los_Angeles', starts_on: p.starts_on, through_date: p.through_date, source_subscription_id: 'source-sub', source_client_id: 'source-client', source_staff_id: 'source-staff', proposal_sha256: 'b'.repeat(64), segments: [{ ...resource, effective_from: p.starts_on, weekday: 2, lesson_time: p.lesson_time }], occurrences: ['01','08','15','22','29'].map((day, i) => ({ ...(preview ? {} : { id: id(30 + i) }), ...resource, original_date: `2026-12-${day}`, wall_start: `2026-12-${day}T10:00:00`, status: 'confirmed', is_exception: false })) } }
}
const post = (body, headers = {}, target = url) => new Request(target, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) })
function scenario() {
  return { env: { ENABLE_OPERATIONAL_CALENDAR_CORRECTIONS: 'true', ENABLE_OPERATIONAL_CALENDAR_PROVISIONING: 'true', OPERATIONAL_CALENDAR_PREVIEW_SECRET: 'synthetic-provision-review-secret-32-bytes-long' }, authUser: { id: 'auth' }, fixtures: {
    tenants: [{ id: HEAD }], tenant_memberships: [{ id: id(2), tenant_id: HEAD, person_id: id(5), auth_user_id: 'auth', role_id: id(3), status: 'active' }], roles: [{ id: id(3), tenant_id: HEAD, key: 'owner' }], role_permissions: [], permissions: [],
  }, rpcResult: ({ name, payload }) => name === 'operational_calendar_provision_gateway' ? { data: result(payload.p_action === 'preview'), error: null } : null }
}
function harness(s = scenario()) { const h = createHarness(); h.setScenario(s); return h }
test('strict provisioning proposal rejects identities, inferred lifecycle, malformed dates and unbounded ranges', () => {
  const { calendarProvision: parse } = harness().load(moduleFile)
  assert.deepEqual(parse(proposal()), proposal())
  for (const change of [{ tenant_id: HEAD }, { actor: id(2) }, { status: 'active' }, { settings_revision: -1 }, { settings_revision: 1.1 }, { required_people: 1 }, { duration_minutes: '30' }, { starts_on: '2026-02-30' }, { through_date: '2028-12-31' }, { through_date: '2026-11-30' }, { teacher_person_id: 'source-staff' }, { weekday: 7 }, { lesson_time: '23:45:00' }, { reason: ' ' }]) assert.equal(parse({ ...proposal(), ...change }), null)
})
test('anonymous, demo, foreign, suspended, non-owner, disabled and missing secret fail before provisioning RPC', async () => {
  const admin = scenario(); admin.fixtures.roles[0].key = 'admin'
  const suspended = scenario(); suspended.fixtures.tenant_memberships[0].status = 'suspended'
  const disabled = scenario(); disabled.env.ENABLE_OPERATIONAL_CALENDAR_PROVISIONING = 'false'
  const missing = scenario(); delete missing.env.OPERATIONAL_CALENDAR_PREVIEW_SECRET
  for (const [s, request, status] of [[{}, post({}), 401], [{ actor: { access: { kind: 'demo', tenantId: DEMO } } }, post({}), 403], [admin, post({}), 403], [suspended, post({}), 403], [scenario(), post({}, {}, url.replace(HEAD, DEMO)), 403], [disabled, post({}), 404], [missing, post({}), 503]]) {
    const h = harness(s), response = await h.load(file).POST(request, params); assert.equal(response.status, status); assert.equal(h.getQueries().some(q => q.operation === 'rpc'), false); assert.match(response.headers.get('cache-control'), /no-store/)
  }
})
test('bad bodies, duplicate selectors, cross-site and content types cannot reach storage', async () => {
  for (const [request, status] of [[post({ action: 'preview', proposal: proposal() }, { origin: 'https://foreign.invalid' }), 403], [post({}, { 'sec-fetch-site': 'cross-site' }), 403], [post({}, { 'content-type': 'text/plain' }), 415], [post({}, {}, `${url}&tenant=${HEAD}`), 400], [post({}, {}, `${url}&series_id=${id(10)}`), 400], [post({ action: 'preview', proposal: { ...proposal(), tenant_id: HEAD } }), 400], [post({ action: 'preview', proposal: proposal(), actor: id(2) }), 400], [post({ action: 'preview', proposal: proposal(), junk: 'a'.repeat(16000) }), 413], [new Request(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{bad' }), 400]]) {
    const h = harness(), response = await h.load(file).POST(request, params); assert.equal(response.status, status); assert.equal(h.getQueries().some(q => q.operation === 'rpc'), false)
  }
})
test('preview and apply bind membership, tenant, person and exact proposal; no direct domain writes', async () => {
  const h = harness(), route = h.load(file), p = proposal()
  const response = await route.POST(post({ action: 'preview', proposal: p }), params)
  assert.equal(response.status, 200); const preview = await response.json(); assert.equal(preview.expires_in_seconds, 300)
  const applied = await route.POST(post({ action: 'apply', proposal: p, preview_token: preview.preview_token }), params)
  assert.equal(applied.status, 200); assert.equal((await applied.json()).series.id, id(10))
  const rpcs = h.getQueries().filter(q => q.operation === 'rpc'); assert.equal(rpcs.length, 2)
  for (const q of rpcs) { assert.equal(q.table, 'operational_calendar_provision_gateway'); assert.equal(q.payload.p_tenant, HEAD); assert.equal(q.payload.p_actor, id(2)); assert.equal(q.payload.p_person, id(5)); assert.deepEqual(JSON.parse(JSON.stringify(q.payload.p_proposal)), p) }
  assert.equal(rpcs[1].payload.p_preview_fingerprint, 'a'.repeat(64)); assert.ok(h.getWrites().every(q => q.operation === 'rpc'))
  const before = rpcs.length
  for (const [changed, token, pParams] of [[{ ...p, room_id: 'two' }, preview.preview_token, params], [p, preview.preview_token, { params: Promise.resolve({ id: id(6) }) }], [p, 'bad-token', params]]) assert.equal((await route.POST(post({ action: 'apply', proposal: changed, preview_token: token }), pParams)).status, 409)
  assert.equal(h.getQueries().filter(q => q.operation === 'rpc').length, before)
})
test('expired, foreign-reviewer and correction-domain tokens cannot authorize provisioning', () => {
  const h = harness(), { provisionApproval } = h.load(moduleFile), { signCalendarPreview: sign, verifyCalendarPreview: verify } = h.load('lib/operational-calendar-correction.ts')
  const identity = { tenantId: HEAD, membershipId: id(2), authSource: 'supabase' }, approval = provisionApproval(id(5), proposal()), secret = 'synthetic-secret-at-least-32-bytes', now = 1000000
  const token = sign(identity, approval, 'a'.repeat(64), secret, now)
  assert.equal(verify(token, identity, approval, secret, now + 300000), null)
  assert.equal(verify(token, { ...identity, membershipId: id(3) }, approval, secret, now), null)
  const correction = { ...approval, patch: { effective_from: '2026-12-01', weekday: 2 } }
  assert.equal(verify(sign(identity, correction, 'a'.repeat(64), secret, now), identity, approval, secret, now), null)
})
test('SQL errors are scrubbed and stale provisioning is a conflict', async () => {
  for (const [code, message, status] of [['P0001', 'Stale school settings revision', 409], ['P0001', 'Schedule already provisioned', 409], ['P0001', 'Provisioning preview changed; review again', 409], ['P0001', 'School owner authorization required', 403], ['P0001', 'Teacher time off', 422], ['XX000', 'private database detail', 503]]) {
    const s = scenario(); s.rpcResult = () => ({ data: null, error: { code, message } }); const h = harness(s), response = await h.load(file).POST(post({ action: 'preview', proposal: proposal() }), params)
    assert.equal(response.status, status); assert.ok(!(await response.text()).includes('private database detail'))
  }
})
test('malformed RPC output never gives a usable review token', async () => {
  for (const mutate of [r => r.series.id = id(99), r => r.series.revision = 1, r => r.settings_revision = 2, r => r.series.occurrences = [], r => r.version = 2, r => r.fingerprint = 'bad', r => r.series.occurrences.pop(), r => r.series.occurrences[0].status = 'cancelled', r => r.series.segments[0].teacher_person_id = id(99)]) {
    const s = scenario(), r = result(); mutate(r); s.rpcResult = () => ({ data: r, error: null }); const h = harness(s), response = await h.load(file).POST(post({ action: 'preview', proposal: proposal() }), params)
    assert.equal(response.status, 503); assert.equal((await response.json()).preview_token, undefined)
  }
})