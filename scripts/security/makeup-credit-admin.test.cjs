/* eslint-disable @typescript-eslint/no-require-imports */
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { createHarness, HEAD } = require('./synthetic-harness.cjs')

const root = path.resolve(__dirname, '..', '..')
const TENANT = HEAD
const CREDIT = '00000000-0000-4000-8000-000000000011'

function baseScenario(roleKey = 'owner', permissions = ['calendar.correct']) {
  return {
    authUser: { id: 'user-1', email: 'owner@example.com' },
    env: {
      ENABLE_PRIVATE_MAKEUPS: 'true',
      ENABLE_OPERATIONAL_CALENDAR_CORRECTIONS: 'true',
      ENABLE_PARENT_ACCESS: 'true',
      ENABLE_PARENT_EMAIL_CODES: 'true',
    },
    fixtures: {
      tenants: [{ id: TENANT, slug: 'headliner', name: 'Headliner' }],
      roles: [{ id: 'role-1', tenant_id: TENANT, key: roleKey }],
      tenant_memberships: [{
        id: 'member-1',
        tenant_id: TENANT,
        auth_user_id: 'user-1',
        role_id: 'role-1',
        status: 'active',
        person_id: 'person-1',
      }],
      role_permissions: permissions.map((_, i) => ({ role_id: 'role-1', permission_id: String(i) })),
      permissions: permissions.map((key, i) => ({ id: String(i), key })),
    },
  }
}

function makeReq(urlPath, body) {
  return new Request(`http://synthetic.invalid${urlPath}?tenant=${TENANT}`, {
    method: 'POST',
    headers: {
      origin: 'http://synthetic.invalid',
      'content-type': 'application/json',
    },
    body: JSON.stringify(body),
  })
}

test('admin makeup credit controls enforce staff-only auth, validate dates/notes, and route to manage_makeup_credit', async () => {
  const harness = createHarness()

  // 1. Owner can set expiration date
  harness.setScenario({
    ...baseScenario('owner'),
    rpcResults: { manage_makeup_credit: { credit: CREDIT, action: 'set_expiry', status: 'available', expires: '2027-06-30T23:59:59Z' } },
  })
  const route = harness.load('app/api/academy/operational-calendar/makeups/route.ts')
  const setRes = await route.POST(makeReq('/api/academy/operational-calendar/makeups', {
    view: 'staff',
    action: 'set_expiry',
    credit: CREDIT,
    expiresDate: '2027-06-30',
  }))
  assert.equal(setRes.status, 200)
  const setCall = harness.getQueries().find(q => q.table === 'manage_makeup_credit')
  assert.equal(setCall.payload.p_action, 'set_expiry')
  assert.equal(setCall.payload.p_expires_date, '2027-06-30')
  assert.equal(setCall.payload.p_credit, CREDIT)

  // 2. Owner can remove unused credit with optional note
  harness.setScenario({
    ...baseScenario('owner'),
    rpcResults: { manage_makeup_credit: { credit: CREDIT, action: 'remove', status: 'forfeited', expires: null } },
  })
  const rmRes = await route.POST(makeReq('/api/academy/operational-calendar/makeups', {
    view: 'staff',
    action: 'remove',
    credit: CREDIT,
    note: 'Legacy credit with no expiration',
  }))
  assert.equal(rmRes.status, 200)
  const rmCall = harness.getQueries().find(q => q.table === 'manage_makeup_credit')
  assert.equal(rmCall.payload.p_action, 'remove')
  assert.equal(rmCall.payload.p_note, 'Legacy credit with no expiration')

  // 3. Invalid date rejected with 400 before RPC
  harness.setScenario(baseScenario('owner'))
  const badDate = await route.POST(makeReq('/api/academy/operational-calendar/makeups', {
    view: 'staff',
    action: 'set_expiry',
    credit: CREDIT,
    expiresDate: '2027-02-30',
  }))
  assert.equal(badDate.status, 400)

  // 4. Self/parent view is rejected with 403
  harness.setScenario(baseScenario('owner'))
  const selfAttempt = await route.POST(makeReq('/api/academy/operational-calendar/makeups', {
    view: 'self',
    action: 'remove',
    credit: CREDIT,
  }))
  assert.equal(selfAttempt.status, 403)

  // 5. Admin without calendar.correct permission is rejected with 403
  harness.setScenario(baseScenario('admin', []))
  const adminNoPerm = await route.POST(makeReq('/api/academy/operational-calendar/makeups', {
    view: 'staff',
    action: 'remove',
    credit: CREDIT,
  }))
  assert.equal(adminNoPerm.status, 403)

  // 6. Booked credit conflict maps PT409 -> 409
  harness.setScenario({
    ...baseScenario('owner'),
    rpcErrors: { manage_makeup_credit: { code: 'PT409', message: 'Only unused makeup credits can be changed here' } },
  })
  const conflict = await route.POST(makeReq('/api/academy/operational-calendar/makeups', {
    view: 'staff',
    action: 'remove',
    credit: CREDIT,
  }))
  assert.equal(conflict.status, 409)
})

test('admin makeup credit migration and PrivateMakeups UI enforce closed-table security and staff-only visibility', () => {
  const sql = fs.readFileSync(path.join(root, 'supabase/migrations/202612310001_makeup_credit_admin_controls.sql'), 'utf8')
  assert.match(sql, /enable row level security/i)
  assert.match(sql, /revoke all on public\.makeup_credit_admin_events from public, anon, authenticated, service_role/i)
  assert.match(sql, /security definer/i)
  assert.match(sql, /set search_path = ''/i)
  assert.match(sql, /grant execute on function public\.manage_makeup_credit/i)

  const ui = fs.readFileSync(path.join(root, 'components/academy/PrivateMakeups.tsx'), 'utf8')
  assert.match(ui, /!self && !cancelling/)
  assert.match(ui, /Set expiration/)
  assert.match(ui, /Remove credit/)
})
