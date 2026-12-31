import { UUID_PATTERN } from '@/lib/band-creation-draft'
import { NextResponse } from 'next/server'
import { authorizeTenantRequest } from '@/lib/tenant-request'
import { PERMISSIONS } from '@/lib/permissions'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { validAcademyWorkspace } from '@/lib/academy/academy-workspace-storage'
import { demoEnvironmentActive } from '@/lib/demo-environment'
import { bookingCharge } from '@/lib/academy/booking-invoice'
import { accountDataReviewEnabled } from '@/lib/account-data-review'
import { linkConfiguredTeachers } from './link'

function invoiceEnabled() {
  return process.env.CONTACT_BOOKING_INVOICES_ENABLED === '1' && process.env.CONTACT_BILLING_WRITES_ENABLED === '1' &&
    process.env.ENABLE_CONNECTED_SCHOOL_ONBOARDING === 'true' && !process.env.OPUS_BILLING_READ_TENANT &&
    !process.env.OPUS_BILLING_READ_AS_OF && !accountDataReviewEnabled() && !demoEnvironmentActive()
}

type Access = Extract<Awaited<ReturnType<typeof authorizeTenantRequest>>, { ok: true }>
function invoiceAccess(access: Access) {
  const actor = access.context
  return invoiceEnabled() && actor?.roleKey === 'owner' && actor.authSource === 'supabase' && !!actor.membershipId
}

async function servicePayers(access: Access, account: unknown, op: 'list' | 'verify' | 'revoke', person?: unknown, revision?: unknown) {
  const actor = access.context
  const reply = (body: object, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } })
  if (!invoiceAccess(access) || !actor) return reply({ error: 'Billing access required.' }, 403)
  const uuid = (v: unknown) => typeof v === 'string' && UUID_PATTERN.test(v)
  if (!uuid(account) || (op !== 'list' && (!uuid(person) || (revision !== null && !uuid(revision)))))
    return reply({ error: 'Check the account and payer.' }, 400)
  const { data, error } = await supabaseAdmin.rpc('manage_service_invoice_payers', {
    p_tenant: access.tenantId, p_actor: actor.membershipId, p_auth_source: actor.authSource,
    p_account: account, p_op: op, p_person: person ?? null, p_expected: revision ?? null,
  })
  if (error?.code === 'PT409') return reply({ error: 'Payers changed. Refresh the account.' }, 409)
  if (error?.code === 'P0002') return reply({ error: 'Account or holder unavailable.' }, 404)
  if (error?.code === '42501') return reply({ error: 'Owner access required.' }, 403)
  if (error || !data || (op === 'list' ? !Array.isArray(data) : data.verified !== (op === 'verify')))
    return reply({ error: 'Could not verify the payer list.' }, 503)
  return reply(op === 'list' ? { holders: data } : data)
}

export async function GET(request: Request) {
  const access = await authorizeTenantRequest(request, { permission: PERMISSIONS.staffRead, allowDemo: false })
  if (!access.ok) return NextResponse.json({ error: access.error }, { status: access.status })
  const query = new URL(request.url).searchParams
  if (query.has('servicePayers')) {
    if (query.getAll('servicePayers').length !== 1 || query.get('tenant') !== access.tenantId || query.getAll('tenant').length !== 1)
      return NextResponse.json({ error: 'Choose a school and account.' }, { status: 400 })
    return servicePayers(access, query.get('servicePayers'), 'list')
  }
  if (query.has('bookingReview')) {
    const reply = (body: object, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } })
    const id = query.get('bookingReview')
    if (!id || id.length > 100 || query.getAll('bookingReview').length !== 1) return reply({ error: 'Choose a booking.' }, 400)
    if (process.env.CONTACT_BOOKING_INVOICES_ENABLED !== '1') return reply({ enabled: false })
    const actor = access.context
    if (!actor?.membershipId || accountDataReviewEnabled() || demoEnvironmentActive()) return reply({ unavailable: true }, 403)
    const review = await supabaseAdmin.rpc('booking_invoice_review', {
      p_tenant: access.tenantId, p_booking: id, p_actor: actor.membershipId, p_auth_source: actor.authSource,
    })
    const bill = review.data
    if (review.error || typeof bill?.linked !== 'boolean') return reply({ unavailable: true }, 503)
    if (!bill.linked || !invoiceAccess(access)) return reply({ linked: bill.linked })
    if (!Number.isSafeInteger(bill.amount) || bill.amount <= 0 || !Number.isSafeInteger(bill.paid) ||
        bill.paid < 0 || bill.paid > bill.amount) return reply({ linked: true })
    const { amount, paid, cancellation } = bill
    const balance = amount - paid
    let preview
    if (typeof cancellation?.timely === 'boolean') {
      const { action, timely, due, waive, credit, refund } = cancellation
      if (action === 'retain' && due === balance) preview = { action, timely, due }
      if (action === 'waive' && waive === balance &&
          ((credit === paid && refund === 0) || (refund === paid && credit === 0))) {
        preview = { action, timely, waive, credit, refund }
      }
    }
    return reply({ linked: true, amount, paid, cancellation: preview ?? { action: 'review' } })
  }
  if (query.has('orders')) {
    const headers = { 'Cache-Control': 'private, no-store' }
    if (!invoiceAccess(access)) return NextResponse.json({ enabled: false }, { headers })
    const result = await supabaseAdmin.from('service_orders')
      .select('id,account_id,payer_id,payer_revision,description,staff_name,cents,timing,completed_at,invoice_id,created_at,accounts(name)')
      .eq('tenant_id', access.tenantId).or('completed_at.is.null,invoice_id.is.null').order('created_at')
    if (result.error) return NextResponse.json({ error: 'Could not load service orders.' }, { status: 503, headers })
    const rows = result.data ?? []
    const ids = [...new Set(rows.filter(row => !row.invoice_id).map(row => row.account_id))]
    const options = ids.length ? await supabaseAdmin.rpc('service_invoice_payer_options', {
      p_tenant: access.tenantId, p_accounts: ids,
    }) : { data: {}, error: null }
    if (options.error || !options.data) return NextResponse.json({ error: 'Could not load payers.' }, { status: 503, headers })
    const orders = rows.map(({ account_id, ...row }) => ({
      ...row, payers: row.invoice_id ? [] : options.data[account_id] ?? [],
    }))
    return NextResponse.json({ enabled: true, tenant: access.tenantId, orders }, { headers })
  }
  if (query.has('bookingAccounts')) {
    if (!invoiceAccess(access)) return NextResponse.json({ enabled: false }, { headers: { 'Cache-Control': 'no-store' } })
    const accounts = []
    for (let offset = 0; ; offset += 500) {
      const result = await supabaseAdmin.from('accounts').select('id,name,email')
        .eq('tenant_id', access.tenantId).order('name').order('id').range(offset, offset + 499)
      if (result.error) return NextResponse.json({ error: 'Could not load accounts.' }, { status: 503 })
      const page = result.data ?? []
      if (!page.length) break
      const options = await supabaseAdmin.rpc('service_invoice_payer_options', {
        p_tenant: access.tenantId, p_accounts: page.map(a => a.id),
      })
      if (options.error || !options.data) return NextResponse.json({ error: 'Could not load payers.' }, { status: 503 })
      accounts.push(...page.map(a => ({ ...a, payers: options.data[a.id] ?? [] })))
      if ((result.data?.length ?? 0) < 500) break
    }
    return NextResponse.json({ enabled: true, accounts, tenant: access.tenantId }, { headers: { 'Cache-Control': 'no-store' } })
  }
  const { data, error } = await supabaseAdmin.from('academy_workspaces').select('revision,state').eq('tenant_id', access.tenantId).maybeSingle()
  if (error) return NextResponse.json({ error: 'School storage is unavailable. Check the academy workspace migration.' }, { status: 503 })
  return NextResponse.json(data || { revision: 0, state: null }, { headers: { 'Cache-Control': 'no-store' } })
}

export async function PUT(request: Request) {
  const origin = request.headers.get('origin')
  if ((origin && origin !== new URL(request.url).origin) || request.headers.get('sec-fetch-site') === 'cross-site') return NextResponse.json({ error: 'Cross-origin settings writes are not allowed.' }, { status: 403 })
  const access = await authorizeTenantRequest(request, { permission: PERMISSIONS.staffManage, allowDemo: false })
  if (!access.ok) return NextResponse.json({ error: access.error }, { status: access.status })
  const raw = await request.text()
  if (raw.length > 8_000_000) return NextResponse.json({ error: 'School workspace is too large.' }, { status: 413 })
  let body
  try { body = JSON.parse(raw) } catch { return NextResponse.json({ error: 'Invalid school workspace.' }, { status: 400 }) }
  if (!Number.isSafeInteger(body?.revision) || body.revision < 0 || body.revision >= Number.MAX_SAFE_INTEGER || !validAcademyWorkspace(body.state)) return NextResponse.json({ error: 'Invalid school workspace or revision.' }, { status: 400 })
  // The fictional sandbox must never be imported into a real account by autosave.
  if (body.state.snapshot.data.demoSchool && !demoEnvironmentActive()) return NextResponse.json({ error: 'Sample school records cannot be saved into a live school account.' }, { status: 400 })
  // A configured teacher adopts its staff identity before the save, so hours can attach.
  if (!('bookingInvoice' in body)) body.state = await linkConfiguredTeachers(access, body.state)
  // Settings authority and the revision comparison must happen under the same DB lock.
  // Never fall back to the unguarded writer if the additive migration is unavailable.
  const args = { p_tenant: access.tenantId, p_actor: access.context?.membershipId, p_auth_source: access.context?.authSource, p_revision: body.revision, p_state: body.state }
  let charge
  if ('bookingInvoice' in body) {
    if (!invoiceAccess(access) || origin !== new URL(request.url).origin || body.bookingInvoice?.tenant !== access.tenantId)
      return NextResponse.json({ error: 'Booking invoices are unavailable.' }, { status: 403 })
    const saved = await supabaseAdmin.from('academy_workspaces').select('revision,state').eq('tenant_id', access.tenantId).maybeSingle()
    if (saved.error || !saved.data || saved.data.revision !== body.revision || !validAcademyWorkspace(saved.data.state))
      return NextResponse.json({ error: 'Reload Calendar before invoicing.' }, { status: 409 })
    const bookings = body.state.snapshot.data.calendarBookings
    if (Array.isArray(bookings)) {
      const matches = bookings.filter((item: {id:string}) => item?.id === body.bookingInvoice.booking)
      if (matches.length === 1) {
        // Check both snapshots so removing or adding a conflicting booking in this save cannot bypass the check.
        const existing = saved.data.state.snapshot.data.calendarBookings ?? []
        const others = bookings.filter((item: unknown) => item !== matches[0])
        charge = bookingCharge(saved.data.state.setup, matches[0], body.bookingInvoice, [...existing, ...others])
      }
    }
    if (!charge) return NextResponse.json({ error: 'Check availability, service, amount and account.' }, { status: 422 })
  }
  const { data, error } = charge
    ? await supabaseAdmin.rpc('save_invoiced_booking', { ...args, p_charge: charge })
    : await supabaseAdmin.rpc('save_authorized_academy_workspace', args)
  if (error?.code === 'PT412') {
    return NextResponse.json({
      error: /family terms/i.test(error.message ?? '')
        ? 'A current account holder must accept the school terms before invoicing.'
        : 'Check the payer for this account before invoicing.',
    }, { status: 409 })
  }
  if (error?.code === 'PT409') return NextResponse.json({ error: 'Booking already invoiced. Review the invoice before changing or cancelling the booking.' }, { status: 409 })
  if (charge && error?.code === 'P0002') return NextResponse.json({ error: 'Choose a billing account at this school.' }, { status: 422 })
  if (error?.code === '42501') return NextResponse.json({ error: 'You do not have permission to save these school changes.' }, { status: 403 })
  if (error?.code === 'P0001') return NextResponse.json({ error: 'School changes were not saved. Review existing lessons, staff availability and room settings before retrying.' }, { status: 422 })
  if (error) return NextResponse.json({ error: 'School changes could not be saved. Check the academy workspace migration.' }, { status: 503 })
  if (data?.conflict) return NextResponse.json({ error: 'Another staff member changed this school. Reload before making further changes.' }, { status: 409 })
  if (!Number.isSafeInteger(data?.revision) || data.revision !== body.revision + 1) return NextResponse.json({ error: 'School changes could not be confirmed. Reload before making further changes.' }, { status: 503 })
  return NextResponse.json(data)
}

export async function POST(request: Request) {
  if (request.headers.get('origin') !== new URL(request.url).origin || request.headers.get('sec-fetch-site') === 'cross-site')
    return NextResponse.json({ error: 'Invalid origin.' }, { status: 403 })
  const access = await authorizeTenantRequest(request, { permission: PERMISSIONS.staffManage, allowDemo: false })
  if (!access.ok || !invoiceAccess(access)) return NextResponse.json({ error: 'Service orders are unavailable.' }, { status: 403 })
  const body = await request.text()
  if (body.length > 4096) return NextResponse.json({ error: 'Invalid order.' }, { status: 400 })
  let command
  try { command = JSON.parse(body) } catch { return NextResponse.json({ error: "Invalid order." }, { status: 400 }) }
  if (command?.op === 'verifyServicePayer' || command?.op === 'revokeServicePayer') {
    if (command.tenant !== access.tenantId || request.headers.get('content-type')?.split(';')[0] !== 'application/json')
      return NextResponse.json({ error: 'Check the school and request.' }, { status: 400 })
    return servicePayers(access, command.account, command.op === 'verifyServicePayer' ? 'verify' : 'revoke',
      command.person, command.revision)
  }
  if (command?.tenant !== access.tenantId || !['create','complete','issue','reassign'].includes(command.op) ||
      (command.op === 'reassign' && (typeof command.payer !== 'string' || !UUID_PATTERN.test(command.payer) || !('revision' in command))) ||
      (command.revision != null && (typeof command.revision !== 'string' || !UUID_PATTERN.test(command.revision))) ||
      typeof command.id !== 'string' || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(command.id))
    return NextResponse.json({ error: 'Invalid order.' }, { status: 400 })
  const { id, op, account, payer, staff, service, rate, quantity, cents, basis, timing, name, revision } = command
  const { data, error } = await supabaseAdmin.rpc('service_order_action', {
    p_tenant: access.tenantId, p_actor: access.context?.membershipId, p_auth_source: access.context?.authSource,
    p_action: op === 'create' ? { id, op, account, payer, staff, service, rate, quantity, cents, basis, timing, name }
      : op === 'reassign' ? { id, op, payer, revision } : { id, op, revision },
  })
  if (error?.code === 'PT412') {
    return NextResponse.json({
      error: /family terms/i.test(error.message ?? '')
        ? 'A current account holder must accept the school terms before invoicing.'
        : 'Check the payer for this account before invoicing.',
    }, { status: 409 })
  }
  if (error || data?.id !== id) return NextResponse.json({
    error: error?.code === 'PT409' ? 'The order or school settings changed. Reload before continuing.' : 'Could not confirm the order. Check Enrollments and bookings before retrying.',
  }, { status: error?.code === 'PT409' ? 409 : 503 })
  return NextResponse.json({ id, invoice: data.invoice })
}
