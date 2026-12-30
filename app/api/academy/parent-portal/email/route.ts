import { NextResponse } from 'next/server'
import { parentCodesEnabled, parentSession } from '@/lib/parent-session'
import { supabaseAdmin } from '@/lib/supabase/admin'

const headers = { 'Cache-Control': 'private, no-store', Vary: 'Cookie' }
const reply = (status: number) => NextResponse.json({ ok: status < 400 }, { status, headers })

export async function POST(request: Request) {
  if (!parentCodesEnabled()) return reply(404)
  const url = new URL(request.url)
  const tenant = url.searchParams.get('tenant')
  if (request.headers.get('origin') !== url.origin || request.headers.get('sec-fetch-site') === 'cross-site') return reply(403)
  if (url.searchParams.size !== 1 || !tenant || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(tenant) ||
      request.headers.get('content-type')?.split(';')[0] !== 'application/json') return reply(400)
  const body = await request.json().catch(() => null)
  if (!body || typeof body !== 'object') return reply(400)
  const fields = Object.keys(body).sort().join(',')
  try {
    if (body.action === 'logout' && fields === 'action') {
      const session = parentSession(request)
      await session.auth.signOut({ scope: 'local' }).catch(() => undefined)
      return session.apply(reply(200), true)
    }
    const send = body.action === 'send'
    if (send ? fields !== 'action,email' : body.action !== 'verify' || fields !== 'action,code,email' ||
        typeof body.code !== 'string' || !/^\d{6,10}$/.test(body.code)) return reply(400)
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : ''
    if (email.length > 254 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return reply(400)
    const { data: allowed, error } = await supabaseAdmin.rpc('parent_email_attempt', {
      p_tenant: tenant, p_email: email, p_send: send,
    })
    if (error) return reply(503)
    if (allowed !== true) return reply(send ? 202 : 403)
    const session = parentSession(request)
    if (send) {
      // The grant was checked before first-time Auth registration. Keep the
      // same response for unknown addresses, rate limits and provider refusals.
      const { error: delivery } = await session.auth.signInWithOtp({ email, options: { shouldCreateUser: true } })
      if (delivery) console.warn('Parent code delivery unavailable', delivery.status)
      return reply(202)
    }
    const verified = await session.auth.verifyOtp({ email, token: body.code, type: 'email' })
    const user = verified.data.user
    if (verified.error || !verified.data.session || !user || user.email?.toLowerCase() !== email) return reply(403)
    const claim = await supabaseAdmin.rpc('claim_parent_portal', { p_tenant: tenant, p_login: user.id })
    if (claim.error || !claim.data) {
      await session.auth.signOut({ scope: 'local' }).catch(() => undefined)
      return reply(403)
    }
    return session.apply(reply(200))
  } catch { return reply(503) }
}
