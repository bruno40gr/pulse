/* eslint-disable @typescript-eslint/no-require-imports -- Offline synthetic route fixtures. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createHarness, HEAD, DEMO } = require('./synthetic-harness.cjs')

const route = 'app/api/contacts/people/[id]/route.ts'
const person = '10000000-0000-4000-8000-000000000001'
const student = '10000000-0000-4000-8000-000000000002'

function setup(options = {}) {
  const h = createHarness()
  const grants = options.grants ?? ['contacts.delete', 'contacts.manage']
  h.setScenario({
    actor: options.anonymous ? null : { personId: 'staff', displayName: 'Staff' },
    fixtures: {
      tenant_memberships: [{ id: 'm', tenant_id: HEAD, person_id: 'staff', role_id: 'r', legacy_access_enabled: true, status: 'unclaimed' }],
      roles: [{ id: 'r', tenant_id: HEAD, key: 'staff' }],
      permissions: grants.map(key => ({ id: key, key })),
      role_permissions: grants.map(key => ({ role_id: 'r', permission_id: key })),
      people: options.missing ? [] : [{ id: person, tenant_id: options.foreign ? DEMO : HEAD, first_name: 'June', last_name: 'Frank', phone: options.phone || null }],
      account_holders: options.holder ? [{ id: 'h', tenant_id: HEAD, account_id: '10000000-0000-4000-8000-000000000003', person_id: person, is_primary: false }] : [],
      students: options.student ? [{ id: student, tenant_id: HEAD, person_id: person, account_id: options.family ? '10000000-0000-4000-8000-000000000003' : null }] : [],
      student_accounts: options.link ? [{ id: 'l', tenant_id: HEAD, student_id: student, account_id: '10000000-0000-4000-8000-000000000003' }] : [],
      enrollments: options.enrollment ? [{ id: 'e', tenant_id: HEAD, student_id: student }] : [],
      lead_intakes: options.lead ? [{ id: 'lead', tenant_id: HEAD, person_id: person }] : [],
      messages: options.message ? [{ id: 'msg', tenant_id: HEAD, from_phone: options.phone, to_phone: null }] : [],
      operational_lesson_attendance: [],
      operational_lesson_notes: options.lessonNote ? [{ id: 'note', tenant_id: HEAD, student_person_id: person }] : [],
      operational_lesson_message_drafts: [],
    },
  })
  return h
}
const call = (h, id = person, tenant = HEAD) => h.load(route).DELETE(new Request(`https://synthetic.invalid/api/contacts/people/${id}?tenant=${tenant}`, { method: 'DELETE' }), { params: Promise.resolve({ id }) })
const deletions = h => h.getQueries().filter(query => query.operation === 'delete')

test('an unreferenced contact is deleted with their now-empty student row', async () => {
  const h = setup({ student: true })
  const response = await call(h)
  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), { success: true })
  const removed = deletions(h)
  assert.deepEqual(removed.map(query => query.table).sort(), ['people', 'students'])
  assert.ok(removed.every(query => query.filters.some(([method, key, value]) => method === 'eq' && key === 'tenant_id' && value === HEAD)))
})

test('a person without a student row is deleted on its own', async () => {
  const h = setup()
  assert.equal((await call(h)).status, 200)
  assert.deepEqual(deletions(h).map(query => query.table), ['people'])
})

test('missing permission, missing contact and cross-tenant contact never delete', async () => {
  for (const [options, expected] of [[{ grants: ['contacts.manage'] }, 403], [{ anonymous: true }, 401], [{ missing: true }, 404], [{ foreign: true }, 404]]) {
    const h = setup(options)
    assert.equal((await call(h)).status, expected)
    assert.equal(deletions(h).length, 0)
  }
})

test('a contact that anything else refers to is refused with the reason', async () => {
  const blocked = [
    [{ holder: true }, 'This contact is an account holder. Remove that role first.'],
    [{ student: true, family: true }, 'This contact belongs to a family account. Remove them from the family group first.'],
    [{ student: true, link: true }, 'This contact belongs to a family account. Remove them from the family group first.'],
    [{ student: true, enrollment: true }, 'This contact has enrollments. They cannot be deleted.'],
    [{ lead: true }, 'This contact is attached to a lead. Close the lead first.'],
    [{ lessonNote: true }, 'This contact has lesson attendance or notes. They cannot be deleted.'],
    [{ phone: '+15555550100', message: true }, 'This contact has message history. They cannot be deleted.'],
  ]
  for (const [options, error] of blocked) {
    const h = setup(options)
    const response = await call(h)
    assert.equal(response.status, 409, error)
    assert.equal((await response.json()).error, error)
    assert.equal(deletions(h).length, 0)
    assert.equal(h.getQueries().some(query => query.operation !== 'select'), false)
  }
})
