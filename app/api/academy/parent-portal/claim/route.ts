import { NextResponse } from 'next/server'
import { getSupabaseAuthUserId } from '@/lib/request-context'
import { supabaseAdmin } from '@/lib/supabase/admin'

const headers = { 'Cache-Control': 'private, no-store', Vary: 'Cookie' }
const fail = (status: number) => NextResponse.json({ error: 'Family access could not be verified.' }, { status, headers })

export async function POST(request: Request) {
  if (process.env.ENABLE_PARENT_EMAIL_CODES === 'true' || process.env.ENABLE_PARENT_PORTAL !== 'true' || process.env.ENABLE_PARENT_ACCESS !== 'true') return fail(404)
  const url = new URL(request.url)
  if (request.headers.get('origin') !== url.origin || request.headers.get('sec-fetch-site') === 'cross-site') return fail(403)
  const tenant = url.searchParams.get('tenant')
  if (request.body || url.searchParams.size !== 1 || !tenant ||
      !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(tenant)) return fail(400)
  try {
    const login = await getSupabaseAuthUserId(request)
    if (!login) return fail(401)
    const { data, error } = await supabaseAdmin.rpc('claim_parent_portal', { p_tenant: tenant, p_login: login })
    if (error?.code === '42501') return fail(403)
    if (error || !data) return fail(503)
    return NextResponse.json({ approved: true }, { headers })
  } catch { return fail(503) }
}
