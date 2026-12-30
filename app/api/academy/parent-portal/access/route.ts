import { NextResponse } from 'next/server'
import { authorizeTenantRequest } from '@/lib/tenant-request'
import { supabaseAdmin } from '@/lib/supabase/admin'

const headers = { 'Cache-Control': 'private, no-store', Vary: 'Cookie, Authorization' }
const fail = (status: number) => NextResponse.json({ error: 'Family access could not be updated.' }, { status, headers })
const id = (s: unknown) => typeof s === 'string' && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(s)

export async function POST(request: Request) {
  if (process.env.ENABLE_PARENT_PORTAL !== 'true' || process.env.ENABLE_PARENT_ACCESS !== 'true') return fail(404)
  const url = new URL(request.url)
  const tenant = url.searchParams.get('tenant')
  if (request.headers.get('origin') !== url.origin || request.headers.get('sec-fetch-site') === 'cross-site') return fail(403)
  if (url.searchParams.size !== 1 || !id(tenant) || request.headers.get('content-type')?.split(';')[0] !== 'application/json') return fail(400)
  const access = await authorizeTenantRequest(request, { allowDemo: false })
  if (!access.ok) return fail(access.status)
  const actor = access.context
  if (!actor || actor.tenantId !== tenant || actor.authSource !== 'supabase' || !actor.authUserId ||
      actor.membershipStatus !== 'active' || !['owner', 'admin'].includes(actor.roleKey)) return fail(403)
  const body = await request.json().catch(() => null)
  if (!body || Object.keys(body).sort().join(',') !== 'account,action,expected,holder' ||
      !id(body.account) || !id(body.holder) || !['approve', 'revoke'].includes(body.action) ||
      (body.action === 'approve' ? typeof body.expected !== 'string' || !body.expected : !id(body.expected))) return fail(400)
  try {
    const { data, error } = await supabaseAdmin.rpc('manage_parent_portal_access', {
      p_tenant: tenant, p_member: actor.membershipId, p_login: actor.authUserId,
      p_action: body.action, p_expected: body.expected, p_account: body.account, p_holder: body.holder,
    })
    if (error?.code === '42501') return fail(403)
    if (error?.code === 'PT409' || error?.code === '23505') return fail(409)
    if (error || !data) return fail(503)
    return NextResponse.json({ approved: body.action === 'approve' }, { headers })
  } catch { return fail(503) }
}
