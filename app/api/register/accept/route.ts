import { NextResponse } from 'next/server'
import { createHash } from 'node:crypto'
import { supabaseAdmin } from '@/lib/supabase/admin'

const headers = { 'Cache-Control': 'private, no-store', Vary: 'Cookie' }
const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers })
const token = (value: unknown): value is string => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value)
const hash = (value: string) => createHash('sha256').update(value).digest('hex')
const refusal = (message: string) => message.includes('expired') ? [410, 'This invitation has expired. Ask the school to send a new one.'] : message.includes('withdrawn') ? [410, 'This invitation was withdrawn. Ask the school for a new one.'] : message.includes('already accepted') ? [409, 'This invitation has already been accepted.'] : [404, 'This invitation link is not valid.']

/** Public: the family reads the exact terms version before accepting. */
export async function GET(request: Request) {
  if (process.env.ENABLE_NATIVE_ENROLLMENT !== 'true') return reply({ error: 'Not found.' }, 404)
  const params = new URL(request.url).searchParams
  const values = [...params.getAll('token'), ...(request.headers.has('x-invitation') ? [request.headers.get('x-invitation')] : [])]
  if ([...params.keys()].some(key => key !== 'token') || values.length !== 1 || !token(values[0])) return reply({ error: 'Invitation link is not valid.' }, 400)
  try {
    const { data, error } = await supabaseAdmin.rpc('read_account_invitation', { p_token_hash: hash(values[0]) })
    if (error) { const [status, message] = refusal(String(error.message)); return reply({ error: message }, status as number) }
    if (!data || typeof data.terms_body !== 'string' || !data.terms_version || !data.terms_sha256) return reply({ error: 'Invitation requires review.' }, 503)
    return reply({ person_name: data.person_name, account_name: data.account_name, email: data.email, expires_at: data.expires_at, terms_version: data.terms_version, terms_body: data.terms_body, terms_sha256: data.terms_sha256 })
  } catch { return reply({ error: 'Invitation could not be loaded.' }, 503) }
}

/** Public: acceptance is recorded for this invitation only, by the person holding the link. */
export async function POST(request: Request) {
  if (process.env.ENABLE_NATIVE_ENROLLMENT !== 'true') return reply({ error: 'Not found.' }, 404)
  const origin = request.headers.get('origin')
  if (origin && origin !== new URL(request.url).origin) return reply({ error: 'Accept terms from the invitation link.' }, 403)
  try {
    const raw = await request.text()
    if (raw.length > 4000) return reply({ error: 'Invalid request.' }, 413)
    const body = JSON.parse(raw)
    if (!body || Object.keys(body).sort().join(',') !== 'token' || !token(body.token)) return reply({ error: 'Invitation link is not valid.' }, 400)
    const userAgent = (request.headers.get('user-agent') || '').trim().slice(0, 400)
    if (!userAgent) return reply({ error: 'Accept terms in a normal browser.' }, 400)
    const { data, error } = await supabaseAdmin.rpc('accept_family_terms', { p_token_hash: hash(body.token), p_user_agent: userAgent })
    if (error) { const [status, message] = refusal(String(error.message)); return reply({ error: message }, status as number) }
    if (!data || !data.accepted_at || data.terms_version === undefined) return reply({ error: 'Acceptance was not confirmed. Try the link again.' }, 503)
    return reply({ accepted_at: data.accepted_at, terms_version: data.terms_version, enrollments_updated: data.enrollments_updated ?? 0 })
  } catch { return reply({ error: 'Acceptance could not be recorded.' }, 503) }
}
