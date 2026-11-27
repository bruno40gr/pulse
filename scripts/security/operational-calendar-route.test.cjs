/* eslint-disable @typescript-eslint/no-require-imports -- Network-free synthetic route execution. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createHarness, HEAD, DEMO } = require('./synthetic-harness.cjs')
const id = n => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`
const file = 'app/api/academy/calendar-corrections/route.ts'
const moduleFile = 'lib/operational-calendar-correction.ts'
const url = `http://synthetic.invalid/api/academy/calendar-corrections?tenant=${HEAD}`
const correction = () => ({ series_id: id(10), revision: 0, reason: 'Synthetic schedule review', scope: 'occurrence', patch: {
  occurrence_id: id(30), wall_start: '2026-12-02T14:00:00', duration_minutes: 30,
  teacher_person_id: id(4), location: 'School', room: 'One', status: 'confirmed',
} })
const post = (body, headers = {}) => new Request(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) })
const preview = () => ({ version: 1, scope: 'occurrence', before: { id: id(10), revision: 0 }, after: { id: id(10), revision: 1 }, fingerprint: 'a'.repeat(64) })
function scenario() {
  return { env: { ENABLE_OPERATIONAL_CALENDAR_CORRECTIONS: 'true', OPERATIONAL_CALENDAR_PREVIEW_SECRET: 'synthetic-only-preview-secret-32-bytes-long' }, authUser: { id: 'auth' }, fixtures: {
    tenants: [{ id: HEAD }], tenant_memberships: [{ id: id(2), tenant_id: HEAD, person_id: id(5), auth_user_id: 'auth', role_id: id(3), status: 'active' }],
    roles: [{ id: id(3), tenant_id: HEAD, key: 'owner' }], role_permissions: [], permissions: [],
  }, rpcResults: { preview_operational_calendar_correction: preview(), apply_operational_calendar_correction: { revision: 1, change_id: id(40) }, read_operational_calendar_series: { id: id(10), revision: 0, segments: [], occurrences: [] } } }
}
function harness(input = scenario()) {
  const names = { read: 'read_operational_calendar_series', review_lifecycle: 'read_operational_calendar_series', preview: 'preview_operational_calendar_correction', apply: 'apply_operational_calendar_correction' }
  input.rpcResult = ({ name, payload }) => name === 'operational_calendar_gateway'
    ? { data: payload.p_action === 'list' ? [] : input.rpcResults?.[names[payload.p_action]] ?? null, error: input.rpcErrors?.[names[payload.p_action]] || null } : null
  const h = createHarness(); h.setScenario(input); return h
}
test('anonymous, demo, suspended, foreign and non-owner requests never reach calendar storage', async () => {
  const suspended = scenario(); suspended.fixtures.tenant_memberships[0].status = 'suspended'
  const admin = scenario(); admin.fixtures.roles[0].key = 'admin'
  for (const [input, request, status] of [
    [{}, post({}), 401], [{ actor: { access: { kind: 'demo', tenantId: DEMO } } }, post({}), 403],
    [suspended, post({}), 403], [admin, post({}), 403], [scenario(), new Request(url.replace(HEAD, id(99))), 403],
  ]) {
    const h = harness(input), route = h.load(file)
    const response = request.method === 'POST' ? await route.POST(request) : await route.GET(request)
    assert.equal(response.status, status)
    assert.equal(h.getQueries().some(q => q.operation === 'rpc'), false)
    assert.match(response.headers.get('cache-control'), /no-store/)
  }
})
test('default-off and missing dedicated signing secret block read, preview and apply', async () => {
  for (const [env, status] of [[{}, 404], [{ ENABLE_OPERATIONAL_CALENDAR_CORRECTIONS: 'true' }, 503]]) {
    const s = scenario(); s.env = env
    const h = harness(s), route = h.load(file)
    assert.equal((await route.GET(new Request(`${url}&series_id=${id(10)}`))).status, status)
    assert.equal((await route.POST(post({ action: 'preview', correction: correction() }))).status, status)
    assert.equal(h.getQueries().some(q => q.operation === 'rpc'), false)
  }
})
test('owner preview and apply use server identity, signed exact scope and no-store responses', async () => {
  const h = harness(), route = h.load(file), c = correction()
  const response = await route.POST(post({ action: 'preview', correction: c }))
  assert.equal(response.status, 200)
  const body = await response.json()
  assert.equal(body.expires_in_seconds, 300)
  assert.equal(h.getQueries().filter(q => q.operation === 'rpc').length, 1)
  assert.equal(h.getQueries().find(q => q.operation === 'rpc').table, 'operational_calendar_gateway')
  assert.equal(h.getQueries().find(q => q.operation === 'rpc').payload.p_action, 'preview')
  const applied = await route.POST(post({ action: 'apply', correction: c, preview_token: body.preview_token }))
  assert.equal(applied.status, 200)
  const q = h.getQueries().filter(q => q.operation === 'rpc').at(-1)
  assert.equal(q.table, 'operational_calendar_gateway')
  assert.equal(q.payload.p_action, 'apply')
  assert.equal(q.payload.p_tenant, HEAD)
  assert.equal(q.payload.p_actor, id(2))
  assert.equal(q.payload.p_auth_source, 'supabase')
  assert.equal(q.payload.p_preview_fingerprint, 'a'.repeat(64))
  assert.match(applied.headers.get('vary'), /Cookie/)
})
test('apply refuses altered corrections, missing tokens, tampering and cross-origin requests before RPC', async () => {
  const h = harness(), route = h.load(file), c = correction()
  const { preview_token: token } = await (await route.POST(post({ action: 'preview', correction: c }))).json()
  const previous = h.getQueries().filter(q => q.operation === 'rpc').length
  for (const body of [
    { action: 'apply', correction: { ...c, reason: 'Changed reason' }, preview_token: token },
    { action: 'apply', correction: c, preview_token: `${token}x` },
    { action: 'apply', correction: c, preview_token: '' },
    { action: 'apply', correction: { ...c, revision: 1 }, preview_token: token },
  ]) assert.equal((await route.POST(post(body))).status, 409)
  assert.equal((await route.POST(post({ action: 'preview', correction: c }, { origin: 'https://foreign.invalid' }))).status, 403)
  assert.equal((await route.POST(post({ action: 'preview', correction: c }, { 'sec-fetch-site': 'cross-site' }))).status, 403)
  assert.equal(h.getQueries().filter(q => q.operation === 'rpc').length, previous)
})
test('strict correction contract rejects actor/tenant injection, impossible dates, historical/domain state fields and ambiguous scope', async () => {
  const h = harness(), route = h.load(file), c = correction()
  for (const bad of [
    { ...c, actor: id(99) }, { ...c, tenant_id: id(99) }, { ...c, revision: -1 },
    { ...c, scope: 'series' }, { ...c, patch: { ...c.patch, status: 'no-show' } },
    { ...c, patch: { ...c.patch, source_evidence: {} } },
    { ...c, patch: { ...c.patch, duration_minutes: '30' } },
    { ...c, patch: { ...c.patch, wall_start: '2026-02-30T14:00:00' } },
    { ...c, patch: { ...c.patch, wall_start: '2026-12-02T14:00:00Z' } },
  ]) assert.equal((await route.POST(post({ action: 'preview', correction: bad }))).status, 400)
  assert.equal((await route.POST(post({ action: 'preview', correction: c, actor: id(99) }))).status, 400)
  assert.equal((await route.POST(post({ action: 'preview', correction: c }, { 'content-type': 'text/plain' }))).status, 415)
  assert.equal((await route.POST(new Request(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{' }))).status, 400)
  assert.equal((await route.POST(post({ action: 'preview', correction: { ...c, reason: 'x'.repeat(17000) } }))).status, 413)
  assert.equal(h.getQueries().some(q => q.operation === 'rpc'), false)
})
test('settings gates return a safe actionable configuration denial without a scheduling fallback', async () => {
  for (const message of ['Saved school settings required before scheduling', 'Saved school timezone requires verification', 'School resource verification required before scheduling']) {
    const s = scenario(); s.rpcErrors = { preview_operational_calendar_correction: { code: 'P0001', message } }
    const h = harness(s), response = await h.load(file).POST(post({ action: 'preview', correction: correction() }))
    assert.equal(response.status, 422)
    const body = await response.json()
    assert.equal(body.configuration_required, true)
    assert.match(body.error, /Calendar cancellation remains available/)
    assert.equal(h.getQueries().filter(q => q.operation === 'rpc').length, 1)
    assert.equal(h.getWrites().filter(q => q.operation !== 'rpc').length, 0)
  }
})
test('series GET is tenant scoped and refuses ambiguous IDs without fallback', async () => {
  const h = harness(), route = h.load(file)
  assert.equal((await route.GET(new Request(`${url}&series_id=${id(10)}`))).status, 200)
  const q = h.getQueries().find(q => q.operation === 'rpc')
  assert.equal(q.payload.p_tenant, HEAD)
  assert.equal(q.payload.p_series, id(10))
  for (const suffix of ['', '&series_id=invalid', `&series_id=${id(10)}&series_id=${id(10)}`, `&series_id=${id(10)}&actor=${id(99)}`]) {
    assert.equal((await route.GET(new Request(`${url}${suffix}`))).status, 400)
  }
})
test('operational directory uses the authorized gateway, is bounded and never falls back to history', async () => {
  const h = harness(), route = h.load(file)
  const response = await route.GET(new Request(`${url}&view=list`))
  assert.equal(response.status, 200)
  assert.deepEqual((await response.json()).series, [])
  const q = h.getQueries().find(q => q.operation === 'rpc')
  assert.equal(q.table, 'operational_calendar_gateway')
  assert.equal(q.payload.p_action, 'list')
  assert.equal(q.payload.p_tenant, HEAD)
  assert.equal(q.payload.p_actor, id(2))
  assert.equal((await route.GET(new Request(`${url}&view=list&series_id=${id(10)}`))).status, 400)
  assert.equal(h.getQueries().some(q => q.table === 'student_calendar_snapshots'), false)
})
test('lifecycle review is explicit and cancellation approvals bind the exact boundary', async () => {
  const s = scenario(), c = { ...correction(), scope: 'end_schedule', patch: { cancel_from: '2026-12-09T17:00:00' } }
  s.rpcResults.preview_operational_calendar_correction.scope = 'end_schedule'
  const h = harness(s), route = h.load(file)
  assert.equal((await route.GET(new Request(`${url}&series_id=${id(10)}&view=lifecycle`))).status, 200)
  assert.equal(h.getQueries().filter(q => q.operation === 'rpc').at(-1).payload.p_action, 'review_lifecycle')
  for (const suffix of ['&view=other', '&view=lifecycle&view=lifecycle']) assert.equal((await route.GET(new Request(`${url}&series_id=${id(10)}${suffix}`))).status, 400)
  const response = await route.POST(post({ action: 'preview', correction: c }))
  assert.equal(response.status, 200)
  const { preview_token } = await response.json()
  assert.equal((await route.POST(post({ action: 'apply', correction: { ...c, patch: { cancel_from: '2026-12-10T17:00:00' } }, preview_token }))).status, 409)
  assert.equal((await route.POST(post({ action: 'apply', correction: c, preview_token }))).status, 200)
  for (const patch of [{ cancel_from: '' }, { cancel_from: '2026-02-30T17:00:00' }, { cancel_from: '2026-12-09T17:00:00Z' }, { cancel_from: '2026-12-09T17:00:00', status: 'ended' }]) {
    assert.equal((await route.POST(post({ action: 'preview', correction: { ...c, patch } }))).status, 400)
  }
})
test('database errors are bounded and scrubbed; stale and changed previews are conflicts', async () => {
  for (const [error, status] of [
    [{ code: 'P0001', message: 'Stale calendar revision' }, 409],
    [{ code: 'P0001', message: 'Calendar preview changed; review again' }, 409],
    [{ code: 'P0001', message: 'Calendar owner authorization required' }, 403],
    [{ code: 'P0001', message: 'Calendar resource overlap' }, 422],
    [{ code: '42501', message: 'private database secret' }, 503],
  ]) {
    const s = scenario(); s.rpcErrors = { preview_operational_calendar_correction: error }
    const h = harness(s), response = await h.load(file).POST(post({ action: 'preview', correction: correction() }))
    assert.equal(response.status, status)
    assert.equal((await response.text()).includes('private database secret'), false)
  }
})
test('malformed RPC results never produce a usable preview or save confirmation', async () => {
  const s = scenario(); s.rpcResults.preview_operational_calendar_correction.after.revision = 99
  const h = harness(s)
  assert.equal((await h.load(file).POST(post({ action: 'preview', correction: correction() }))).status, 503)
  const badSave = scenario(); badSave.rpcResults.apply_operational_calendar_correction.revision = 99
  const h2 = harness(badSave), route = h2.load(file)
  const { preview_token } = await (await route.POST(post({ action: 'preview', correction: correction() }))).json()
  assert.equal((await route.POST(post({ action: 'apply', correction: correction(), preview_token }))).status, 503)
})
test('series corrections and reversal requests have explicit strict field contracts', () => {
  const m = harness().load(moduleFile), c = correction()
  const series = { ...c, scope: 'series_from_date', patch: { effective_from: '2026-12-09', weekday: 3, lesson_time: '17:00:00', duration_minutes: 30, teacher_person_id: id(4), location: 'School', room: 'One' } }
  assert.ok(m.calendarCorrection(series))
  assert.equal(m.calendarCorrection({ ...series, patch: { ...series.patch, weekday: '3' } }), null)
  assert.equal(m.calendarCorrection({ ...series, patch: { ...series.patch, effective_from: '2026-02-30' } }), null)
  assert.equal(m.calendarCorrection({ ...series, patch: { ...series.patch, timezone: 'UTC' } }), null)
  assert.ok(m.calendarCorrection({ ...c, scope: 'reversal', patch: { change_id: id(40) } }))
  assert.equal(m.calendarCorrection({ ...c, scope: 'reversal', patch: { change_id: id(40), force: true } }), null)
})
test('preview tokens expire and bind tenant, reviewer, auth source, exact body and key', () => {
  const h = harness(), m = h.load(moduleFile), c = correction()
  const identity = { tenantId: HEAD, membershipId: id(2), authSource: 'supabase' }
  const secret = 'synthetic-only-secret-at-least-32-bytes'
  const token = m.signCalendarPreview(identity, c, 'a'.repeat(64), secret, 1000)
  assert.equal(m.verifyCalendarPreview(token, identity, c, secret, 1001), 'a'.repeat(64))
  for (const [i, body, key, now] of [
    [{ ...identity, tenantId: id(99) }, c, secret, 1001],
    [{ ...identity, membershipId: id(99) }, c, secret, 1001],
    [{ ...identity, authSource: 'legacy' }, c, secret, 1001],
    [identity, { ...c, scope: 'reversal' }, secret, 1001],
    [identity, c, 'different-key', 1001], [identity, c, secret, 301000], [identity, c, secret, 999],
  ]) assert.equal(m.verifyCalendarPreview(token, i, body, key, now), null)
  const reordered = { patch: { ...c.patch }, scope: c.scope, reason: c.reason, revision: c.revision, series_id: c.series_id }
  assert.equal(m.verifyCalendarPreview(token, identity, reordered, secret, 1001), 'a'.repeat(64))
})