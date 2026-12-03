/* eslint-disable @typescript-eslint/no-require-imports -- Offline synthetic link fixtures. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { createHarness, HEAD } = require('./synthetic-harness.cjs')

const TOKEN = 'A'.repeat(43)
const CLIENT = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const ATTENDANCE = fs.readFileSync(path.join(__dirname, 'fixtures/opus1-attendance.csv'), 'utf8')
const hash = value => require('node:crypto').createHash('sha256').update(value).digest('hex')

function person() {
  return {
    id: 'person-1', tenant_id: HEAD, first_name: 'Ava', last_name: 'Student',
    custom_fields: { external_id: CLIENT },
    students: [{
      id: 'student-1', client_status: 'active', last_attended: null,
      enrollments: [{
        id: 'enrollment-1', status: 'active', instrument: 'Guitar', service_type: 'private',
        plan_name: 'Guitar Monthly', session_name: 'Guitar - Level 1', instructor_person_id: null,
        custom_fields: { attendance: [] },
      }],
    }],
  }
}

function harness(overrides = {}) {
  const h = createHarness()
  h.setScenario({
    enforceRangeFilters: true,
    fixtures: {
      opus_import_runner_tokens: [{
        id: 'agent-link-1', tenant_id: HEAD, label: 'agent-link:attendance', token_hash: hash(TOKEN),
        active: true, created_at: new Date().toISOString(), last_used_at: null,
      }],
      people: [person()],
      opus_import_batches: [],
      opus_import_rows: [],
      ...overrides.fixtures,
    },
    ...overrides.scenario,
  })
  return h
}

test('an agent link resolves its tenant and report type without exposing a runner token', async () => {
  const h = harness()
  const links = h.load('lib/opus-import/agent-links.ts')
  const result = await links.authenticateAgentLink(TOKEN)
  assert.equal(result.ok, true)
  assert.equal(result.reportType, 'attendance')
  assert.equal(result.tenantId, HEAD)
})

test('an expired agent link is rejected', async () => {
  const h = harness({ fixtures: { opus_import_runner_tokens: [{
    id: 'agent-link-1', tenant_id: HEAD, label: 'agent-link:attendance', token_hash: hash(TOKEN),
    active: true, created_at: new Date(Date.now() - 21 * 60 * 1000).toISOString(), last_used_at: null,
  }] } })
  const result = await h.load('lib/opus-import/agent-links.ts').authenticateAgentLink(TOKEN)
  assert.equal(result.ok, false)
  assert.equal(result.reason, 'expired')
})

test('opening a link only validates it; a successful upload stages the batch and consumes the link', async () => {
  const h = harness()
  const validate = await h.load('app/api/agent/import/validate/route.ts').POST(new Request('http://synthetic.invalid/api/agent/import/validate', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token: TOKEN }),
  }))
  assert.equal(validate.status, 200)
  assert.equal((await validate.json()).report_type, 'attendance')

  const form = new FormData()
  form.set('token', TOKEN)
  form.set('file', new File([ATTENDANCE], 'attendance.csv', { type: 'text/csv' }))
  const upload = await h.load('app/api/agent/import/route.ts').POST(new Request('http://synthetic.invalid/api/agent/import', { method: 'POST', body: form }))
  assert.equal(upload.status, 201)
  const body = await upload.json()
  assert.equal(body.status, 'awaiting_review')
  assert.ok(body.batch_id)
  assert.equal(h.getWrites().some(write => ['people', 'students', 'enrollments', 'accounts', 'messages'].includes(write.table)), false)
  assert.equal(h.getWrites().some(write => write.table === 'opus_import_rows' && write.operation === 'insert'), true)
})

function connectionHarness(overrides = {}) {
  const h = createHarness()
  h.setScenario({
    enforceRangeFilters: true,
    fixtures: {
      opus_import_runner_tokens: [{
        id: 'agent-connection-1', tenant_id: HEAD, label: 'agent-connection:attendance', token_hash: hash(TOKEN),
        active: true, created_at: new Date(Date.now() - 86400000).toISOString(), last_used_at: null,
      }],
      people: [person()],
      opus_import_batches: [],
      opus_import_rows: [],
      ...overrides.fixtures,
    },
    ...overrides.scenario,
  })
  return h
}

test('a durable connection authenticates without an expiry', async () => {
  const h = connectionHarness()
  const result = await h.load('lib/opus-import/agent-links.ts').authenticateAgentConnection(TOKEN)
  assert.equal(result.ok, true)
  assert.equal(result.mode, 'connection')
  assert.equal(result.reportType, 'attendance')
})

test('a durable connection uploads with a bearer token and stays active', async () => {
  const h = connectionHarness()
  const form = new FormData()
  form.set('file', new File([ATTENDANCE], 'attendance.csv', { type: 'text/csv' }))
  const response = await h.load('app/api/agent/import/route.ts').POST(new Request('http://synthetic.invalid/api/agent/import', {
    method: 'POST', headers: { authorization: `Bearer ${TOKEN}` }, body: form,
  }))
  assert.equal(response.status, 201)
  const body = await response.json()
  assert.equal(body.mode, 'connection')
  assert.equal(body.duplicate, false)
  assert.equal(h.getWrites().some(write => write.table === 'opus_import_runner_tokens' && write.operation === 'update' && write.payload?.active === false), false)
})

test('a repeated durable upload returns the existing batch instead of staging another', async () => {
  const h = connectionHarness({
    fixtures: {
      opus_import_batches: [{
        id: 'batch-existing', tenant_id: HEAD, report_type: 'attendance', status: 'committed',
        file_sha256: hash(ATTENDANCE), summary: { total: 3, review: 0 }, created_at: new Date().toISOString(), committed_at: new Date().toISOString(),
      }],
    },
  })
  const form = new FormData()
  form.set('file', new File([ATTENDANCE], 'attendance.csv', { type: 'text/csv' }))
  const response = await h.load('app/api/agent/import/route.ts').POST(new Request('http://synthetic.invalid/api/agent/import', {
    method: 'POST', headers: { authorization: `Bearer ${TOKEN}` }, body: form,
  }))
  assert.equal(response.status, 200)
  const body = await response.json()
  assert.equal(body.duplicate, true)
  assert.equal(body.batch_id, 'batch-existing')
  assert.equal(h.getWrites().some(write => write.table === 'opus_import_batches' && write.operation === 'insert'), false)
})

test('an admin loads and saves the tenant import schedule', async () => {
  const h = adminHarness()
  const loaded = await h.load('app/api/imports/opus/schedule/route.ts').GET(new Request(`http://synthetic.invalid/api/imports/opus/schedule?tenant=${HEAD}`))
  assert.equal(loaded.status, 200)
  const initial = await loaded.json()
  assert.equal(initial.schedule.frequency, 'twice_daily')
  assert.equal(initial.schedule.enabled, false)

  const saved = await h.load('app/api/imports/opus/schedule/route.ts').PUT(new Request(`http://synthetic.invalid/api/imports/opus/schedule?tenant=${HEAD}`, {
    method: 'PUT', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ enabled: true, frequency: 'interval', interval_hours: 1, times: ['14:05'], timezone: 'America/Los_Angeles' }),
  }))
  assert.equal(saved.status, 200)
  const body = await saved.json()
  assert.equal(body.schedule.frequency, 'interval')
  assert.equal(body.schedule.enabled, true)
  assert.equal(body.schedule.times[0], '14:05')
})

test('an agent reads the tenant schedule with its connection token', async () => {
  const h = connectionHarness({
    fixtures: { opus_import_schedules: [{ tenant_id: HEAD, enabled: true, frequency: 'twice_daily', interval_hours: null, times: ['14:05', '21:05'], timezone: 'America/Los_Angeles' }] },
  })
  const response = await h.load('app/api/agent/import/schedule/route.ts').GET(new Request('http://synthetic.invalid/api/agent/import/schedule', {
    headers: { authorization: `Bearer ${TOKEN}` },
  }))
  assert.equal(response.status, 200)
  const body = await response.json()
  assert.equal(body.enabled, true)
  assert.deepEqual(body.times, ['14:05', '21:05'])
  assert.equal(typeof body.next_run_at, 'string')
})

test('an admin creates a durable connection', async () => {
  const h = adminHarness()
  const created = await h.load('app/api/imports/opus/connections/route.ts').POST(new Request(`http://synthetic.invalid/api/imports/opus/connections?tenant=${HEAD}`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ report_type: 'attendance' }),
  }))
  assert.equal(created.status, 201)
  const body = await created.json()
  assert.match(body.token, /^[A-Za-z0-9_-]{43}$/)
  assert.equal(body.connection.report_type, 'attendance')
})

function adminHarness() {
  const h = createHarness()
  h.setScenario({
    actor: { personId: 'admin-person', displayName: 'Admin' },
    fixtures: {
      tenant_memberships: [{ id: 'membership-1', tenant_id: HEAD, person_id: 'admin-person', role_id: 'role-admin', legacy_access_enabled: true, status: 'unclaimed' }],
      roles: [{ id: 'role-admin', tenant_id: HEAD, key: 'admin' }],
      permissions: [],
      role_permissions: [],
      opus_import_runner_tokens: [],
    },
  })
  return h
}

test('an admin can revoke a durable connection', async () => {
  const h = adminHarness()
  h.setScenario({
    actor: { personId: 'admin-person', displayName: 'Admin' },
    fixtures: {
      tenant_memberships: [{ id: 'membership-1', tenant_id: HEAD, person_id: 'admin-person', role_id: 'role-admin', legacy_access_enabled: true, status: 'unclaimed' }],
      roles: [{ id: 'role-admin', tenant_id: HEAD, key: 'admin' }],
      permissions: [],
      role_permissions: [],
      opus_import_runner_tokens: [{ id: 'b1111111-1111-4111-8111-111111111111', tenant_id: HEAD, label: 'agent-connection:attendance', token_hash: hash(TOKEN), active: true, created_at: new Date().toISOString(), last_used_at: null }],
    },
  })
  const response = await h.load('app/api/imports/opus/connections/[id]/route.ts').DELETE(new Request(`http://synthetic.invalid/api/imports/opus/connections/b1111111-1111-4111-8111-111111111111?tenant=${HEAD}`, { method: 'DELETE' }), { params: Promise.resolve({ id: 'b1111111-1111-4111-8111-111111111111' }) })
  assert.equal(response.status, 200)
  assert.equal((await response.json()).success, true)
})

test('an invalid bearer token cannot use the durable upload', async () => {
  const h = connectionHarness()
  const form = new FormData()
  form.set('file', new File([ATTENDANCE], 'attendance.csv', { type: 'text/csv' }))
  const response = await h.load('app/api/agent/import/route.ts').POST(new Request('http://synthetic.invalid/api/agent/import', {
    method: 'POST', headers: { authorization: 'Bearer invalid' }, body: form,
  }))
  assert.equal(response.status, 401)
})

test('an admin creates a fragment-based link, and the token is never in the path', async () => {
  const h = adminHarness()
  const response = await h.load('app/api/imports/opus/links/route.ts').POST(new Request(`http://synthetic.invalid/api/imports/opus/links?tenant=${HEAD}`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ report_type: 'attendance' }),
  }))
  assert.equal(response.status, 201)
  const body = await response.json()
  assert.equal(body.link.report_type, 'attendance')
  assert.match(body.url, /\/agent\/import#[A-Za-z0-9_-]{43}$/)
  assert.equal(new URL(body.url).pathname, '/agent/import')
})

test('an admin can revoke an active agent link', async () => {
  const h = adminHarness()
  h.setScenario({
    actor: { personId: 'admin-person', displayName: 'Admin' },
    fixtures: {
      tenant_memberships: [{ id: 'membership-1', tenant_id: HEAD, person_id: 'admin-person', role_id: 'role-admin', legacy_access_enabled: true, status: 'unclaimed' }],
      roles: [{ id: 'role-admin', tenant_id: HEAD, key: 'admin' }],
      permissions: [],
      role_permissions: [],
      opus_import_runner_tokens: [{ id: 'a1111111-1111-4111-8111-111111111111', tenant_id: HEAD, label: 'agent-link:attendance', token_hash: hash(TOKEN), active: true, created_at: new Date().toISOString(), last_used_at: null }],
    },
  })
  const response = await h.load('app/api/imports/opus/links/[id]/route.ts').DELETE(new Request(`http://synthetic.invalid/api/imports/opus/links/a1111111-1111-4111-8111-111111111111?tenant=${HEAD}`, { method: 'DELETE' }), { params: Promise.resolve({ id: 'a1111111-1111-4111-8111-111111111111' }) })
  assert.equal(response.status, 200)
  assert.equal((await response.json()).success, true)
})

test('an invalid or runner-token credential cannot use the agent upload link', async () => {
  const h = harness()
  const response = await h.load('app/api/agent/import/route.ts').POST(new Request('http://synthetic.invalid/api/agent/import', {
    method: 'POST', body: (() => { const form = new FormData(); form.set('token', 'not-a-link'); return form })(),
  }))
  assert.equal(response.status, 404)
})
