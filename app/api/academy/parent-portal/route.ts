import { NextResponse } from 'next/server'
import { authorizeTenantRequest } from '@/lib/tenant-request'
import { supabaseAdmin } from '@/lib/supabase/admin'

const headers = { 'Cache-Control': 'private, no-store', Vary: 'Cookie, Authorization' }
const fail = (status: number) => NextResponse.json({ error: 'Parent portal unavailable.' }, { status, headers })

export async function GET(request: Request) {
  if (process.env.ENABLE_PARENT_PORTAL !== 'true') return fail(404)
  const url = new URL(request.url)
  const tenant = url.searchParams.get('tenant')
  if (url.searchParams.size !== 1 || !tenant || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(tenant)) return fail(400)
  if (request.headers.get('sec-fetch-site') === 'cross-site' ||
      (request.headers.has('origin') && request.headers.get('origin') !== url.origin)) return fail(403)
  const access = await authorizeTenantRequest(request, { allowDemo: false })
  if (!access.ok) return fail(access.status)
  const actor = access.context
  if (!actor || actor.tenantId !== tenant || actor.authSource !== 'supabase' ||
      !actor.authUserId || actor.membershipStatus !== 'active') return fail(403)
  try {
    const { data, error } = await supabaseAdmin.rpc('parent_portal_schedule', {
      p_tenant: tenant, p_member: actor.membershipId, p_login: actor.authUserId,
    })
    if (error?.code === '42501') return fail(403)
    if (error || !data || !Array.isArray(data.students) || !Array.isArray(data.lessons)) return fail(503)
    return NextResponse.json(data, { headers })
  } catch { return fail(503) }
}
