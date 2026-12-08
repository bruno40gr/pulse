/* eslint-disable @typescript-eslint/no-require-imports -- Offline synthetic fixtures. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createHarness, HEAD } = require('./synthetic-harness.cjs')
const route = 'app/api/inbox/broadcasts/route.ts'
const BODY = 'Rehearsal is cancelled tonight.'
const PHONE_A = '+12025550101'
const PHONE_B = '+12025550102'

function setup({ role = 'owner', readPermission = true, enabled = true, errors = {}, messages } = {}) {
  const h = createHarness()
  h.setScenario({
    env: enabled ? { ENABLE_SMS_BROADCASTS: 'enabled' } : {},
    actor: { personId: 'viewer', displayName: 'Viewer' },
    fixtures: {
      tenant_memberships: [{ id: 'm', tenant_id: HEAD, person_id: 'viewer', role_id: 'r', legacy_access_enabled: true, status: 'unclaimed' }],
      roles: [{ id: 'r', tenant_id: HEAD, key: role }],
      permissions: readPermission ? [{ id: 'perm-read', key: 'communications.read' }] : [],
      role_permissions: readPermission ? [{ role_id: 'r', permission_id: 'perm-read' }] : [],
      messages: messages || [
        { id: 'm1', tenant_id: HEAD, campaign_id: 'c1', contact_id: 'p1', direction: 'outbound', body: BODY, status: 'delivered', error_message: null, created_at: '2026-12-01T16:00:00.000Z', to_phone: PHONE_A, from_phone: '+12025550999' },
        { id: 'm2', tenant_id: HEAD, campaign_id: 'c1', contact_id: 'p2', direction: 'outbound', body: BODY, status: 'delivered', error_message: null, created_at: '2026-12-01T16:00:00.000Z', to_phone: PHONE_B, from_phone: '+12025550999' },
        { id: 'm3', tenant_id: HEAD, campaign_id: null, contact_id: 'p1', direction: 'inbound', body: 'Confirm!', status: 'received', error_message: null, created_at: '2026-12-01T18:00:00.000Z', to_phone: '+12025550999', from_phone: PHONE_A },
      ],
      people: [{ id: 'p1', tenant_id: HEAD, first_name: 'Guitar', last_name: 'Dad' }, { id: 'p2', tenant_id: HEAD, first_name: 'Bass', last_name: 'Mom' }],
    },
    errors,
  })
  return h
}

const request = () => new Request(`http://synthetic.invalid/api/inbox/broadcasts?tenant=${HEAD}`)

test('stays dark when the flag is off', async () => {
  const h = setup({ enabled: false })
  const response = await h.load(route).GET(request())
  assert.equal(response.status, 404)
  assert.deepEqual(Array.from(h.getQueries()), [])
})

// Owner decision, 8 December 2026: broadcasts follow communications.read rather than the
// Owner/Admin role, so teachers and other staff with the permission see them. Deleting a
// conversation stays Owner/Admin only in /api/inbox.
test('staff who can read communications see broadcasts', async () => {
  const h = setup({ role: 'staff' })
  const response = await h.load(route).GET(request())
  assert.equal(response.status, 200)
  assert.equal((await response.json()).broadcasts.length, 1)
})

test('a member without the read permission is refused', async () => {
  const h = setup({ role: 'staff', readPermission: false })
  const response = await h.load(route).GET(request())
  assert.equal(response.status, 403)
  assert.equal((await response.json()).error, 'You do not have permission to perform this action.')
  assert.equal(h.getQueries().some(query => query.table === 'messages'), false)
})

test('owner sees one broadcast with replies and delivery state', async () => {
  const h = setup()
  const response = await h.load(route).GET(request())
  assert.equal(response.status, 200)
  const { broadcasts } = await response.json()
  assert.equal(broadcasts.length, 1)
  assert.equal(broadcasts[0].sentCount, 2)
  assert.equal(broadcasts[0].repliedCount, 1)
  assert.equal(broadcasts[0].awaitingCount, 1)
  assert.equal(broadcasts[0].recipients.find(recipient => recipient.contactId === 'p1').name, 'Guitar Dad')
  // Every read is tenant scoped.
  for (const query of h.getQueries().filter(query => ['messages', 'people'].includes(query.table))) {
    assert.ok(query.filters.some(filter => filter[0] === 'eq' && filter[1] === 'tenant_id' && filter[2] === HEAD))
  }
})

test('a failed read returns nothing about messages or numbers', async () => {
  const h = setup({ errors: { messages: { message: `read failed for ${BODY} ${PHONE_A}` } } })
  const response = await h.load(route).GET(request())
  assert.equal(response.status, 503)
  const body = await response.text()
  assert.equal(body.includes(BODY), false)
  assert.equal(body.includes(PHONE_A), false)
})
