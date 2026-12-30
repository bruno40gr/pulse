import { parentCodesEnabled, parentCookies, parentSession } from '@/lib/parent-session'
import { NextResponse } from 'next/server'
import { authorizeTenantRequest } from '@/lib/tenant-request'
import { supabaseAdmin } from '@/lib/supabase/admin'

const headers = { 'Cache-Control': 'private, no-store', Vary: 'Cookie, Authorization' }
const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers })
const id = (value: unknown) => typeof value === 'string' && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value)
const validStart = (value: unknown) => {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT([01]\d|2[0-3]):[0-5]\d$/.test(value)) return false
  const date = new Date(value + ':00Z')
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 16) === value
}
const invalid = () => reply({ error: 'Check the makeup request.' }, 400)

export async function POST(request: Request) {
  if (process.env.ENABLE_PRIVATE_MAKEUPS !== 'true' || process.env.ENABLE_OPERATIONAL_CALENDAR_CORRECTIONS !== 'true')
    return reply({ error: 'Makeup booking is unavailable.' }, 404)
  const url = new URL(request.url)
  if (request.headers.get('sec-fetch-site') === 'cross-site' ||
    (request.headers.has('origin') && request.headers.get('origin') !== url.origin))
    return reply({ error: 'Use your school’s booking page.' }, 403)
  if (request.headers.get('content-type')?.split(';')[0].trim() !== 'application/json') return invalid()
  if (url.searchParams.size !== 1 || !id(url.searchParams.get('tenant'))) return invalid()
  let input: Record<string, unknown>
  try {
    const raw = await request.text()
    if (raw.length > 6000) return invalid()
    input = JSON.parse(raw)
    if (!input || typeof input !== 'object' || Array.isArray(input)) return invalid()
  } catch { return invalid() }
  const { view, action, enrollment, account, student, credit, requestId, start, cancel, review } = input
  if (view !== 'staff' && view !== 'self') return invalid()
  const tenant = url.searchParams.get('tenant')
  if (!tenant) return invalid()
  let session: ReturnType<typeof parentSession> | undefined
  let identity: { p_tenant: string; p_member: string | null; p_source: string; p_login: string | null; p_self: boolean }
  if (url.pathname === '/api/academy/parent-portal/makeups') {
    if (view !== 'self' || !parentCodesEnabled() || request.headers.get('origin') !== url.origin ||
        !parentCookies(request).length) return reply({ error: 'Access denied.' }, 403)
    session = parentSession(request)
    const { data, error } = await session.auth.getUser()
    if (error || !data.user) return session.apply(reply({ error: 'Access denied.' }, 403), true)
    identity = { p_tenant: tenant, p_member: null, p_source: 'parent', p_login: data.user.id, p_self: true }
  } else {
    const access = await authorizeTenantRequest(request, { allowDemo: false })
    if (!access.ok) return reply({ error: access.error }, access.status)
    const actor = access.context
    if (!actor || actor.tenantId !== url.searchParams.get('tenant')) return reply({ error: 'Access denied.' }, 403)
    if (view === 'self' ? actor.authSource !== 'supabase' || !actor.authUserId || actor.membershipStatus !== 'active'
      : !['admin', 'owner'].includes(actor.roleKey) || (actor.roleKey === 'admin' && !actor.permissions.has('calendar.correct')))
      return reply({ error: 'Access denied.' }, 403)
    identity = { p_tenant: access.tenantId, p_member: actor.membershipId, p_source: actor.authSource,
      p_login: actor.authUserId, p_self: view === 'self' }
  }
  const success = (data: unknown) => {
    const response = reply(data)
    return session ? session.apply(response) : response
  }
  const allowed = ['view', 'action']
  if (action === 'list') {
    if (view === 'staff') {
      allowed.push('account', 'student', 'enrollment')
      if (enrollment !== undefined ? !id(enrollment) || account !== undefined || student !== undefined
        : !id(account) || (student !== undefined && !id(student))) return invalid()
    }
  } else if (action === 'times' || action === 'week') {
    allowed.push('credit', 'start')
    if (!id(credit) || !validStart(start)) return invalid()
    if (action === 'week' && (typeof start !== 'string' || !start.endsWith('T00:00') || new Date(start + ':00Z').getUTCDay() !== 1)) return invalid()
  } else if (action === 'preview' || action === 'confirm') {
    allowed.push('credit', 'requestId', 'start', 'cancel')
    if (!id(credit) || !id(requestId) || (start === undefined ? !id(cancel)
      : cancel !== undefined || !validStart(start))) return invalid()
    if (action === 'confirm') {
      allowed.push('review')
      if (!review || typeof review !== 'object' || Array.isArray(review)) return invalid()
    }
  } else return invalid()
  if (Object.keys(input).some(key => !allowed.includes(key))) return invalid()
  const unavailable = () => reply({ error: 'Could not verify this booking. Check Makeups before trying again.' }, 503)
  try {
    const args = { ...identity, p_credit: credit ?? null, p_start: start ?? null }
    if (action === 'times') {
      const { data, error } = await supabaseAdmin.rpc('private_makeup_times', args)
      if (error?.code === '42501') return reply({ error: 'You cannot manage this makeup.' }, 403)
      if (error || !Array.isArray(data?.times) || data.times.length > 8 || !data.times.every(validStart))
        return reply({ error: 'Could not check available times. Please try again.' }, 503)
      return success({ times: data.times })
    }
    const { data, error } = await supabaseAdmin.rpc('private_makeup_gateway', {
      ...args, p_action: action, p_account: account ?? null, p_student: student ?? null,
      p_enrollment: enrollment ?? null, p_request: requestId ?? null,
      p_cancel: cancel ?? null, p_review: review ?? null,
    })
    if (!error && data) return success(data)
    if (error?.code === '42501') return reply({ error: 'You cannot manage this makeup.' }, 403)
    if (error?.code === 'PT409') return reply({ error: 'The booking changed. Refresh Makeups and check again.' }, 409)
    if (['P0001', 'P0002', '22008', '22007', '23505'].includes(error?.code ?? ''))
      return reply({ error: action === 'list' ? 'Makeups are unavailable.' : cancel
        ? view === 'self' ? 'Contact the school to review your cancellation.' : 'This cancellation needs staff review.'
        : view === 'self' ? 'This time is unavailable. Choose another time or contact the school.' : 'This time is unavailable. Choose another time.' }, 422)
    return unavailable()
  } catch { return unavailable() }
}
