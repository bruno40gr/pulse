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
  if (!body || typeof body.action !== 'string') return fail(400)
  const date = (day: string) => typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day) &&
    Number.isFinite(Date.parse(day)) && new Date(day).toISOString().startsWith(day)
  const size = Object.keys(body).length
  const valid = body.action === 'read' ? size === 1 : id(body.id) && (
    body.action === 'invoice' ? size === 6 && id(body.student) && date(body.from) && date(body.to) &&
      body.from <= body.to && ['Itemized invoice', 'Reimbursement', 'Tax records'].includes(body.purpose) :
    body.action === 'payer' ? size === 5 && id(body.student) && id(body.plan) && id(body.payer) :
    size === 2 && ['accept', 'decline', 'withdraw'].includes(body.action))
  if (!valid) return fail(400)
  try {
    const session = parentSession(request)
    const holder = await session.verifiedHolder()
    if (!holder) return session.apply(fail(403), true)
    const saved = await supabaseAdmin.rpc('family_billing', {
      p_tenant: tenant, p_login: holder.id, p_command: body,
    })
    if (saved.error) return session.apply(fail(saved.error.code === '23505' ? 409 : saved.error.code === '42501' ? 403 : saved.error.code?.startsWith('22') ? 400 : 503))
    if (!saved.data) return session.apply(fail(409))
    return session.apply(NextResponse.json(saved.data, { headers }))
  } catch { return fail(503) }
}
