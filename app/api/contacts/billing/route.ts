import { tuitionOutlook } from '@/lib/contact-tuition-outlook'
import type { ReviewedPlan } from '@/lib/contact-billing'
import { authorizeTenantRequest } from '@/lib/tenant-request'
import { PERMISSIONS } from '@/lib/permissions'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { UUID_PATTERN } from '@/lib/band-creation-draft'
import { validCharge, validDetail, paymentMethods } from '@/lib/contact-billing'
import { accountDataReviewEnabled } from '@/lib/account-data-review'
import { reviewedSourceBilling } from '@/lib/contact-billing-source'
import { estimateTuition, monthlyOffers, subscriptionRate, teachingMatch } from '@/lib/contact-subscription-rate'

const reply = (body: unknown, status = 200) => Response.json(body, {
  status, headers: { 'Cache-Control': 'private, no-store', Vary: 'Cookie, Authorization' },
})

async function nativeSubscription(tenant: string, account: string, student: string, enrollment: string) {
  const { data, error } = await supabaseAdmin.from('enrollments').select('id,students!inner(id)')
    .eq('tenant_id', tenant).eq('id', enrollment).eq('student_id', student)
    .eq('students.tenant_id', tenant).eq('students.account_id', account).eq('students.id', student)
    .eq('status', 'active').eq('service_type', 'private').eq('plan_name', 'Ongoing subscription')
    .eq('custom_fields->>origin', 'native_enrollment_v1').maybeSingle()
  return !error && data?.id === enrollment
}

async function currentInstructor(tenant: string, account: string, student: string, enrollment: string) {
  const lesson = await supabaseAdmin.from('enrollments').select('instructor_person_id,students!inner(id)')
    .eq('tenant_id', tenant).eq('id', enrollment).eq('student_id', student).eq('status', 'active').eq('service_type', 'private')
    .eq('students.tenant_id', tenant).eq('students.account_id', account).eq('students.id', student).maybeSingle()
  const person = lesson.data?.instructor_person_id
  if (lesson.error || typeof person !== 'string' || !UUID_PATTERN.test(person)) return null
  const [instructor, staff] = await Promise.all([
    supabaseAdmin.from('instructors').select('person_id').eq('tenant_id', tenant).eq('person_id', person).maybeSingle(),
    supabaseAdmin.from('people').select('id,staff_status:custom_fields->>staff_status').eq('tenant_id', tenant).eq('id', person).maybeSingle(),
  ])
  if (instructor.error || staff.error || instructor.data?.person_id !== person || staff.data?.id !== person) return null
  const status = staff.data.staff_status
  return status === null || (typeof status === 'string' && status.trim().toLowerCase() === 'active') ? person : null
}

async function billing(request: Request, write: boolean) {
  const access = await authorizeTenantRequest(request, { permission: PERMISSIONS.billingRead, allowDemo: false })
  if (!access.ok) return reply({ error: access.error }, access.status)
  const actor = access.context
  const owner = actor?.roleKey === 'owner'
  const sourceTenant = process.env.OPUS_BILLING_READ_TENANT
  const sourceDate = process.env.OPUS_BILLING_READ_AS_OF
  const sourceMode = !!(sourceTenant || sourceDate)
  const canWrite = owner && process.env.CONTACT_BILLING_WRITES_ENABLED === '1' && !sourceMode
  if (!actor || (!owner && (write || !actor.permissions.has(PERMISSIONS.contactsRead)))) {
    return reply({ error: 'Billing access required.' }, 403)
  }
  const url = new URL(request.url)
  // Request triage cannot mutate the ledger, including in source-only mode.
  if (write && !canWrite && !url.searchParams.has('familyRequests')) return reply({ error: 'Billing changes are unavailable.' }, 403)
  const account = url.searchParams.get('account') || ''
  if (!UUID_PATTERN.test(account) || url.searchParams.getAll('account').length !== 1) return reply({ error: 'Choose an account.' }, 400)
  const query = url.searchParams
  if (query.has('familyRequests')) {
    if (!owner || actor.authSource !== 'supabase' || !actor.membershipId || query.get('tenant') !== access.tenantId ||
        query.size !== 3 || query.get('familyRequests') !== '1') return reply({}, 403)
    if (write && (request.headers.get('origin') !== url.origin ||
        request.headers.get('content-type')?.split(';')[0] !== 'application/json')) return reply({}, 403)
    const body = write ? await request.json().catch(() => null) : null
    if (write && (!body || Object.keys(body).length !== 2 || typeof body.id !== 'string' ||
        !UUID_PATTERN.test(body.id) || !['reviewed', 'declined'].includes(body.status))) return reply({}, 400)
    const result = await supabaseAdmin.rpc('review_family_billing', {
      p_tenant: access.tenantId, p_account: account, p_actor: actor.membershipId,
      p_id: body?.id ?? null, p_status: body?.status ?? null,
    })
    return result.error ? reply({}, result.error.code === '42501' ? 403 : 503) : reply(result.data)
  }
  const rate = query.has('subscriptionRate')
  const list = query.get('subscriptionRate') === 'options'
  const estimate = query.get('subscriptionRate') === 'estimate'
  const migration = query.get('subscriptionRate') === 'migration'
  const reconcile = migration && query.has('invoice')
  const teaching = query.get('subscriptionRate') === 'teaching'
  const ratesEnabled = owner && actor.authSource === 'supabase' && !!actor.membershipId &&
    process.env.CONTACT_SUBSCRIPTION_RATES_ENABLED === '1' && process.env.ENABLE_CONNECTED_SCHOOL_ONBOARDING === 'true'
  if (rate) {
    if (write || !owner || actor.authSource !== 'supabase' || !actor.membershipId) return reply({ error: 'Owner access required.' }, 403)
    if (!ratesEnabled) return reply({ unavailable: true, canWrite: false }, 404)
    if (!sourceMode && (teaching || !actor.permissions.has(PERMISSIONS.contactsRead) ||
      !actor.permissions.has(PERMISSIONS.subscriptionsRead))) return reply({ unavailable: true, canWrite: false }, 403)
    const fields = ['tenant', 'account', 'subscriptionRate', 'student', 'enrollment']
    if (!list) fields.push('service', 'plan', 'level', 'minutes')
    if (teaching && ![PERMISSIONS.staffRead, PERMISSIONS.contactsRead, PERMISSIONS.subscriptionsRead].every(key => actor.permissions.has(key))) {
      return reply({ error: 'Teaching access required.' }, 403)
    }
    if (migration) {
      if (sourceMode) return reply({ unavailable: true, canWrite: false }, 404)
      const day = query.get('effectiveFrom') || ''
      if (!/^20\d{2}-\d{2}-\d{2}$/.test(day) || !Number.isFinite(Date.parse(day)) ||
        !new Date(day).toISOString().startsWith(day)) return reply({ error: 'Check the change date.' }, 400)
      fields.push('effectiveFrom')
      if (reconcile) {
        const dates = ['serviceStart', 'serviceLast', 'issued'].map(key => query.get(key) || '')
        if (!UUID_PATTERN.test(query.get('invoice') || '') || dates.some(value =>
          !/^20\d{2}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(Date.parse(value)) ||
          !new Date(value).toISOString().startsWith(value)) || dates[0] > dates[1] || dates[1] >= day) {
          return reply({ error: 'Check the original invoice and dates.' }, 400)
        }
        fields.push('invoice', 'serviceStart', 'serviceLast', 'issued')
      }
    }
    if (estimate) {
      fields.push('cycleStart', 'serviceStart')
      for (const key of ['totalLessons', 'remainingLessons']) {
        if (!query.has(key)) continue
        if (!/^(0|[1-9]\d{0,5})$/.test(query.get(key) || '')) return reply({ error: 'Check the lesson count.' }, 400)
        fields.push(key)
      }
    }
    if (estimate || teaching || migration || query.has('revision')) fields.push('revision')
    if ((!list && !estimate && !teaching && !migration && query.get('subscriptionRate') !== '1') || query.get('tenant') !== access.tenantId ||
      [...query.keys()].some(key => !fields.includes(key)) || fields.some(key => {
        const value = query.get(key)
        return query.getAll(key).length !== 1 || !value || value !== value.trim() || value.length > 128
      }) || !UUID_PATTERN.test(query.get('student') || '') || !UUID_PATTERN.test(query.get('enrollment') || '') ||
      (!list && !/^[1-9]\d{0,2}$/.test(query.get('minutes') || '')) || (query.has('revision') && !/^(0|[1-9]\d*)$/.test(query.get('revision') || ''))) {
      return reply({ error: 'Check the subscription selection.' }, 400)
    }
  }
  // Do not invoke an unverified production RPC even with a null action.
  // Identity/subscription/funding reads remain available through their existing routes.
  if (accountDataReviewEnabled()) return write
    ? reply({ error: 'This review is read-only.' }, 403)
    : reply({ unavailable: true, canWrite: false })
  const forecastTenant = access.tenantId
  async function outlook(history?: ReviewedPlan[]) {
    if (write || rate || !owner || actor?.authSource !== 'supabase' || !actor.membershipId ||
        !actor.permissions.has(PERMISSIONS.contactsRead) || !actor.permissions.has(PERMISSIONS.subscriptionsRead)) return {}
    try {
      const result = await supabaseAdmin.rpc('read_contact_tuition_outlook', {
        p_tenant: forecastTenant, p_account: account, p_actor: actor.membershipId, p_auth_source: actor.authSource,
      })
      if (!result.error && result.data) return { outlook: tuitionOutlook(result.data, forecastTenant, account, history) }
    } catch { /* Independent of invoice availability. Never substitute historical prices. */ }
    return {}
  }
  if (sourceMode || rate) {
    const unavailable = async () => reply({ unavailable: true, canWrite: false, ...await outlook() })
    try {
      // Never substitute native balances for missing history. Estimates are separate.
      if (sourceMode) {
        if (sourceTenant !== access.tenantId || !sourceDate || !/^\d{4}-\d{2}-\d{2}$/.test(sourceDate)) return unavailable()
        const { data, error } = await supabaseAdmin.rpc('read_opus_billing', {
          p_tenant: access.tenantId, p_account: account, p_as_of: sourceDate,
        })
        if (error || !data) return unavailable()
        const reviewed = reviewedSourceBilling(data, { tenant: access.tenantId, account, asOf: sourceDate })
        if (!rate) return reply({ ...reviewed, ...await outlook(reviewed.reviewedPlans), canOpenBillingForms: owner, ...(ratesEnabled ? { canReadSubscriptionRates: true } : {}) })
        if (!reviewed.reviewedPlans?.some(item => item.student === query.get('student') && item.enrollment === query.get('enrollment'))) return unavailable()
      } else if (!await nativeSubscription(access.tenantId, account, query.get('student') || '', query.get('enrollment') || '')) {
        return unavailable()
      }
      if (rate) {
        const school = await supabaseAdmin.rpc('operational_onboarding_gateway', {
          p_tenant: access.tenantId, p_actor: actor.membershipId, p_auth_source: actor.authSource, p_action: 'read',
        })
        const revision = school.data?.revision
        if (school.error || !school.data?.setup || !Number.isSafeInteger(revision) || revision < 0) return unavailable()
        if (query.has('revision') && query.get('revision') !== String(revision)) return reply({ unavailable: true, canWrite: false }, 409)
        if (list) {
          const options = monthlyOffers(school.data.setup)
          return options ? reply({ options, revision, canWrite: false, tenant: access.tenantId, account,
            student: query.get('student'), enrollment: query.get('enrollment') }) : unavailable()
        }
        const target = {
          service: query.get('service') || '', plan: query.get('plan') || '', level: query.get('level') || '', minutes: Number(query.get('minutes')),
        }
        if (teaching) {
          const offer = monthlyOffers(school.data.setup)?.find(item => item.service === target.service && item.plan === target.plan &&
            item.level === target.level && item.minutes === target.minutes)
          if (!offer) return unavailable()
          const person = await currentInstructor(access.tenantId, account, query.get('student') || '', query.get('enrollment') || '')
          if (!person) return unavailable()
          const matches = teachingMatch(school.data.setup, person, offer)
          return matches === null ? unavailable() : reply({ currentInstructorTeachesLevel: matches, revision, canWrite: false })
        }
        const result = subscriptionRate(school.data.setup, target)
        if (!result) return unavailable()
        if (migration) {
          const effectiveFrom = query.get('effectiveFrom')
          const args = {
            p_tenant: access.tenantId, p_account: account, p_student: query.get('student'),
            p_enrollment: query.get('enrollment'), p_effective: effectiveFrom,
          }
          if (reconcile) {
            const { data: preview, error } = await supabaseAdmin.rpc('preview_contact_reconciliation', {
              ...args, p_invoice: query.get('invoice'), p_start: query.get('serviceStart'),
              p_last: query.get('serviceLast'), p_issued: query.get('issued'),
            })
            if (error || !preview || !['preview','linked','outsideGap','issueDate','cycle','itemized','price'].includes(preview.status)) return unavailable()
            if (preview.status === 'preview' && (preview.invoice !== query.get('invoice') ||
              preview.start !== query.get('serviceStart') || preview.last !== query.get('serviceLast') ||
              preview.issued !== query.get('issued') || !Number.isSafeInteger(preview.cents) || preview.cents <= 0)) return unavailable()
            return reply({ preview, revision, canWrite: false })
          }
          const { data: current, error } = await supabaseAdmin.rpc('review_contact_migration', args)
          if (error || !current || !effectiveFrom || current.effectiveFrom !== effectiveFrom) return unavailable()
          const scope = { tenant: access.tenantId, account, student: query.get('student'), enrollment: query.get('enrollment') }
          if (current.missingTerms === true) {
            return reply({ ...scope, migrationReview: { effectiveFrom, missingTerms: true }, proposedRate: result, revision, canWrite: false })
          }
          const gap = current.firstGap
          const day = (value: unknown): value is string => typeof value === 'string' && /^20\d{2}-\d{2}-\d{2}$/.test(value) &&
            Number.isFinite(Date.parse(value)) && new Date(value).toISOString().startsWith(value)
          if ((gap !== null && (!day(gap?.start) || !day(gap?.last) || gap.start > gap.last || gap.last >= effectiveFrom)) ||
            [current.missingTotals, current.incompleteCoverage, current.unlinkedInvoices].some(n => !Number.isSafeInteger(n) || n < 0) ||
            typeof current.periodReviewRequired !== 'boolean' || !Array.isArray(current.blockingInvoices) ||
            current.blockingInvoices.some((id: unknown) => typeof id !== 'string' || !UUID_PATTERN.test(id)) ||
            !Number.isSafeInteger(current.currentRateCents) || current.currentRateCents < 0) return unavailable()
          return reply({ ...scope, migrationReview: current, proposedRate: result, revision, canWrite: false })
        }
        if (estimate) {
          const tuitionEstimate = estimateTuition(result, {
            cycleStart: query.get('cycleStart') || '', serviceStart: query.get('serviceStart') || '',
            totalLessons: query.has('totalLessons') ? Number(query.get('totalLessons')) : undefined,
            remainingLessons: query.has('remainingLessons') ? Number(query.get('remainingLessons')) : undefined,
          })
          return tuitionEstimate ? reply({ tuitionEstimate, rate: result, revision, canWrite: false }) : unavailable()
        }
        return reply({ rate: result, revision, canWrite: false })
      }
      return unavailable()
    } catch {
      return unavailable()
    }
  }
  let action = null
  if (write) {
    if (request.headers.get('origin') !== url.origin || request.headers.get('sec-fetch-site') === 'cross-site') {
      return reply({ error: 'Use the billing panel to make changes.' }, 403)
    }
    if (request.headers.get('content-type')?.split(';')[0] !== 'application/json') return reply({ error: 'Use JSON.' }, 415)
    const text = await request.text()
    if (text.length > 16384) return reply({ error: 'Request too large.' }, 413)
    let body
    try { body = JSON.parse(text) } catch { return reply({ error: 'Invalid request.' }, 400) }
    if (typeof body?.id !== 'string' || !UUID_PATTERN.test(body.id)) return reply({ error: 'Invalid invoice.' }, 400)
    if ('discount' in body) return reply({ error: 'Discounts are unavailable.' }, 400)
    const { kind, id, student, description, cents, credit, draft, due } = body
    // The manual command must never silently discard a tuition claim.
    if (kind === 'create' || kind === 'issue') {
      if (body.payerId !== undefined && (typeof body.payerId !== 'string' || !UUID_PATTERN.test(body.payerId)))
        return reply({ error: 'Choose a verified payer for this account.' }, 400)
      const scoped = (value: unknown) => !!value && typeof value === 'object' &&
        ['subscriptionId','enrollmentId','periodId','periods','serviceStart','serviceEnd','coverage','claimId']
          .some(key => key in value)
      if (scoped(body) || scoped(body.detail) || (Array.isArray(body.detail?.lines) && body.detail.lines.some(scoped))) {
        return reply({ error: 'Subscription invoicing is unavailable.' }, 409)
      }
    }
    const validStudent = student === null || (typeof student === 'string' && UUID_PATTERN.test(student))
    if (kind === 'return') {
      // Records a completed manual return. Never choose a new recipient or initiate a payout.
      const { receipt, invoice, date, reason } = body
      const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Los_Angeles' }).format(new Date())
      if (typeof receipt !== 'string' || !UUID_PATTERN.test(receipt) || typeof invoice !== 'string' || !UUID_PATTERN.test(invoice)
        || !Number.isSafeInteger(cents) || cents < 1 || cents > 999999999 || typeof reason !== 'string'
        || !reason.trim() || reason.length > 300 || typeof date !== 'string' || !/^20\d\d-\d\d-\d\d$/.test(date)
        || !Number.isFinite(Date.parse(date)) || !new Date(date).toISOString().startsWith(date) || date > today
        || 'payerId' in body || 'payer' in body || 'method' in body) return reply({ error: 'Check the returned payment.' }, 400)
      action = { kind, id, receipt, invoice, date, reason: reason.trim(), cents }
    } else if (kind === 'record') {
      const { invoice, expected, method, date, payer, payerId, reference, allocations } = body
      const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Los_Angeles' }).format(new Date())
      if (!validStudent || !(invoice === null || (typeof invoice === 'string' && UUID_PATTERN.test(invoice)))
        || !Number.isSafeInteger(expected) || !Number.isSafeInteger(cents) || cents < 1 || cents > 999999999 || cents > expected
        || !paymentMethods.includes(method) || typeof date !== 'string' || !/^20\d\d-\d\d-\d\d$/.test(date)
        || !Number.isFinite(Date.parse(date)) || !new Date(date).toISOString().startsWith(date) || date > today
        || typeof payerId !== 'string' || !UUID_PATTERN.test(payerId)
        || typeof payer !== 'string' || !payer.trim() || payer.length > 120
        || typeof reference !== 'string' || reference.length > 100 || (method === 'Cash' && reference)
        || !Array.isArray(allocations) || !allocations.length
        || allocations.some(a => typeof a?.charge !== 'string' || !UUID_PATTERN.test(a.charge) ||
          !Number.isSafeInteger(a.cents) || a.cents <= 0 || (invoice && invoice !== a.charge))
        || allocations.reduce((n,a) => n + a.cents, 0) !== cents) return reply({ error: 'Check the payment details.' }, 400)
      action = { kind, id, student, invoice, expected, cents, method, date, payer: payer.trim(), payerId, reference: reference.trim(),
        allocations: allocations.map(({ charge, cents }) => ({ charge, cents })) }
    } else if (kind === 'issue') action = { kind, id, ...(body.payerId ? { payerId: body.payerId } : {}) }
    else if (kind === 'create' && validCharge(body) && validStudent) {
      if (body.detail !== undefined && (!validDetail(body.detail, cents) || body.detail.serviceRecipient !== undefined || body.detail.lines[0].description.trim() !== description.trim())) {
        return reply({ error: 'Check invoice lines and totals.' }, 400)
      }
      action = { kind, id, student, ...(body.payerId ? { payerId: body.payerId } : {}), ...(body.detail ? { detail: body.detail } : {}), description: description.trim(), cents, credit, draft, due }
    } else return reply({ error: 'Check the charge details.' }, 400)
  }
  const args = {
    p_tenant: access.tenantId, p_account: account, p_actor: actor.membershipId, p_action: action,
  }
  const addressed = action && 'kind' in action && (action.kind === 'create' || action.kind === 'issue') && 'payerId' in action
  let result = await supabaseAdmin.rpc(addressed ? 'write_addressed_invoice' : write ? 'write_verified_invoice' : 'contact_invoice_workspace', args)
  if (result.error?.code === 'PGRST202' && !write) {
    result = await supabaseAdmin.rpc('contact_billing', args)
  }
  const { data, error } = result
  // Only a missing billing function allows the existing contact view to continue.
  // Never turn permission failures or connectivity errors into an empty account.
  if (!write && error?.code === 'PGRST202') return reply({ unavailable: true, canWrite: false })
  if (error?.code === 'P0002') return reply({ error: 'Check the account and student.' }, 404)
  if (error?.code === 'PT412') return reply({ error: 'A current account holder must accept the school terms before invoicing.' }, 409)
  if (error?.code === 'PT403') return reply({ error: 'Choose a verified payer for this account.' }, 403)
  if (error?.code === 'PT409') return reply({ error: 'These tuition dates are already on another invoice.' }, 409)
  if (error?.code === 'P0001') return reply({ error: 'Billing changed. Reopen the account before continuing.' }, 409)
  if (error || !data) return reply({ error: 'Billing is unavailable. Try again.' }, 503)
  if (!write && ratesEnabled && actor.permissions.has(PERMISSIONS.contactsRead) &&
    actor.permissions.has(PERMISSIONS.subscriptionsRead)) {
    // Only advertise subscriptions that can use the native review. Recheck
    // membership, enrollment and pricing on every subsequent request.
    try {
      const eligible = await supabaseAdmin.from('enrollments').select('id,student_id,students!inner(id)')
        .eq('tenant_id', access.tenantId).eq('students.tenant_id', access.tenantId).eq('students.account_id', account)
        .eq('status', 'active').eq('service_type', 'private').eq('plan_name', 'Ongoing subscription')
        .eq('custom_fields->>origin', 'native_enrollment_v1')
      if (!eligible.error && Array.isArray(eligible.data)) {
        const nativeReviewPlans = eligible.data.map(row => ({ student: row.student_id, enrollment: row.id }))
        return reply({ ...data, canWrite, nativeReviewPlans, ...await outlook() })
      }
    } catch {
      // A failed eligibility lookup must leave existing billing history accessible.
    }
  }
  return reply({ ...data, canWrite, ...await outlook() })
}

export const GET = (request: Request) => billing(request, false)
export const POST = (request: Request) => billing(request, true)
