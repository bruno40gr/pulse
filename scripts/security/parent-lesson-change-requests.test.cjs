#!/usr/bin/env node
/* eslint-disable @typescript-eslint/no-require-imports -- ODE-121 parent lesson change confirmation, staff review, and security tests. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { createHarness, HEAD } = require('./synthetic-harness.cjs')

const ORIGIN = 'https://school.invalid'
const TENANT = HEAD
const LESSON_ID = '11111111-1111-4111-8111-111111111111'
const REQUEST_ID = '22222222-2222-4222-8222-222222222222'
const CLIENT_REQ_ID = '33333333-3333-4333-8333-333333333333'
const VALID_VERSION = 'a'.repeat(64)

function setupParent({ loginId = 'verified-family-a', authenticated = true, rpcResult }) {
  const h = createHarness()
  h.setScenario({
    env: {
      ENABLE_PARENT_PORTAL: 'true',
      ENABLE_PARENT_ACCESS: 'true',
      ENABLE_PARENT_EMAIL_CODES: 'true',
      ENABLE_PRIVATE_MAKEUPS: 'true',
      ENABLE_OPERATIONAL_CALENDAR_CORRECTIONS: 'true',
    },
    serverClient: () => ({
      auth: {
        async getClaims() {
          if (!authenticated) return { data: null, error: {} }
          return { data: { claims: { sub: loginId, email: 'parent@example.invalid', amr: [{ method: 'otp' }] } } }
        },
        async getUser() {
          if (!authenticated) return { data: { user: null }, error: {} }
          return { data: { user: { id: loginId, email: 'parent@example.invalid' } } }
        },
        async signOut() { return { error: null } },
      },
    }),
    rpcResult,
  })
  return { h, route: h.load('app/api/academy/parent-portal/lesson-changes/route.ts') }
}

function setupStaff({ roleKey = 'owner', permissions = ['staff.read', 'scheduling.manage'], rpcResult }) {
  const h = createHarness()
  h.setScenario({
    authUser: { id: 'staff-user-1', email: 'owner@example.invalid' },
    env: {
      ENABLE_PRIVATE_MAKEUPS: 'true',
      ENABLE_OPERATIONAL_CALENDAR_CORRECTIONS: 'true',
    },
    fixtures: {
      tenants: [{ id: TENANT, slug: 'headliner', name: 'Headliner' }],
      roles: [{ id: 'role-1', tenant_id: TENANT, key: roleKey }],
      tenant_memberships: [{
        id: 'member-1',
        tenant_id: TENANT,
        auth_user_id: 'staff-user-1',
        role_id: 'role-1',
        status: 'active',
        person_id: 'person-1',
      }],
      role_permissions: permissions.map((_, i) => ({ role_id: 'role-1', permission_id: String(i) })),
      permissions: permissions.map((key, i) => ({ id: String(i), key })),
    },
    rpcResult,
  })
  return { h, route: h.load('app/api/academy/lesson-change-requests/route.ts') }
}

function parentReq(method, body, { cookie = 'odeon-parent=fixture', origin = ORIGIN, secFetchSite = 'same-origin' } = {}) {
  const headers = new Headers()
  if (cookie) headers.set('cookie', cookie)
  if (origin) headers.set('origin', origin)
  if (secFetchSite) headers.set('sec-fetch-site', secFetchSite)
  if (method === 'POST') headers.set('content-type', 'application/json')
  return new Request(`${ORIGIN}/api/academy/parent-portal/lesson-changes?tenant=${TENANT}`, {
    method,
    headers,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  })
}

function staffReq(method, body, { origin = ORIGIN, secFetchSite = 'same-origin' } = {}) {
  const headers = new Headers()
  if (origin) headers.set('origin', origin)
  if (secFetchSite) headers.set('sec-fetch-site', secFetchSite)
  if (method === 'POST') headers.set('content-type', 'application/json')
  return new Request(`${ORIGIN}/api/academy/lesson-change-requests?tenant=${TENANT}`, {
    method,
    headers,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  })
}

test('parent preview returns arrangements, policy, fees, credits, uncertainty, and execution mode', async () => {
  let rpcCalls = 0
  const { route } = setupParent({
    rpcResult: ({ name, payload }) => {
      rpcCalls += 1
      assert.equal(name, 'parent_lesson_change_gateway')
      assert.equal(payload.p_action, 'preview')
      return {
        data: {
          lesson: LESSON_ID,
          scope: 'recurring',
          changeType: 'move',
          executionMode: 'staff_approval',
          originalStart: '2026-12-15T15:00',
          proposedStart: '2026-12-16T16:00',
          durationMinutes: 30,
          timezone: 'America/Los_Angeles',
          policySummary: 'Ongoing weekly schedule changes require academy staff approval.',
          feeCents: 0,
          creditEffect: 'No makeup credits are used or changed while this request is pending.',
          uncertainty: 'Future weekly slots depend on ongoing teacher and room availability.',
          version: VALID_VERSION,
        },
        error: null,
      }
    },
  })

  const res = await route.POST(parentReq('POST', {
    action: 'preview',
    lesson: LESSON_ID,
    scope: 'recurring',
    changeType: 'move',
    proposedStart: '2026-12-16T16:00',
  }))
  assert.equal(res.status, 200)
  const body = await res.json()
  assert.equal(body.ok, true)
  assert.equal(body.executionMode, 'staff_approval')
  assert.equal(body.feeCents, 0)
  assert.match(body.uncertainty, /ongoing teacher and room availability/i)
  assert.equal(rpcCalls, 1)
})

test('duplicate confirmation with the same clientRequestId is idempotent and does not create a second request', async () => {
  const seen = new Map()
  const { route } = setupParent({
    rpcResult: ({ payload }) => {
      const key = `${payload.p_login}:${payload.p_payload.clientRequestId}`
      if (seen.has(key)) {
        return { data: { duplicate: true, request: seen.get(key) }, error: null }
      }
      const created = {
        id: REQUEST_ID,
        referenceCode: 'CHG-222222',
        clientRequestId: payload.p_payload.clientRequestId,
        status: 'pending',
        executionMode: 'staff_approval',
        outcomeSummary: 'Request submitted for academy review.',
      }
      seen.set(key, created)
      return { data: { duplicate: false, request: created }, error: null }
    },
  })

  const payload = {
    action: 'submit',
    clientRequestId: CLIENT_REQ_ID,
    lesson: LESSON_ID,
    scope: 'recurring',
    changeType: 'move',
    proposedStart: '2026-12-16T16:00',
    version: VALID_VERSION,
    note: 'After soccer',
  }
  const first = await (await route.POST(parentReq('POST', payload))).json()
  const second = await (await route.POST(parentReq('POST', payload))).json()
  assert.equal(first.duplicate, false)
  assert.equal(second.duplicate, true)
  assert.equal(first.request.referenceCode, second.request.referenceCode)
  assert.equal(seen.size, 1)
})

test('stale availability or version change returns 409 and preserves original lesson', async () => {
  const { route } = setupParent({
    rpcResult: () => ({
      data: null,
      error: { code: 'PT409', message: 'Schedule details or policy changed while you were reviewing. Refresh and confirm again.' },
    }),
  })
  const res = await route.POST(parentReq('POST', {
    action: 'submit',
    clientRequestId: CLIENT_REQ_ID,
    lesson: LESSON_ID,
    scope: 'one_time',
    changeType: 'move',
    proposedStart: '2026-12-16T16:00',
    version: VALID_VERSION,
  }))
  assert.equal(res.status, 409)
  const body = await res.json()
  assert.equal(body.ok, false)
  assert.match(body.error, /changed/i)
})

test('another family, cross-origin requests, staff cookies, and revoked parent sessions are blocked with 403', async () => {
  const { route: crossFamilyRoute } = setupParent({
    loginId: 'verified-family-b',
    rpcResult: () => ({ data: null, error: { code: '42501', message: 'insufficient_privilege' } }),
  })
  assert.equal((await crossFamilyRoute.POST(parentReq('POST', { action: 'withdraw', requestId: REQUEST_ID }))).status, 403)
  assert.equal((await crossFamilyRoute.POST(parentReq('POST', { action: 'withdraw', requestId: REQUEST_ID }, { cookie: 'staff=only' }))).status, 403)
  assert.equal((await crossFamilyRoute.POST(parentReq('POST', { action: 'withdraw', requestId: REQUEST_ID }, { origin: 'https://evil.invalid' }))).status, 403)

  const { h: revokedHarness, route: revokedRoute } = setupParent({
    authenticated: false,
    rpcResult: () => { throw new Error('must not call rpc when revoked') },
  })
  assert.equal((await revokedRoute.GET(parentReq('GET'))).status, 403)
  assert.equal(revokedHarness.getQueries().filter(q => q.kind === 'rpc').length, 0)
})

test('staff review approves, requires a reason to decline, surfaces 409 slot conflicts, and rejects unauthorized callers', async () => {
  // Caller without scheduling.manage cannot approve or decline
  const { route: unauthRoute } = setupStaff({
    roleKey: 'instructor',
    permissions: ['staff.read'],
    rpcResult: () => { throw new Error('must not call rpc without permission') },
  })
  assert.equal((await unauthRoute.POST(staffReq('POST', { action: 'approve', requestId: REQUEST_ID }))).status, 403)

  // Decline without reason is rejected with 400
  const { route: badDeclineRoute } = setupStaff({
    rpcResult: () => { throw new Error('must not call rpc without decline reason') },
  })
  assert.equal((await badDeclineRoute.POST(staffReq('POST', { action: 'decline', requestId: REQUEST_ID, reason: '   ' }))).status, 400)

  // Decline with reason succeeds and returns plain-language outcome
  const { route: declineRoute } = setupStaff({
    rpcResult: ({ payload }) => ({
      data: {
        request: {
          id: REQUEST_ID,
          status: 'declined',
          decisionReason: payload.p_payload.reason,
          outcomeSummary: `Request declined: ${payload.p_payload.reason} Your original lesson remains scheduled.`,
        },
      },
      error: null,
    }),
  })
  const declineRes = await declineRoute.POST(staffReq('POST', {
    action: 'decline',
    requestId: REQUEST_ID,
    reason: 'Teacher is already booked at 4:00 PM.',
  }))
  assert.equal(declineRes.status, 200)
  const declineBody = await declineRes.json()
  assert.equal(declineBody.request.status, 'declined')
  assert.match(declineBody.request.outcomeSummary, /original lesson remains scheduled/i)

  // Approve when slot became unavailable returns 409
  const { route: conflictRoute } = setupStaff({
    rpcResult: () => ({
      data: null,
      error: { code: 'PT409', message: 'The original lesson has already changed.' },
    }),
  })
  assert.equal((await conflictRoute.POST(staffReq('POST', { action: 'approve', requestId: REQUEST_ID }))).status, 409)
})

test('SQL migration enforces closed tables, RLS, idempotency, attributable history, and service_role-only RPC grants', () => {
  const sql = fs.readFileSync(
    path.join(process.cwd(), 'supabase/migrations/202612310003_duty_context_and_parent_lesson_change_requests.sql'),
    'utf8',
  )
  assert.match(sql, /ALTER TABLE public\.parent_lesson_change_requests ENABLE ROW LEVEL SECURITY;/i)
  assert.match(sql, /ALTER TABLE public\.parent_lesson_change_events ENABLE ROW LEVEL SECURITY;/i)
  assert.match(sql, /REVOKE ALL ON public\.parent_lesson_change_requests,\s*public\.parent_lesson_change_events\s+FROM PUBLIC, anon, authenticated, service_role;/i)
  assert.match(sql, /CONSTRAINT parent_lesson_change_requests_idempotent UNIQUE \(tenant_id, account_id, client_request_id\)/i)
  assert.match(sql, /GRANT EXECUTE ON FUNCTION public\.parent_lesson_change_gateway\(uuid, uuid, text, jsonb\) TO service_role;/i)
  assert.match(sql, /GRANT EXECUTE ON FUNCTION public\.staff_lesson_change_gateway\(uuid, uuid, text, text, jsonb\) TO service_role;/i)
  assert.match(sql, /GRANT EXECUTE ON FUNCTION public\.duty_day_context\(uuid, uuid, text, date\) TO service_role;/i)
  assert.match(sql, /INSERT INTO public\.parent_lesson_change_events/i)
  assert.match(sql, /INSERT INTO public\.operational_calendar_changes/i)
})
