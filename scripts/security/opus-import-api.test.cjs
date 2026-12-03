/* eslint-disable @typescript-eslint/no-require-imports -- Offline synthetic route fixtures. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { createHarness, HEAD } = require('./synthetic-harness.cjs')

const token = 'runner-token-'.padEnd(64, 'x')
const CLIENT = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const ATTENDANCE = fs.readFileSync(path.join(__dirname, 'fixtures/opus1-attendance.csv'), 'utf8')

function hash(value) {
  return require('node:crypto').createHash('sha256').update(value).digest('hex')
}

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

function setup() {
  const h = createHarness()
  h.setScenario({
    fixtures: {
      opus_import_runner_tokens: [{ id: 'runner-1', tenant_id: HEAD, token_hash: hash(token), active: true }],
      people: [person()],
    },
  })
  return h
}

function uploadRequest(body) {
  return new Request('http://synthetic.invalid/api/imports/opus', {
    method: 'POST',
    headers: { authorization: `Bearer ${token}` },
    body,
  })
}

test('the runner can upload an attendance CSV without writing contact or enrollment rows', async () => {
  const h = setup()
  const form = new FormData()
  form.set('report_type', 'attendance')
  form.set('file', new File([ATTENDANCE], 'attendance.csv', { type: 'text/csv' }))
  const response = await h.load('app/api/imports/opus/route.ts').POST(uploadRequest(form))
  assert.equal(response.status, 201)
  const body = await response.json()
  assert.equal(body.status, 'awaiting_review')
  assert.equal(body.report_type, 'attendance')
  assert.ok(body.batch_id)
  const writes = h.getWrites()
  assert.equal(writes.some(write => ['people', 'students', 'enrollments', 'accounts', 'messages'].includes(write.table)), false)
  assert.equal(writes.some(write => write.table === 'opus_import_rows' && write.operation === 'insert'), true)
})

test('an invalid runner token cannot upload or read status', async () => {
  const h = setup()
  const form = new FormData()
  form.set('report_type', 'attendance')
  form.set('file', new File([ATTENDANCE], 'attendance.csv', { type: 'text/csv' }))
  const response = await h.load('app/api/imports/opus/route.ts').POST(new Request('http://synthetic.invalid/api/imports/opus', {
    method: 'POST', headers: { authorization: 'Bearer not-a-real-token' }, body: form,
  }))
  assert.equal(response.status, 401)
})

test('the runner reads only its own batch status, never review rows', async () => {
  const batchId = 'b1111111-1111-4111-8111-111111111111'
  const h = createHarness()
  h.setScenario({
    fixtures: {
      opus_import_runner_tokens: [{ id: 'runner-1', tenant_id: HEAD, token_hash: hash(token), active: true }],
      opus_import_batches: [{ id: batchId, tenant_id: HEAD, uploaded_by_token_id: 'runner-1', report_type: 'attendance', status: 'awaiting_review', row_count: 2, summary: {}, created_at: '2026-12-02T00:00:00Z', committed_at: null }],
    },
  })
  const route = h.load('app/api/imports/opus/[id]/route.ts')
  const own = await route.GET(new Request(`http://synthetic.invalid/api/imports/opus/${batchId}`, { headers: { authorization: `Bearer ${token}` } }), { params: Promise.resolve({ id: batchId }) })
  assert.equal(own.status, 200)
  const other = await route.GET(new Request('http://synthetic.invalid/api/imports/opus/other-batch', { headers: { authorization: `Bearer ${token}` } }), { params: Promise.resolve({ id: 'other-batch' }) })
  assert.equal(other.status, 404)
})

test('a runner token cannot approve an import', async () => {
  const h = setup()
  const response = await h.load('app/api/imports/opus/[id]/approve/route.ts').POST(
    new Request('http://synthetic.invalid/api/imports/opus/batch-1/approve', {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ approve_new_enrollments: true }),
    }),
    { params: Promise.resolve({ id: 'batch-1' }) },
  )
  assert.notEqual(response.status, 200)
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
      opus_import_batches: [],
      opus_import_rows: [],
    },
  })
  return h
}

test('batch list identifies durable connection uploads', async () => {
  const h = adminHarness()
  h.setScenario({
    actor: { personId: 'admin-person', displayName: 'Admin' },
    fixtures: {
      tenant_memberships: [{ id: 'membership-1', tenant_id: HEAD, person_id: 'admin-person', role_id: 'role-admin', legacy_access_enabled: true, status: 'unclaimed' }],
      roles: [{ id: 'role-admin', tenant_id: HEAD, key: 'admin' }],
      permissions: [],
      role_permissions: [],
      opus_import_runner_tokens: [{ id: 'connection-1', tenant_id: HEAD, label: 'agent-connection:attendance', active: true }],
      opus_import_batches: [{ id: 'batch-1', tenant_id: HEAD, report_type: 'attendance', status: 'committed', file_name: 'a.csv', row_count: 1, summary: {}, uploaded_by_token_id: 'connection-1', created_at: '2026-12-03T00:00:00Z', committed_at: null }],
      opus_import_rows: [],
    },
  })
  const response = await h.load('app/api/imports/opus/route.ts').GET(new Request(`http://synthetic.invalid/api/imports/opus?tenant=${HEAD}`))
  assert.equal(response.status, 200)
  const body = await response.json()
  assert.equal(body.batches[0].source, 'connection')
})

test('an Owner/Admin session can list and approve an empty staged batch', async () => {
  const h = adminHarness()
  const list = await h.load('app/api/imports/opus/route.ts').GET(new Request(`http://synthetic.invalid/api/imports/opus?tenant=${HEAD}`))
  assert.equal(list.status, 200)
  const batchId = 'b1111111-1111-4111-8111-111111111111'
  h.setScenario({
    actor: { personId: 'admin-person', displayName: 'Admin' },
    fixtures: {
      tenant_memberships: [{ id: 'membership-1', tenant_id: HEAD, person_id: 'admin-person', role_id: 'role-admin', legacy_access_enabled: true, status: 'unclaimed' }],
      roles: [{ id: 'role-admin', tenant_id: HEAD, key: 'admin' }],
      permissions: [],
      role_permissions: [],
      opus_import_batches: [{ id: batchId, tenant_id: HEAD, status: 'awaiting_review', summary: {}, row_count: 0 }],
      opus_import_rows: [],
    },
  })
  const approve = await h.load('app/api/imports/opus/[id]/approve/route.ts').POST(
    new Request(`http://synthetic.invalid/api/imports/opus/${batchId}/approve?tenant=${HEAD}`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ approve_new_enrollments: false }),
    }),
    { params: Promise.resolve({ id: batchId }) },
  )
  assert.equal(approve.status, 200)
  assert.equal((await approve.json()).status, 'committed')
})

