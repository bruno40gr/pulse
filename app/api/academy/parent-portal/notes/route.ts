import { NextResponse } from 'next/server'
import { parentCodesEnabled, parentCookies, parentSession } from '@/lib/parent-session'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { toNoteAttachment } from '@/lib/academy/note-links'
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
  if (!body || Object.keys(body).some(key => !['student', 'note', 'text', 'links'].includes(key)) ||
      !id(body.student) || (body.note !== undefined && !id(body.note)) ||
      typeof body.text !== 'string' || !body.text.trim() || body.text.length > 5000 ||
      !Array.isArray(body.links) || body.links.length > 8) return fail(400)
  const links = []
  for (const link of body.links) {
    if (typeof link?.url !== 'string' || link.url.length > 2048 || !/^https?:\/\//i.test(link.url) || !URL.canParse(link.url)) return fail(400)
    links.push(toNoteAttachment(link.url))
  }
  try {
    const session = parentSession(request)
    const { data, error } = await session.auth.getUser()
    if (error || !data.user) return session.apply(fail(403), true)
    const saved = await supabaseAdmin.rpc('save_parent_note', {
      p_tenant: tenant, p_login: data.user.id, p_student: body.student, p_note: body.note ?? null,
      p_text: body.text.trim(), p_links: links,
    })
    if (saved.error || !saved.data?.id) return fail(saved.error?.code === '42501' ? 403 : 503)
    return session.apply(NextResponse.json({ note: saved.data }, { headers }))
  } catch { return fail(503) }
}
