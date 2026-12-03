/* eslint-disable @typescript-eslint/no-require-imports -- Synthetic tests only. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createHarness, HEAD, DEMO } = require('./synthetic-harness.cjs')
const route = 'app/api/contacts/opportunities/route.ts'
const person = '11111111-1111-4111-8111-111111111111'
const lead = '22222222-2222-4222-8222-222222222222'
function setup(options = {}) {
  const h = createHarness(), grants = options.grants ?? ['contacts.read', 'leads.manage']
  h.setScenario({ actor: options.anonymous ? null : { personId: 'viewer', displayName: 'Viewer' },
    fixtures: { tenant_memberships: [{ id: 'm', tenant_id: HEAD, person_id: 'viewer', role_id: 'r', legacy_access_enabled: true, status: 'unclaimed' }], roles: [{ id: 'r', tenant_id: HEAD, key: 'staff' }], permissions: grants.map(key => ({ id: key, key })), role_permissions: grants.map(key => ({ role_id: 'r', permission_id: key })),
      people: [{ id: person, tenant_id: options.foreign ? DEMO : HEAD, first_name: 'Synthetic', last_name: 'Student' }], students: options.noStudent ? [] : [{ id: 's', tenant_id: HEAD, person_id: person }] },
    rpcResults: { create_contact_opportunities: options.rpcResult ?? [{ person_id: person, result: 'created', lead_ids: [lead] }] },
    rpcErrors: options.rpcError ? { create_contact_opportunities: { message: 'unavailable' } } : {} })
  return h
}
const request = (body = { tenant_id: HEAD, person_ids: [person], inquiry_type: 'lesson_inquiry', label: 'Private · Piano' }) => new Request('http://synthetic.invalid/api/contacts/opportunities', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
const rpcItems = h => h.getQueries().find(q => q.operation === 'rpc').payload.p_items

test('creates one programme opportunity per verified student without a band or event', async () => {
  const h = setup(), response = await h.load(route).POST(request())
  assert.equal(response.status, 200)
  const call = h.getQueries().find(q => q.operation === 'rpc')
  assert.equal(call.database, 'primary'); assert.equal(call.payload.p_tenant, HEAD)
  assert.deepEqual(JSON.parse(JSON.stringify(rpcItems(h))), [{ person_id: person, name: 'Synthetic Student', intake_type: 'lesson_inquiry', program_label: 'Private · Piano', service_label: 'Private' }])
  assert.equal(h.getQueries().filter(q => q.operation === 'rpc').length, 1)
})

test('a seasonal camp is recorded as its programme under the Group service', async () => {
  const h = setup(), response = await h.load(route).POST(request({ tenant_id: HEAD, person_ids: [person], inquiry_type: 'lesson_inquiry', label: 'Christmas Carols Camp' }))
  assert.equal(response.status, 200)
  assert.equal(rpcItems(h)[0].program_label, 'Christmas Carols Camp')
  assert.equal(rpcItems(h)[0].service_label, 'Group')
})

test('service inquiries record our service type and no programme', async () => {
  const h = setup(), response = await h.load(route).POST(request({ tenant_id: HEAD, person_ids: [person], inquiry_type: 'service_inquiry', label: 'Rehearsal room' }))
  assert.equal(response.status, 200)
  assert.equal(rpcItems(h)[0].intake_type, 'service_inquiry')
  assert.equal(rpcItems(h)[0].program_label, null)
  assert.equal(rpcItems(h)[0].service_label, 'Rehearsal room')
})

test('labels outside our vocabulary, unknown inquiry types and bad selections never reach the database', async () => {
  const bodies = [
    { tenant_id: HEAD, person_ids: [person], inquiry_type: 'lesson_inquiry', label: 'Freeform programme' },
    { tenant_id: HEAD, person_ids: [person], inquiry_type: 'lesson_inquiry', label: 'Recording and rehearsal studios' },
    { tenant_id: HEAD, person_ids: [person], inquiry_type: 'service_inquiry', label: 'Christmas Carols Camp' },
    { tenant_id: HEAD, person_ids: [person], inquiry_type: 'band_inquiry', label: 'Band' },
    { tenant_id: HEAD, person_ids: [person, person], inquiry_type: 'lesson_inquiry', label: 'Band' },
  ]
  for (const body of bodies) {
    const h = setup(), response = await h.load(route).POST(request(body))
    assert.equal(response.status, 400, JSON.stringify(body))
    assert.equal(h.getQueries().some(q => q.operation === 'rpc'), false)
  }
})

test('unauthorized, cross-tenant and non-student requests never invoke creation', async () => {
  for (const [options, body, status] of [[{ anonymous: true }, undefined, 401], [{ grants: ['contacts.read'] }, undefined, 403], [{ grants: ['leads.manage'] }, undefined, 403], [{ foreign: true }, undefined, 400], [{ noStudent: true }, undefined, 400], [{}, { tenant_id: DEMO, person_ids: [person], inquiry_type: 'lesson_inquiry', label: 'Band' }, 403]]) {
    const h = setup(options), response = await h.load(route).POST(request(body))
    assert.equal(response.status, status); assert.equal(h.getQueries().some(q => q.operation === 'rpc'), false)
  }
})

test('database errors and malformed results fail closed', async () => {
  const failed = setup({ rpcError: true })
  const response = await failed.load(route).POST(request())
  assert.equal(response.status, 503); assert.doesNotMatch(JSON.stringify(await response.json()), /unavailable/)
  for (const rpcResult of [[], [{ person_id: person, result: 'created', lead_ids: [] }], [{ person_id: person, result: 'unknown', lead_ids: [lead] }], [{ person_id: '33333333-3333-4333-8333-333333333333', result: 'created', lead_ids: [lead] }]]) {
    const h = setup({ rpcResult }), result = await h.load(route).POST(request())
    assert.equal(result.status, 503)
  }
})
