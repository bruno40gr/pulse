import { parentCodesEnabled, parentCookies, parentSession } from '@/lib/parent-session'
import { NextResponse } from 'next/server'
import { getSupabaseAuthUserId } from '@/lib/request-context'
import { authorizeTenantRequest } from '@/lib/tenant-request'
import { supabaseAdmin } from '@/lib/supabase/admin'

const headers = { 'Cache-Control': 'private, no-store', Vary: 'Cookie, Authorization' }
const fail = (status: number) => NextResponse.json({ error: 'Parent portal unavailable.' }, { status, headers })

// The authenticated schedule RPC is the authority for the exact student scope.
// Never accept a student identifier from a query parameter.
async function attendance(tenant: string, students: { id: string }[]) {
  const ids = students.map(student => student.id)
  if (!ids.length) return []
  const { data, error } = await supabaseAdmin.rpc('parent_attendance_for_students', { p_tenant: tenant, p_students: ids })
  return error || !Array.isArray(data) ? null : data
}

export async function GET(request: Request) {
  if (process.env.ENABLE_PARENT_PORTAL !== 'true') return fail(404)
  const url = new URL(request.url)
  const tenant = url.searchParams.get('tenant')
  if (url.searchParams.size !== 1 || !tenant || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(tenant)) return fail(400)
  if (request.headers.get('sec-fetch-site') === 'cross-site' ||
      (request.headers.has('origin') && request.headers.get('origin') !== url.origin)) return fail(403)
  try {
    if (parentCodesEnabled() && parentCookies(request).length) {
      const session = parentSession(request)
      const holder = await session.verifiedHolder()
      if (!holder) return session.apply(fail(401), true)
      const { data, error } = await supabaseAdmin.rpc('parent_login_schedule', {
        p_tenant: tenant, p_login: holder.id,
      })
      if (error?.code === '42501') return session.apply(fail(403), true)
      if (error || !Array.isArray(data?.students) || !Array.isArray(data?.lessons)) return fail(503)
      return session.apply(NextResponse.json({ ...data, lessonHistory: await attendance(tenant, data.students), familyOnly: true, emailSession: true }, { headers }))
    }
    const access = await authorizeTenantRequest(request, { allowDemo: false })
    const actor = access.ok ? access.context : null
    if (!access.ok && (parentCodesEnabled() || access.status !== 403 || process.env.ENABLE_PARENT_ACCESS !== 'true')) return fail(access.status)
    if (access.ok && (!actor || actor.tenantId !== tenant || actor.authSource !== 'supabase' ||
        !actor.authUserId || actor.membershipStatus !== 'active')) return fail(403)
    const login = actor ? actor.authUserId : await getSupabaseAuthUserId(request)
    if (!login) return fail(401)
    const { data, error } = actor
      ? await supabaseAdmin.rpc('parent_portal_schedule', {
        p_tenant: tenant, p_member: actor.membershipId, p_login: login,
      })
      : await supabaseAdmin.rpc('parent_login_schedule', { p_tenant: tenant, p_login: login })
    if (error?.code === '42501') return fail(403)
    if (error || !data || !Array.isArray(data.students) || !Array.isArray(data.lessons)) return fail(503)
    return NextResponse.json({ ...data, lessonHistory: await attendance(tenant, data.students), familyOnly: !actor }, { headers })
  } catch { return fail(503) }
}
