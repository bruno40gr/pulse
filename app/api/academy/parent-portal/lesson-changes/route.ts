import { NextResponse } from 'next/server'
import { parentCodesEnabled, parentCookies, parentSession } from '@/lib/parent-session'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { UUID_PATTERN } from '@/lib/band-creation-draft'
import { isValidWallMinute } from '@/lib/academy/parent-lesson-changes'

const headers = { 'Cache-Control': 'private, no-store', Vary: 'Cookie' }
const fail = (status: number, error?: string) => NextResponse.json({ ok: false, ...(error ? { error } : {}) }, { status, headers })
const isUuid = (value: unknown): value is string => typeof value === 'string' && UUID_PATTERN.test(value)

function enabled() {
  return parentCodesEnabled()
    && process.env.ENABLE_PRIVATE_MAKEUPS === 'true'
    && process.env.ENABLE_OPERATIONAL_CALENDAR_CORRECTIONS === 'true'
}

function mapRpcError(error: { code?: string; message?: string }) {
  if (error.code === '42501') return fail(403, 'You do not have access to this lesson.')
  if (error.code === '22023') return fail(400, error.message || 'Check your lesson change details.')
  if (error.code === 'P0002') return fail(404, 'Lesson change request not found.')
  if (['PT409', 'P0001', '23P01'].includes(error.code || '')) {
    return fail(409, error.message || 'Schedule details or availability changed. Refresh and confirm again.')
  }
  return fail(503, 'Unable to process this lesson change right now.')
}

export async function GET(request: Request) {
  if (!enabled()) return fail(404)
  const url = new URL(request.url)
  const tenant = url.searchParams.get('tenant')
  if (!parentCookies(request).length) return fail(403)
  if (url.searchParams.size !== 1 || !isUuid(tenant)) return fail(400)

  try {
    const session = parentSession(request)
    const holder = await session.verifiedHolder()
    if (!holder) return session.apply(fail(403), true)

    const result = await supabaseAdmin.rpc('parent_lesson_change_gateway', {
      p_tenant: tenant,
      p_login: holder.id,
      p_action: 'list',
      p_payload: {},
    })
    if (result.error) return session.apply(mapRpcError(result.error))
    const requests = Array.isArray(result.data?.requests) ? result.data.requests : []
    return session.apply(NextResponse.json({ ok: true, requests }, { headers }))
  } catch {
    return fail(503, 'Unable to load lesson change requests.')
  }
}

export async function POST(request: Request) {
  if (!enabled()) return fail(404)
  const url = new URL(request.url)
  const tenant = url.searchParams.get('tenant')
  if (
    request.headers.get('origin') !== url.origin
    || request.headers.get('sec-fetch-site') === 'cross-site'
    || !parentCookies(request).length
  ) {
    return fail(403)
  }
  if (url.searchParams.size !== 1 || !isUuid(tenant) || request.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() !== 'application/json') {
    return fail(400)
  }

  const body = await request.json().catch(() => null)
  if (!body || typeof body !== 'object') return fail(400)
  const action = body.action
  if (action !== 'preview' && action !== 'submit' && action !== 'withdraw') return fail(400)

  let payload: Record<string, unknown> = {}
  if (action === 'withdraw') {
    if (!isUuid(body.requestId)) return fail(400, 'Choose a valid request to withdraw.')
    payload = { requestId: body.requestId }
  } else {
    const scope = body.scope === 'recurring' ? 'recurring' : body.scope === 'one_time' ? 'one_time' : null
    const changeType = body.changeType === 'cancel' ? 'cancel' : body.changeType === 'move' ? 'move' : null
    if (!isUuid(body.lesson) || !scope || !changeType) return fail(400, 'Check the lesson, scope, and change type.')
    if (changeType === 'cancel' && body.proposedStart !== undefined && body.proposedStart !== null && body.proposedStart !== '') {
      return fail(400, 'Cancellations do not take a proposed time.')
    }
    if (changeType === 'move' && !isValidWallMinute(body.proposedStart)) {
      return fail(400, 'Choose a valid proposed date and time.')
    }
    if (action === 'submit') {
      if (!isUuid(body.clientRequestId)) return fail(400, 'Missing confirmation token.')
      if (typeof body.version !== 'string' || !/^[a-f0-9]{64}$/.test(body.version)) {
        return fail(400, 'Review the latest lesson terms before confirming.')
      }
    }
    payload = {
      lesson: body.lesson,
      scope,
      changeType,
      proposedStart: changeType === 'move' ? body.proposedStart : null,
      note: typeof body.note === 'string' ? body.note.slice(0, 500) : '',
      ...(action === 'submit' ? { clientRequestId: body.clientRequestId, version: body.version } : {}),
    }
  }

  try {
    const session = parentSession(request)
    const holder = await session.verifiedHolder()
    if (!holder) return session.apply(fail(403), true)

    const result = await supabaseAdmin.rpc('parent_lesson_change_gateway', {
      p_tenant: tenant,
      p_login: holder.id,
      p_action: action,
      p_payload: payload,
    })
    if (result.error) return session.apply(mapRpcError(result.error))
    return session.apply(NextResponse.json({ ok: true, ...result.data }, { headers }))
  } catch {
    return fail(503, 'Unable to process this lesson change right now.')
  }
}
