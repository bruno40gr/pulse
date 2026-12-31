import { NextResponse } from 'next/server'
import { authorizeTenantRequest } from '@/lib/tenant-request'
import { PERMISSIONS } from '@/lib/permissions'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { UUID_PATTERN } from '@/lib/band-creation-draft'

const headers = { 'Cache-Control': 'private, no-store', Vary: 'Cookie, Authorization' }
const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers })
const isUuid = (value: unknown): value is string => typeof value === 'string' && UUID_PATTERN.test(value)

function mapStaffRpcError(error: { code?: string; message?: string }) {
  if (error.code === '42501') return reply({ error: 'You do not have permission to review lesson change requests.' }, 403)
  if (error.code === '22023') return reply({ error: error.message || 'Check the decision details.' }, 400)
  if (error.code === 'P0002') return reply({ error: 'Request not found.' }, 404)
  if (['PT409', 'P0001', '23P01'].includes(error.code || '')) {
    return reply({ error: error.message || 'That slot is no longer available or the request was already resolved.' }, 409)
  }
  return reply({ error: 'Unable to update this lesson change request.' }, 503)
}

export async function GET(request: Request) {
  const access = await authorizeTenantRequest(request, { permission: PERMISSIONS.staffRead, allowDemo: false })
  if (!access.ok) return reply({ error: access.error }, access.status)

  const result = await supabaseAdmin.rpc('staff_lesson_change_gateway', {
    p_tenant: access.tenantId,
    p_actor: access.context?.membershipId ?? null,
    p_auth_source: access.context?.authSource || 'supabase',
    p_action: 'list',
    p_payload: {},
  })
  if (result.error) return mapStaffRpcError(result.error)
  return reply({ ok: true, requests: Array.isArray(result.data?.requests) ? result.data.requests : [] })
}

export async function POST(request: Request) {
  const origin = request.headers.get('origin')
  if ((origin && origin !== new URL(request.url).origin) || request.headers.get('sec-fetch-site') === 'cross-site') {
    return reply({ error: 'Cross-origin request review is not allowed.' }, 403)
  }
  if (request.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() !== 'application/json') {
    return reply({ error: 'Use JSON.' }, 415)
  }
  const access = await authorizeTenantRequest(request, { permission: PERMISSIONS.schedulingManage, allowDemo: false })
  if (!access.ok) return reply({ error: access.error }, access.status)

  let body: Record<string, unknown>
  try { body = JSON.parse(await request.text()) } catch { return reply({ error: 'Invalid request.' }, 400) }

  const action = body.action === 'approve' ? 'approve' : body.action === 'decline' ? 'decline' : null
  if (!action || !isUuid(body.requestId)) return reply({ error: 'Choose a valid request and decision.' }, 400)
  const reason = typeof body.reason === 'string' ? body.reason.trim().slice(0, 500) : ''
  if (action === 'decline' && !reason) {
    return reply({ error: 'Add a short reason so the family knows why the original lesson remains.' }, 400)
  }

  const result = await supabaseAdmin.rpc('staff_lesson_change_gateway', {
    p_tenant: access.tenantId,
    p_actor: access.context?.membershipId ?? null,
    p_auth_source: access.context?.authSource || 'supabase',
    p_action: action,
    p_payload: { requestId: body.requestId, reason },
  })
  if (result.error) return mapStaffRpcError(result.error)
  return reply({ ok: true, request: result.data?.request ?? null })
}
