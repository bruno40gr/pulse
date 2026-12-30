import { NextResponse } from 'next/server'
import { parentCodesEnabled, parentCookies, parentSession } from '@/lib/parent-session'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { UUID_PATTERN } from '@/lib/band-creation-draft'

const headers = { 'Cache-Control': 'private, no-store', Vary: 'Cookie' }
const fail = (status: number) => NextResponse.json({ ok: false }, { status, headers })
const id = (value: unknown) => typeof value === 'string' && UUID_PATTERN.test(value)

export async function POST(request: Request) {
  if (!parentCodesEnabled()) return fail(404)
  const url = new URL(request.url)
  const tenant = url.searchParams.get('tenant')
  if (request.headers.get('origin') !== url.origin || request.headers.get('sec-fetch-site') === 'cross-site' ||
      !parentCookies(request).length) return fail(403)
  if (url.searchParams.size !== 1 || !id(tenant) || request.headers.get('content-type')?.split(';')[0] !== 'application/json') return fail(400)
  const body = await request.json().catch(() => null)
  const fields = ['firstName','lastName','phone','birthday']
  const valid = (value: Record<string, unknown>) => value && Object.keys(value).length === fields.length &&
    fields.every(key => typeof value[key] === 'string' && value[key].length <= 200)
  if (!body || Object.keys(body).length !== 2 || !valid(body.before) || !valid(body.contact)) return fail(400)
  const { firstName, lastName, phone, birthday } = body.contact
  if (!firstName.trim() || !lastName.trim() || firstName.length > 100 || lastName.length > 100 || phone.length > 40 ||
      (birthday && !/^\d{4}-\d{2}-\d{2}$/.test(birthday))) return fail(400)
  try {
    const session = parentSession(request)
    const { data, error } = await session.auth.getUser()
    if (error || !data.user) return session.apply(fail(403), true)
    const saved = await supabaseAdmin.rpc('save_parent_contact', {
      p_tenant: tenant, p_login: data.user.id, p_before: body.before, p_contact: body.contact,
    })
    if (saved.error) return session.apply(fail(saved.error.code === '42501' ? 403 : saved.error.code?.startsWith('22') ? 400 : 503))
    if (saved.data !== true) return session.apply(fail(409))
    return session.apply(NextResponse.json({ ok: true }, { headers }))
  } catch { return fail(503) }
}
