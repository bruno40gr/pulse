/* eslint-disable @typescript-eslint/no-require-imports -- Node's built-in test runner executes CommonJS tests directly. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { createHarness, HEAD, DEMO } = require('./synthetic-harness.cjs')

const harness = createHarness()
const evaluator = harness.load('lib/scheduling-financial-consequences.ts')

const { evaluateSchedulingConsequences, formatCentsUsd } = evaluator

const HEADLINER_POLICY = {
  policySource: 'policy',
  noticeHours: 24,
  timelyLessonOutcome: 'issue a makeup',
  lateLessonOutcome: 'no makeup',
  expiryMonths: 6,
  monetaryCreditPolicy: 'lesson_makeup_only',
  bookingCancellation: {
    noticeHours: 24,
    timelyAction: 'waive',
    lateAction: 'retain',
    paidAction: 'refund',
  },
}

const MONETARY_CREDIT_POLICY = {
  ...HEADLINER_POLICY,
  monetaryCreditPolicy: 'allow_monetary_credit',
  bookingCancellation: {
    noticeHours: 24,
    timelyAction: 'waive',
    lateAction: 'retain',
    paidAction: 'credit',
  },
}

const BASE_VERSIONS = {
  calendarRevision: 4,
  settingsRevision: 12,
  invoiceUpdatedAt: '2026-12-30T10:00:00Z',
}

// ---------------------------------------------------------------------------
// 1. One-time and recurring rescheduling
// ---------------------------------------------------------------------------
test('one-time reschedule keeps tuition and makeup credits unchanged', () => {
  const result = evaluateSchedulingConsequences({
    kind: 'reschedule_one_time',
    initiator: 'family',
    scope: 'occurrence',
    policy: HEADLINER_POLICY,
    billingBasis: 'Fixed amount',
    hoursAhead: 48,
    current: { occurrenceId: 'occ-1', seriesId: 'ser-1', durationMinutes: 30 },
    proposed: { durationMinutes: 30 },
    invoice: { id: 'inv-1', cents: 18000, credit: 0, paid: 0, draft: false },
    credits: { availableCount: 1, bookedCount: 0 },
    stateVersions: BASE_VERSIONS,
  })
  assert.equal(result.canConfirm, true)
  assert.equal(result.requiresReview, false)
  assert.equal(result.makeup.action, 'preserve')
  assert.equal(result.makeup.delta, 0)
  assert.equal(result.financial.adjustmentKind, 'none')
  assert.equal(result.financial.balanceDeltaCents, 0)
  assert.equal(result.financial.outstandingAfterCents, 18000)
  assert.match(result.fingerprint, /^[a-f0-9]{64}$/)
})

test('rescheduling a booked makeup preserves the single makeup credit without minting another', () => {
  const result = evaluateSchedulingConsequences({
    kind: 'reschedule_one_time',
    initiator: 'family',
    scope: 'occurrence',
    policy: HEADLINER_POLICY,
    billingBasis: 'Fixed amount',
    hoursAhead: 36,
    current: { occurrenceId: 'occ-m1', durationMinutes: 30, isBookedMakeup: true },
    proposed: { durationMinutes: 30 },
    invoice: null,
    credits: { id: 'cr-1', status: 'booked', availableCount: 0, bookedCount: 1 },
    stateVersions: BASE_VERSIONS,
  })
  assert.equal(result.canConfirm, true)
  assert.equal(result.makeup.action, 'preserve')
  assert.equal(result.makeup.delta, 0)
  assert.equal(result.makeup.bookedAfter, 1)
  assert.match(result.makeup.summary, /without minting a second credit/i)
})

test('recurring reschedule on per-scheduled-lesson plan adds supplemental charge when billable lessons increase', () => {
  const result = evaluateSchedulingConsequences({
    kind: 'reschedule_recurring',
    initiator: 'family',
    scope: 'series_from_date',
    policy: HEADLINER_POLICY,
    billingBasis: 'Per scheduled lesson',
    hoursAhead: 96,
    current: { seriesId: 'ser-2', durationMinutes: 30, perLessonCents: 4500 },
    proposed: { durationMinutes: 30, billableLessonDelta: 1 },
    invoice: { id: 'inv-2', cents: 18000, credit: 0, paid: 0, draft: false },
    credits: { availableCount: 0, bookedCount: 0 },
    stateVersions: BASE_VERSIONS,
  })
  assert.equal(result.canConfirm, true)
  assert.equal(result.financial.adjustmentKind, 'supplemental_charge')
  assert.equal(result.financial.additionalChargeCents, 4500)
  assert.equal(result.financial.balanceDeltaCents, 4500)
  assert.equal(result.financial.outstandingAfterCents, 22500)
})

test('recurring reschedule on per-scheduled-lesson plan reduces invoice and flags paid overage for manual refund under Headliner policy', () => {
  const result = evaluateSchedulingConsequences({
    kind: 'reschedule_recurring',
    initiator: 'family',
    scope: 'series_from_date',
    policy: HEADLINER_POLICY,
    billingBasis: 'Per scheduled lesson',
    hoursAhead: 96,
    current: { seriesId: 'ser-2', durationMinutes: 30, perLessonCents: 5000 },
    proposed: { durationMinutes: 30, billableLessonDelta: -1 },
    invoice: { id: 'inv-3', cents: 20000, credit: 0, paid: 18000, draft: false },
    credits: { availableCount: 0, bookedCount: 0 },
    stateVersions: BASE_VERSIONS,
  })
  assert.equal(result.financial.adjustmentKind, 'refund_review')
  assert.equal(result.financial.waiveCents, 2000)
  assert.equal(result.financial.refundReviewCents, 3000)
  assert.equal(result.financial.accountCreditCents, 0)
  assert.equal(result.financial.outstandingAfterCents, 0)
  assert.equal(result.requiresReview, true)
})

// ---------------------------------------------------------------------------
// 2. Early and late cancellations (family)
// ---------------------------------------------------------------------------
test('early family cancellation issues 1 makeup credit and leaves tuition invoice unchanged', () => {
  const result = evaluateSchedulingConsequences({
    kind: 'cancel_lesson',
    initiator: 'family',
    scope: 'occurrence',
    policy: HEADLINER_POLICY,
    billingBasis: 'Fixed amount',
    hoursAhead: 30,
    current: { occurrenceId: 'occ-2', durationMinutes: 30 },
    invoice: { id: 'inv-4', cents: 18000, credit: 0, paid: 0, draft: false },
    credits: { availableCount: 1, bookedCount: 0 },
    stateVersions: BASE_VERSIONS,
  })
  assert.equal(result.canConfirm, true)
  assert.equal(result.makeup.action, 'issue')
  assert.equal(result.makeup.delta, 1)
  assert.equal(result.makeup.timely, true)
  assert.equal(result.makeup.availableAfter, 2)
  assert.equal(result.financial.adjustmentKind, 'none')
  assert.equal(result.financial.balanceDeltaCents, 0)
})

test('late family cancellation issues 0 makeup credits and keeps tuition payable', () => {
  const result = evaluateSchedulingConsequences({
    kind: 'cancel_lesson',
    initiator: 'family',
    scope: 'occurrence',
    policy: HEADLINER_POLICY,
    billingBasis: 'Fixed amount',
    hoursAhead: 6,
    current: { occurrenceId: 'occ-3', durationMinutes: 30 },
    invoice: { id: 'inv-4', cents: 18000, credit: 0, paid: 0, draft: false },
    credits: { availableCount: 1, bookedCount: 0 },
    stateVersions: BASE_VERSIONS,
  })
  assert.equal(result.canConfirm, true)
  assert.equal(result.makeup.action, 'none')
  assert.equal(result.makeup.delta, 0)
  assert.equal(result.makeup.timely, false)
  assert.equal(result.financial.balanceDeltaCents, 0)
  assert.equal(result.financial.outstandingAfterCents, 18000)
})

test('late family cancellation of a booked makeup forfeits the makeup credit', () => {
  const result = evaluateSchedulingConsequences({
    kind: 'cancel_lesson',
    initiator: 'family',
    scope: 'occurrence',
    policy: HEADLINER_POLICY,
    billingBasis: 'Fixed amount',
    hoursAhead: 4,
    current: { occurrenceId: 'occ-m2', durationMinutes: 30, isBookedMakeup: true },
    credits: { id: 'cr-2', status: 'booked', expiresAt: '2027-06-01T00:00:00Z', availableCount: 0, bookedCount: 1 },
    stateVersions: BASE_VERSIONS,
  })
  assert.equal(result.makeup.action, 'forfeit')
  assert.equal(result.makeup.delta, 0)
  assert.equal(result.makeup.bookedAfter, 0)
})

test('timely family cancellation of an already-expired booked makeup marks return_expired', () => {
  const result = evaluateSchedulingConsequences({
    kind: 'cancel_lesson',
    initiator: 'family',
    scope: 'occurrence',
    policy: HEADLINER_POLICY,
    billingBasis: 'Fixed amount',
    hoursAhead: 48,
    current: { occurrenceId: 'occ-m3', durationMinutes: 30, isBookedMakeup: true },
    credits: { id: 'cr-3', status: 'booked', expiresAt: '2025-01-01T00:00:00Z', availableCount: 0, bookedCount: 1 },
    stateVersions: BASE_VERSIONS,
  })
  assert.equal(result.makeup.action, 'return_expired')
  assert.equal(result.makeup.delta, 0)
  assert.equal(result.makeup.availableAfter, 0)
})

// ---------------------------------------------------------------------------
// 3. Teacher and school cancellations
// ---------------------------------------------------------------------------
test('teacher cancellation at 2 hours notice still protects family with 1 makeup credit', () => {
  const result = evaluateSchedulingConsequences({
    kind: 'cancel_lesson',
    initiator: 'teacher',
    scope: 'occurrence',
    policy: HEADLINER_POLICY,
    billingBasis: 'Fixed amount',
    hoursAhead: 2,
    current: { occurrenceId: 'occ-4', durationMinutes: 30 },
    invoice: { id: 'inv-4', cents: 18000, credit: 0, paid: 0, draft: false },
    credits: { availableCount: 0, bookedCount: 0 },
    stateVersions: BASE_VERSIONS,
  })
  assert.equal(result.canConfirm, true)
  assert.equal(result.makeup.action, 'issue')
  assert.equal(result.makeup.delta, 1)
  assert.equal(result.makeup.availableAfter, 1)
  assert.equal(result.financial.balanceDeltaCents, 0)
})

test('school cancellation on per-lesson plan with monetary credits allowed posts invoice credit/account credit', () => {
  const result = evaluateSchedulingConsequences({
    kind: 'cancel_lesson',
    initiator: 'school',
    scope: 'occurrence',
    policy: MONETARY_CREDIT_POLICY,
    billingBasis: 'Per scheduled lesson',
    hoursAhead: 1,
    current: { occurrenceId: 'occ-5', durationMinutes: 30, perLessonCents: 4500 },
    invoice: { id: 'inv-5', cents: 18000, credit: 0, paid: 16000, draft: false },
    credits: { availableCount: 0, bookedCount: 0 },
    stateVersions: BASE_VERSIONS,
  })
  assert.equal(result.makeup.action, 'none')
  assert.equal(result.financial.adjustmentKind, 'account_credit')
  assert.equal(result.financial.waiveCents, 2000)
  assert.equal(result.financial.accountCreditCents, 2500)
  assert.equal(result.financial.outstandingAfterCents, 0)
})

test('school cancellation of partially paid one-off booking waives unpaid balance and flags paid amount for external refund review', () => {
  const result = evaluateSchedulingConsequences({
    kind: 'cancel_booking',
    initiator: 'school',
    scope: 'booking',
    policy: HEADLINER_POLICY,
    billingBasis: 'One-off booking',
    hoursAhead: 1,
    current: { bookingId: 'bk-1', durationMinutes: 60 },
    invoice: { id: 'inv-6', cents: 8000, credit: 0, paid: 3000, draft: false },
    credits: { availableCount: 0, bookedCount: 0 },
    stateVersions: BASE_VERSIONS,
  })
  assert.equal(result.makeup.action, 'none')
  assert.equal(result.financial.adjustmentKind, 'refund_review')
  assert.equal(result.financial.waiveCents, 5000)
  assert.equal(result.financial.refundReviewCents, 3000)
  assert.equal(result.financial.outstandingAfterCents, 0)
  assert.equal(result.requiresReview, true)
})

test('one-off booking cancellation with prior manual return escalates to staff_review', () => {
  const result = evaluateSchedulingConsequences({
    kind: 'cancel_booking',
    initiator: 'family',
    scope: 'booking',
    policy: HEADLINER_POLICY,
    billingBasis: 'One-off booking',
    hoursAhead: 72,
    current: { bookingId: 'bk-2', durationMinutes: 60 },
    invoice: { id: 'inv-7', cents: 8000, credit: 0, paid: 8000, draft: false, hasPriorReturns: true },
    credits: { availableCount: 0, bookedCount: 0 },
    stateVersions: BASE_VERSIONS,
  })
  assert.equal(result.financial.adjustmentKind, 'staff_review')
  assert.equal(result.requiresReview, true)
  assert.equal(result.financial.waiveCents, 0)
})

// ---------------------------------------------------------------------------
// 4. Missed lessons and makeup credits
// ---------------------------------------------------------------------------
test('missed lesson: timely Excused absence issues credit, No-show does not, booked makeup consumes credit', () => {
  const excusedTimely = evaluateSchedulingConsequences({
    kind: 'missed_lesson',
    initiator: 'family',
    scope: 'occurrence',
    policy: HEADLINER_POLICY,
    billingBasis: 'Fixed amount',
    hoursAhead: 30,
    current: { occurrenceId: 'occ-6', durationMinutes: 30, attendanceStatus: 'Excused absence' },
    invoice: { id: 'inv-8', cents: 18000, credit: 0, paid: 18000, draft: false },
    credits: { availableCount: 0, bookedCount: 0 },
    stateVersions: BASE_VERSIONS,
  })
  assert.equal(excusedTimely.makeup.action, 'issue')
  assert.equal(excusedTimely.makeup.delta, 1)

  const noShow = evaluateSchedulingConsequences({
    kind: 'missed_lesson',
    initiator: 'family',
    scope: 'occurrence',
    policy: HEADLINER_POLICY,
    billingBasis: 'Fixed amount',
    hoursAhead: -1,
    current: { occurrenceId: 'occ-7', durationMinutes: 30, attendanceStatus: 'No-show' },
    credits: { availableCount: 0, bookedCount: 0 },
    stateVersions: BASE_VERSIONS,
  })
  assert.equal(noShow.makeup.action, 'none')
  assert.equal(noShow.makeup.delta, 0)

  const missedMakeup = evaluateSchedulingConsequences({
    kind: 'missed_lesson',
    initiator: 'family',
    scope: 'occurrence',
    policy: HEADLINER_POLICY,
    billingBasis: 'Fixed amount',
    hoursAhead: -1,
    current: { occurrenceId: 'occ-m4', durationMinutes: 30, isBookedMakeup: true, attendanceStatus: 'No-show' },
    credits: { id: 'cr-4', status: 'booked', availableCount: 0, bookedCount: 1 },
    stateVersions: BASE_VERSIONS,
  })
  assert.equal(missedMakeup.makeup.action, 'consume')
  assert.equal(missedMakeup.makeup.delta, 0)
  assert.equal(missedMakeup.makeup.bookedAfter, 0)
})

// ---------------------------------------------------------------------------
// 5. Duration, service, level, and pricing changes
// ---------------------------------------------------------------------------
test('recurring duration upgrade is treated as subscription migration with prorated supplemental charge', () => {
  const result = evaluateSchedulingConsequences({
    kind: 'change_terms',
    initiator: 'family',
    scope: 'series_from_date',
    policy: HEADLINER_POLICY,
    billingBasis: 'Fixed amount',
    hoursAhead: 72,
    current: { seriesId: 'ser-3', durationMinutes: 30, rateCents: 18000 },
    proposed: { durationMinutes: 60, rateCents: 34000, affectedLessonsInPeriod: 2, totalLessonsInPeriod: 4 },
    invoice: { id: 'inv-9', cents: 18000, credit: 0, paid: 0, draft: false },
    credits: { availableCount: 2, bookedCount: 0 },
    stateVersions: BASE_VERSIONS,
  })
  assert.equal(result.canConfirm, true)
  assert.equal(result.financial.subscriptionMigration, true)
  assert.equal(result.financial.adjustmentKind, 'supplemental_charge')
  assert.equal(result.financial.additionalChargeCents, 8000)
  assert.equal(result.financial.outstandingAfterCents, 26000)
  assert.equal(result.makeup.action, 'preserve')
  assert.equal(result.makeup.availableAfter, 2)
})

test('unverified duration or service pricing blocks confirmation with canConfirm = false', () => {
  const result = evaluateSchedulingConsequences({
    kind: 'change_terms',
    initiator: 'staff',
    scope: 'series_from_date',
    policy: HEADLINER_POLICY,
    billingBasis: 'Fixed amount',
    hoursAhead: 72,
    current: { seriesId: 'ser-4', durationMinutes: 30, rateCents: 18000 },
    proposed: { durationMinutes: 45, rateCents: null },
    credits: { availableCount: 0, bookedCount: 0 },
    stateVersions: BASE_VERSIONS,
  })
  assert.equal(result.canConfirm, false)
  assert.equal(result.requiresReview, true)
  assert.equal(result.financial.adjustmentKind, 'staff_review')
})

test('reschedule with duration change automatically escalates to change_terms pricing rules', () => {
  const result = evaluateSchedulingConsequences({
    kind: 'reschedule_one_time',
    initiator: 'family',
    scope: 'occurrence',
    policy: HEADLINER_POLICY,
    billingBasis: 'Per scheduled lesson',
    hoursAhead: 48,
    current: { occurrenceId: 'occ-8', durationMinutes: 30, rateCents: 5000 },
    proposed: { durationMinutes: 60, rateCents: 9000, affectedLessonsInPeriod: 1 },
    invoice: { id: 'inv-10', cents: 20000, credit: 0, paid: 0, draft: false },
    credits: { availableCount: 0, bookedCount: 0 },
    stateVersions: BASE_VERSIONS,
  })
  assert.equal(result.kind, 'change_terms')
  assert.equal(result.financial.additionalChargeCents, 4000)
  assert.equal(result.financial.outstandingAfterCents, 24000)
})

// ---------------------------------------------------------------------------
// 6. Reversals and fingerprint determinism
// ---------------------------------------------------------------------------
test('reversal voids unbooked credit and posts offsetting balance adjustment', () => {
  const result = evaluateSchedulingConsequences({
    kind: 'reversal',
    initiator: 'staff',
    scope: 'reversal',
    policy: HEADLINER_POLICY,
    billingBasis: 'Fixed amount',
    hoursAhead: null,
    current: { occurrenceId: 'occ-9', durationMinutes: 30 },
    invoice: { id: 'inv-11', cents: 22000, credit: 0, paid: 0, draft: false },
    credits: { availableCount: 2, bookedCount: 0 },
    reversal: {
      priorProposalId: 'prop-1',
      priorAdjustmentCents: 4000,
      priorAccountCreditCents: 0,
      priorRefundReviewCents: 0,
      priorCreditId: 'cr-9',
      priorCreditStatus: 'available',
    },
    stateVersions: BASE_VERSIONS,
  })
  assert.equal(result.canConfirm, true)
  assert.equal(result.makeup.action, 'void_on_reversal')
  assert.equal(result.makeup.delta, -1)
  assert.equal(result.makeup.availableAfter, 1)
  assert.equal(result.financial.adjustmentKind, 'reversal')
  assert.equal(result.financial.balanceDeltaCents, -4000)
  assert.equal(result.financial.outstandingAfterCents, 18000)
})

test('reversal is blocked when credit is already booked, series superseded, or manual return recorded', () => {
  const blockedBooked = evaluateSchedulingConsequences({
    kind: 'reversal',
    initiator: 'staff',
    scope: 'reversal',
    policy: HEADLINER_POLICY,
    billingBasis: 'Fixed amount',
    hoursAhead: null,
    current: { occurrenceId: 'occ-9', durationMinutes: 30 },
    credits: { availableCount: 0, bookedCount: 1 },
    reversal: {
      priorProposalId: 'prop-1',
      priorAdjustmentCents: 0,
      priorAccountCreditCents: 0,
      priorRefundReviewCents: 0,
      priorCreditId: 'cr-9',
      priorCreditStatus: 'booked',
    },
    stateVersions: BASE_VERSIONS,
  })
  assert.equal(blockedBooked.canConfirm, false)
  assert.match(blockedBooked.reviewReasons.join(' '), /already booked/i)

  const blockedSuperseded = evaluateSchedulingConsequences({
    kind: 'reversal',
    initiator: 'staff',
    scope: 'reversal',
    policy: HEADLINER_POLICY,
    billingBasis: 'Fixed amount',
    hoursAhead: null,
    current: { occurrenceId: 'occ-9', durationMinutes: 30 },
    credits: { availableCount: 0, bookedCount: 0 },
    reversal: {
      priorProposalId: 'prop-1',
      priorAdjustmentCents: 0,
      priorAccountCreditCents: 0,
      priorRefundReviewCents: 0,
      priorSeriesSuperseded: true,
      priorManualReturnRecorded: true,
    },
    stateVersions: BASE_VERSIONS,
  })
  assert.equal(blockedSuperseded.canConfirm, false)
  assert.equal(blockedSuperseded.reviewReasons.length, 2)
})

test('fingerprint changes deterministically whenever calendar revision or invoice state shifts', () => {
  const baseInput = {
    kind: 'cancel_lesson',
    initiator: 'family',
    scope: 'occurrence',
    policy: HEADLINER_POLICY,
    billingBasis: 'Fixed amount',
    hoursAhead: 48,
    current: { occurrenceId: 'occ-10', durationMinutes: 30 },
    invoice: { id: 'inv-12', cents: 18000, credit: 0, paid: 0, draft: false },
    credits: { availableCount: 0, bookedCount: 0 },
    stateVersions: BASE_VERSIONS,
  }
  const a = evaluateSchedulingConsequences(baseInput)
  const b = evaluateSchedulingConsequences(baseInput)
  const c = evaluateSchedulingConsequences({
    ...baseInput,
    stateVersions: { ...BASE_VERSIONS, calendarRevision: 5 },
  })
  const d = evaluateSchedulingConsequences({
    ...baseInput,
    invoice: { id: 'inv-12', cents: 18000, credit: 0, paid: 5000, draft: false },
  })
  assert.notEqual(a.fingerprint, evaluateSchedulingConsequences({ ...baseInput, current: { ...baseInput.current, occurrenceId: 'other' } }).fingerprint)
  assert.equal(a.fingerprint, b.fingerprint)
  assert.notEqual(a.fingerprint, c.fingerprint)
  assert.notEqual(a.fingerprint, d.fingerprint)
  assert.equal(formatCentsUsd(-4500), '-$45.00')
})

// ---------------------------------------------------------------------------
// 7. Route security & HTTP contract tests (synthetic harness)
// ---------------------------------------------------------------------------
const OWNER_USER = { id: '00000000-0000-0000-0000-000000000101', email: 'owner@headliner.test' }
const INSTRUCTOR_USER = { id: '00000000-0000-0000-0000-000000000102', email: 'teacher@headliner.test' }
const ACCOUNT_ID = '00000000-0000-0000-0000-000000000201'
const PROPOSAL_ID = '00000000-0000-0000-0000-000000000301'
const REQUEST_ID = '00000000-0000-0000-0000-000000000401'
const FINGERPRINT = 'a'.repeat(64)

function staffFixtures(roleKey = 'owner', user = OWNER_USER) {
  const roleId = roleKey === 'owner' ? 'role-owner' : 'role-instructor'
  const membershipId = roleKey === 'owner'
    ? '00000000-0000-0000-0000-000000000501'
    : '00000000-0000-0000-0000-000000000502'
  return {
    tenants: [
      { id: HEAD, slug: 'headliner', name: 'Headliner', is_demo: false },
      { id: DEMO, slug: 'demo', name: 'Demo', is_demo: true },
    ],
    roles: [{ id: roleId, tenant_id: HEAD, key: roleKey }],
    role_permissions: [],
    permissions: [],
    tenant_memberships: [{ id: membershipId, tenant_id: HEAD, role_id: roleId, status: 'active', legacy_access_enabled: false }],
    membership_login_links: [{ tenant_id: HEAD, membership_id: membershipId, auth_user_id: user.id, revoked_at: null }],
  }
}

function makeRequest(body, opts = {}) {
  const url = opts.url || `https://app.headlinerma.com/api/academy/operational-calendar/consequences?tenant=${HEAD}`
  return new Request(url, {
    method: 'POST',
    headers: {
      'content-type': opts.contentType ?? 'application/json',
      origin: opts.origin ?? 'https://app.headlinerma.com',
      ...(opts.secFetchSite ? { 'sec-fetch-site': opts.secFetchSite } : {}),
    },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  })
}

test('consequences route enforces owner/admin auth, feature flag, same-origin, and JSON content-type', async () => {
  const flagOn = createHarness()
  flagOn.setScenario({ env: { ENABLE_OPERATIONAL_CALENDAR_CORRECTIONS: 'true', ENABLE_SCHEDULING_FINANCIAL_CONSEQUENCES: 'true' } })
  const onRoute = flagOn.load('app/api/academy/operational-calendar/consequences/route.ts')

  // Instructor blocked
  flagOn.setScenario({ authUser: INSTRUCTOR_USER, fixtures: staffFixtures('instructor', INSTRUCTOR_USER) })
  const denied = await onRoute.POST(makeRequest({ action: 'reconcile', accountId: ACCOUNT_ID }))
  assert.equal(denied.status, 403)

  flagOn.setScenario({ authUser: OWNER_USER, fixtures: staffFixtures('admin', OWNER_USER) })
  const noPermission = await onRoute.POST(makeRequest({ action: 'reconcile', accountId: ACCOUNT_ID }))
  assert.equal(noPermission.status, 403)
  assert.match((await noPermission.json()).error, /correction permission/i)

  // Cross-origin blocked
  flagOn.setScenario({ authUser: OWNER_USER, fixtures: staffFixtures('owner', OWNER_USER) })
  const crossOrigin = await onRoute.POST(makeRequest({ action: 'reconcile', accountId: ACCOUNT_ID }, { origin: 'https://evil.example' }))
  assert.equal(crossOrigin.status, 403)

  // Non-JSON blocked
  const nonJson = await onRoute.POST(makeRequest('hello', { contentType: 'text/plain' }))
  assert.equal(nonJson.status, 415)

  // Flag off returns 404
  const flagOff = createHarness()
  flagOff.setScenario({ env: { ENABLE_OPERATIONAL_CALENDAR_CORRECTIONS: 'false' }, authUser: OWNER_USER, fixtures: staffFixtures('owner', OWNER_USER) })
  const offRoute = flagOff.load('app/api/academy/operational-calendar/consequences/route.ts')
  const disabled = await offRoute.POST(makeRequest({ action: 'reconcile', accountId: ACCOUNT_ID }))
  assert.equal(disabled.status, 404)
})

test('consequences route handles preview, commit, duplicate, stale 409, reverse, and reconcile', async () => {
  const h = createHarness()
  h.setScenario({ env: { ENABLE_OPERATIONAL_CALENDAR_CORRECTIONS: 'true', ENABLE_SCHEDULING_FINANCIAL_CONSEQUENCES: 'true' } })
  const activeRoute = h.load('app/api/academy/operational-calendar/consequences/route.ts')

  h.setScenario({
    authUser: OWNER_USER,
    fixtures: staffFixtures('owner', OWNER_USER),
    rpcResults: {
      preview_scheduling_financial_consequences: { proposalId: PROPOSAL_ID, fingerprint: FINGERPRINT, canConfirm: true },
      commit_scheduling_financial_consequences: { duplicate: false, proposalId: PROPOSAL_ID, chosenAction: 'confirmed' },
      reverse_scheduling_financial_consequences: { duplicate: false, reversedProposalId: PROPOSAL_ID },
      reconcile_scheduling_financial_state: { consistent: true, outstandingCents: 18000, availableMakeupCredits: 1, discrepancies: [] },
    },
  })

  for (const initiator of [undefined, 'staff']) {
    const ambiguous = await activeRoute.POST(makeRequest({
      action: 'preview',
      proposal: { kind: 'cancel_lesson', initiator, scope: 'occurrence', accountId: ACCOUNT_ID },
    }))
    assert.equal(ambiguous.status, 400)
  }
  const roster = { kind: 'cancel_lesson', initiator: 'teacher', scope: 'occurrence',
    studentPersonId: ACCOUNT_ID, seriesId: PROPOSAL_ID, occurrenceId: REQUEST_ID, enrollmentId: OWNER_USER.id }
  assert.equal((await activeRoute.POST(makeRequest({ action: 'preview', proposal: roster }))).status, 200)
  assert.equal((await activeRoute.POST(makeRequest({ action: 'preview', proposal: { ...roster, accountId: ACCOUNT_ID } }))).status, 400)
  const previewRes = await activeRoute.POST(makeRequest({
    action: 'preview',
    proposal: { kind: 'cancel_lesson', initiator: 'teacher', scope: 'occurrence', accountId: ACCOUNT_ID },
  }))
  assert.equal(previewRes.status, 200)
  const previewBody = await previewRes.json()
  assert.equal(previewBody.preview.proposalId, PROPOSAL_ID)

  const commitRes = await activeRoute.POST(makeRequest({
    action: 'commit',
    requestId: REQUEST_ID,
    proposalId: PROPOSAL_ID,
    fingerprint: FINGERPRINT,
    decision: 'confirmed',
  }))
  assert.equal(commitRes.status, 200)
  const commitBody = await commitRes.json()
  assert.equal(commitBody.result.chosenAction, 'confirmed')

  const reverseRes = await activeRoute.POST(makeRequest({
    action: 'reverse',
    requestId: REQUEST_ID,
    proposalId: PROPOSAL_ID,
    reason: 'Teacher became available',
  }))
  assert.equal(reverseRes.status, 200)

  const reconcileRes = await activeRoute.POST(makeRequest({ action: 'reconcile', accountId: ACCOUNT_ID }))
  assert.equal(reconcileRes.status, 200)
  const reconcileBody = await reconcileRes.json()
  assert.equal(reconcileBody.reconciliation.consistent, true)

  // Stale fingerprint maps PT409 -> HTTP 409
  h.setScenario({
    authUser: OWNER_USER,
    fixtures: staffFixtures('owner', OWNER_USER),
    rpcErrors: {
      commit_scheduling_financial_consequences: { code: 'PT409', message: 'Consequence preview changed; review again' },
    },
  })
  const staleRes = await activeRoute.POST(makeRequest({
    action: 'commit',
    requestId: REQUEST_ID,
    proposalId: PROPOSAL_ID,
    fingerprint: FINGERPRINT,
    decision: 'confirmed',
  }))
  assert.equal(staleRes.status, 409)

  // Invalid fingerprint rejected with 400 before RPC
  const badFp = await activeRoute.POST(makeRequest({
    action: 'commit',
    requestId: REQUEST_ID,
    proposalId: PROPOSAL_ID,
    fingerprint: 'not-a-sha256',
  }))
  assert.equal(badFp.status, 400)
})

// ---------------------------------------------------------------------------
// 8. Source contract checks (UI bundle safety & pre-confirmation wiring)
// ---------------------------------------------------------------------------
test('SchedulingConsequenceModal stays browser-safe and SchoolWeekCalendar previews before confirming', () => {
  const modalSrc = fs.readFileSync(path.join(__dirname, '../../components/calendar/SchedulingConsequenceModal.tsx'), 'utf8')
  assert.doesNotMatch(modalSrc, /node:crypto/)
  assert.match(modalSrc, /import type \{ SchedulingConsequencePreview \}/)

  const calSrc = fs.readFileSync(path.join(__dirname, '../../app/dashboard/calendar/SchoolWeekCalendar.tsx'), 'utf8')
  assert.match(calSrc, /SchedulingConsequenceModal/)
  assert.match(calSrc, /\/api\/academy\/operational-calendar\/consequences/)
  assert.match(calSrc, /decision: 'declined'/)
  assert.match(calSrc, /decision: 'confirmed'/)
})

test('calendar corrections alone do not activate financial writes', async () => {
  const h = createHarness()
  h.setScenario({ env: { ENABLE_OPERATIONAL_CALENDAR_CORRECTIONS: 'true', ENABLE_SCHEDULING_FINANCIAL_CONSEQUENCES: 'false' },
    authUser: OWNER_USER, fixtures: staffFixtures('owner', OWNER_USER) })
  const route = h.load('app/api/academy/operational-calendar/consequences/route.ts')
  assert.equal((await route.POST(makeRequest({ action: 'reconcile', accountId: ACCOUNT_ID }))).status, 404)
})

test('staff must explicitly decide and cannot set the notice interval', async () => {
  const h = createHarness()
  h.setScenario({ env: { ENABLE_OPERATIONAL_CALENDAR_CORRECTIONS: 'true', ENABLE_SCHEDULING_FINANCIAL_CONSEQUENCES: 'true' },
    authUser: OWNER_USER, fixtures: staffFixtures('owner', OWNER_USER),
    rpcResults: { commit_scheduling_financial_consequences: {}, preview_scheduling_financial_consequences: {} } })
  const route = h.load('app/api/academy/operational-calendar/consequences/route.ts')
  for (const decision of [undefined, 'confirm', null]) {
    const request = { action: 'commit', requestId: REQUEST_ID, proposalId: PROPOSAL_ID, fingerprint: FINGERPRINT, decision }
    assert.equal((await route.POST(makeRequest(request))).status, 400)
  }
  const proposal = { kind: 'cancel_lesson', accountId: ACCOUNT_ID, hoursAhead: 72 }
  assert.equal((await route.POST(makeRequest({ action: 'preview', proposal }))).status, 400)
})

test('a failed review cannot silently switch to calendar-only changes', () => {
  const source = fs.readFileSync(path.join(__dirname, '../../app/dashboard/calendar/SchoolWeekCalendar.tsx'), 'utf8')
  assert.doesNotMatch(source, /fallbackConsequencePreview/)
  assert.doesNotMatch(source.slice(source.indexOf('await postConsequence(')), /await postCorrection\(/)
})

test('financial pilot is scoped to the authorized Headliner calendar, including legacy writes', async () => {
  const other = '00000000-0000-0000-0000-000000000099'
  for (const [tenant, enabled, pilot] of [[HEAD, true, true], [other, true, false], [HEAD, false, false]]) {
    const h = createHarness()
    const fixtures = JSON.parse(JSON.stringify(staffFixtures('owner', OWNER_USER)).replaceAll(HEAD, tenant))
    fixtures.tenants[0].slug = tenant === HEAD ? 'headliner' : 'other'
    h.setScenario({
      authUser: OWNER_USER, fixtures,
      env: { ENABLE_OPERATIONAL_CALENDAR_CORRECTIONS: 'true', ENABLE_SCHEDULING_FINANCIAL_CONSEQUENCES: String(enabled) },
      rpcResults: { operational_calendar_gateway: { fingerprint: FINGERPRINT }, cancel_lesson_with_credit: { ok: true },
        read_school_calendar_occurrences: [], reconcile_scheduling_financial_state: { consistent: true } },
    })
    const root = 'https://app.headlinerma.com/api/academy/operational-calendar'
    const read = h.load('app/api/academy/operational-calendar/route.ts')
    const response = await read.GET(new Request(root + '?tenant=' + tenant))
    assert.equal(response.status, 200)
    assert.equal((await response.json()).financialReview === true, pilot)
    const legacy = h.load('app/api/academy/operational-calendar/corrections/route.ts')
    const financial = h.load('app/api/academy/operational-calendar/consequences/route.ts')
    const url = root + '/corrections?tenant=' + tenant
    const body = { series_id: PROPOSAL_ID, revision: 1, reason: 'Fictional move', scope: 'occurrence', patch: { status: 'confirmed' } }
    assert.equal((await legacy.POST(makeRequest({ ...body, action: 'preview' }, { url }))).status, 200)
    for (const action of ['apply', 'cancel']) {
      const patch = { status: action === 'apply' ? 'confirmed' : 'cancelled' }
      const before = h.getQueries().filter(q => q.operation === 'rpc').length
      const result = await legacy.POST(makeRequest({ ...body, action, patch, preview_fingerprint: FINGERPRINT }, { url }))
      assert.equal(result.status, pilot ? 409 : 200)
      assert.equal(h.getQueries().filter(q => q.operation === 'rpc').length - before, pilot ? 0 : 1)
    }
    const reconcile = await financial.POST(makeRequest({ action: 'reconcile', accountId: ACCOUNT_ID },
      { url: root + '/consequences?tenant=' + tenant }))
    assert.equal(reconcile.status, pilot ? 200 : 404)
  }
})

test('one-time staff substitute reaches review and unexpected refusals cannot authorize a move', async () => {
  const h = createHarness()
  const scenario = { env: { ENABLE_OPERATIONAL_CALENDAR_CORRECTIONS: 'true', ENABLE_SCHEDULING_FINANCIAL_CONSEQUENCES: 'true' },
    authUser: OWNER_USER, fixtures: staffFixtures('owner', OWNER_USER) }
  h.setScenario({ ...scenario, rpcResults: { preview_scheduling_financial_consequences: { proposedTeacherId: REQUEST_ID } } })
  const route = h.load('app/api/academy/operational-calendar/consequences/route.ts')
  const proposal = { kind: 'reschedule_one_time', scope: 'occurrence', initiator: 'staff',
    studentPersonId: ACCOUNT_ID, seriesId: PROPOSAL_ID, occurrenceId: REQUEST_ID, enrollmentId: OWNER_USER.id,
    proposedTeacherId: REQUEST_ID, proposedWallStart: '2027-01-01T19:30:00' }
  const preview = patch => route.POST(makeRequest({ action: 'preview', proposal: { ...proposal, ...patch } }))
  assert.equal((await (await preview({})).json()).preview.proposedTeacherId, REQUEST_ID)
  for (const patch of [{ proposedTeacherId: 'invalid' }, { kind: 'reschedule_recurring' }, { initiator: 'family' }]) {
    assert.equal((await preview(patch)).status, 400)
  }
  for (const message of ['Verify billing terms for this lesson', 'Review billing coverage for all affected dates']) {
    h.setScenario({ ...scenario, rpcErrors: { preview_scheduling_financial_consequences: { code: 'PT409', message } } })
    const response = await preview({})
    assert.equal(response.status, 409)
    const result = await response.json()
    assert.equal(result.error, message)
    assert.equal(result.preview, undefined)
  }
})

test('moving one unchanged lesson across months retains its billing date', () => {
  const result = evaluateSchedulingConsequences({
    kind: 'reschedule_one_time', initiator: 'staff', scope: 'occurrence',
    policy: HEADLINER_POLICY, billingBasis: 'Per scheduled lesson', hoursAhead: 48,
    current: { occurrenceId: 'lesson', durationMinutes: 30 },
    proposed: { durationMinutes: 30, crossesBillingPeriod: true },
    invoice: null, credits: { availableCount: 0, bookedCount: 0 }, stateVersions: BASE_VERSIONS,
  })
  assert.equal(result.canConfirm, true)
  assert.equal(result.requiresReview, false)
  assert.equal(result.financial.balanceDeltaCents, 0)
  assert.equal(result.financial.adjustmentKind, 'none')
})
