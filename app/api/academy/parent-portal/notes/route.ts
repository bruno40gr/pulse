import { NextResponse } from 'next/server'
import { parentCodesEnabled, parentCookies, parentSession } from '@/lib/parent-session'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { validatedNoteAttachments } from '@/lib/note-links'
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
  if (!body || !id(body.student)) return fail(400)
  const marking = body.action === 'read'
  if (marking) {
    if (Object.keys(body).some(key => !['action', 'student', 'note'].includes(key)) || !id(body.note)) return fail(400)
  } else if (Object.keys(body).some(key => !['student', 'note', 'text', 'links', 'reply_to'].includes(key)) ||
      (body.note !== undefined && !id(body.note)) ||
      (body.reply_to !== undefined && (!id(body.reply_to) || body.note !== undefined)) ||
      typeof body.text !== 'string' || !body.text.trim() || body.text.length > 5000 ||
      !Array.isArray(body.links)) return fail(400)
  const links = marking ? [] : validatedNoteAttachments(body.links)
  if (!links) return fail(400)
  try {
    const session = parentSession(request)
    const holder = await session.verifiedHolder()
    if (!holder) return session.apply(fail(403), true)
    if (marking) {
      const receipt = await supabaseAdmin.rpc('mark_parent_note_read', {
        p_tenant: tenant, p_login: holder.id, p_student: body.student, p_note: body.note,
      })
      if (receipt.error || !receipt.data) return fail(receipt.error?.code === '42501' ? 403 : 503)
      return session.apply(NextResponse.json({ read_at: receipt.data }, { headers }))
    }
    const saved = await supabaseAdmin.rpc('save_parent_note', {
      p_tenant: tenant, p_login: holder.id, p_student: body.student, p_note: body.note ?? null,
      p_text: body.text.trim(), p_links: links,
      ...(body.reply_to ? { p_reply_to: body.reply_to } : {}),
    })
    if (saved.error || !saved.data?.id) return fail(saved.error?.code === '42501' ? 403 : 503)
    return session.apply(NextResponse.json({ note: saved.data }, { headers }))
  } catch { return fail(503) }
}
