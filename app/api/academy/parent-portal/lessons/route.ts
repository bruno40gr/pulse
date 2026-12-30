import { NextResponse } from 'next/server'
import { parentCodesEnabled, parentCookies, parentSession } from '@/lib/parent-session'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { UUID_PATTERN } from '@/lib/band-creation-draft'

const headers = { 'Cache-Control': 'private, no-store', Vary: 'Cookie' }
const fail = (status: number) => NextResponse.json({ ok: false }, { status, headers })
const id = (value: unknown) => typeof value === 'string' && UUID_PATTERN.test(value)

export async function POST(request: Request) {
  if (!parentCodesEnabled() || process.env.ENABLE_PRIVATE_MAKEUPS !== 'true' || process.env.ENABLE_OPERATIONAL_CALENDAR_CORRECTIONS !== 'true') return fail(404)
  const url = new URL(request.url)
  const tenant = url.searchParams.get('tenant')
  if (request.headers.get('origin') !== url.origin || request.headers.get('sec-fetch-site') === 'cross-site' ||
      !parentCookies(request).length) return fail(403)
  if (url.searchParams.size !== 1 || !id(tenant) || request.headers.get('content-type')?.split(';')[0] !== 'application/json') return fail(400)
  const body = await request.json().catch(() => null)
  if (!body || Object.keys(body).some(key => !['action','lesson','version','start'].includes(key)) ||
      !id(body.lesson) || typeof body.version !== 'string' || !/^[a-f0-9]{64}$/.test(body.version) ||
      !['cancel','times','move'].includes(body.action)) return fail(400)
  const { start, action, lesson, version } = body
  if (action === 'cancel') {
    if (start !== undefined) return fail(400)
  } else {
    if (typeof start !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(start)) return fail(400)
    const instant = new Date(start + ':00Z')
    if (!Number.isFinite(instant.getTime()) || instant.toISOString().slice(0,16) !== start) return fail(400)
  }
  try {
    const session = parentSession(request)
    const { data, error } = await session.auth.getUser()
    if (error || !data.user) return session.apply(fail(403), true)
    const result = await supabaseAdmin.rpc('change_parent_lesson', {
      p_tenant: tenant, p_login: data.user.id, p_lesson: lesson, p_version: version, p_action: action, p_start: start ?? null,
    })
    if (result.error) return session.apply(fail(result.error.code === '42501' ? 403 :
      ['PT409','P0001','23P01'].includes(result.error.code) ? 409 : 503))
    if (action === 'times' ? !Array.isArray(result.data?.times) : result.data?.action !== action) return session.apply(fail(503))
    return session.apply(NextResponse.json(result.data, { headers }))
  } catch { return fail(503) }
}
