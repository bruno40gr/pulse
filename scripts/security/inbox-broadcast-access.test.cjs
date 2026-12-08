/* eslint-disable @typescript-eslint/no-require-imports -- Synthetic route checks; no live services. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createHarness, HEAD } = require('./synthetic-harness.cjs')

const routePath = 'app/api/inbox/broadcasts/route.ts'

/**
 * Owner decision, 8 December 2026: teachers read broadcasts. The route used to require the
 * Owner/Admin role on top of the read permission; it now follows the permission, which the
 * Teacher role holds, while someone without it is still refused.
 */
function scenario({ role = 'teacher', permission = true } = {}) {
  return {
    authUser: { id: 'auth' },
    env: { ENABLE_SMS_BROADCASTS: 'enabled' },
    fixtures: {
      tenant_memberships: [{ id: 'member', tenant_id: HEAD, person_id: 'person', auth_user_id: 'auth', role_id: 'role', status: 'active' }],
      roles: [{ id: 'role', tenant_id: HEAD, key: role }],
      people: [{ id: 'person', tenant_id: HEAD, first_name: 'A', last_name: 'Teacher' }],
      permissions: [{ id: 'read', key: 'communications.read' }],
      role_permissions: permission ? [{ role_id: 'role', permission_id: 'read' }] : [],
      messages: [],
    },
  }
}

const request = () => new Request(`http://synthetic.invalid/api/inbox/broadcasts?tenant=${HEAD}`)

test('a teacher who can read communications sees broadcasts', async () => {
  const h = createHarness()
  h.setScenario(scenario())
  const response = await h.load(routePath).GET(request())
  assert.equal(response.status, 200)
  assert.deepEqual((await response.json()).broadcasts, [])
})

test('an owner still sees broadcasts', async () => {
  const h = createHarness()
  h.setScenario(scenario({ role: 'owner', permission: false }))
  assert.equal((await h.load(routePath).GET(request())).status, 200)
})

test('a teacher without the read permission is refused', async () => {
  const h = createHarness()
  h.setScenario(scenario({ permission: false }))
  assert.equal((await h.load(routePath).GET(request())).status, 403)
})

test('broadcasts stay invisible while the feature flag is off', async () => {
  const h = createHarness()
  const config = scenario()
  config.env = {}
  h.setScenario(config)
  assert.equal((await h.load(routePath).GET(request())).status, 404)
})
