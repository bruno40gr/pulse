import { randomUUID } from 'node:crypto'
import { NextResponse } from 'next/server'
import { appendContactNote, toggleContactNoteCompletion } from '@/lib/contact-note-history'
import { resolveRequestTenant } from '@/lib/tenant-access'
import { validatedNoteAttachments } from '@/lib/note-links'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { PERMISSIONS } from '@/lib/permissions'

const DEFAULT_TENANT_ID = '00000000-0000-0000-0000-000000000001'

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const tenantAccess = await resolveRequestTenant(request, DEFAULT_TENANT_ID, { permission: PERMISSIONS.notesManage })
    if (!tenantAccess.ok) return NextResponse.json({ error: tenantAccess.error }, { status: tenantAccess.status })
    const { id } = await params
    const body = await request.json()
    const text = typeof body.text === 'string' ? body.text.trim() : ''
    const links = validatedNoteAttachments(body.links)
    const replyTo = body.reply_to
    if (!text || text.length > 12000 || !links || (replyTo !== undefined && (typeof replyTo !== 'string' || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(replyTo)))) {
      return NextResponse.json({ error: 'Check the note and attachments.' }, { status: 400 })
    }
    // The shared lane is only published for a real student. Other contact notes
    // retain their existing unclassified visibility.
    const { data: student, error: studentError } = await supabaseAdmin.from('students')
      .select('id, account_id').eq('tenant_id', tenantAccess.tenantId).eq('person_id', id).maybeSingle()
    if (studentError) throw studentError
    const role = tenantAccess.context?.roleKey
    if (role === 'teacher' || role === 'instructor') {
      const { data: occurrences, error } = await supabaseAdmin.rpc('read_school_calendar_occurrences', { p_tenant: tenantAccess.tenantId })
      if (error) throw error
      if (!student || !Array.isArray(occurrences) || !occurrences.some(row => row.teacher_person_id === tenantAccess.context?.personId && row.student_person_ids?.includes(id))) {
        return NextResponse.json({ error: 'Student not available.' }, { status: 403 })
      }
    }
    if (replyTo && !student?.account_id) return NextResponse.json({ error: 'Student not available.' }, { status: 404 })

    const note = {
      id: randomUUID(),
      text,
      timestamp: new Date().toISOString(),
      actor_name: tenantAccess.identity.displayName,
      actor_membership_id: tenantAccess.context?.membershipId || null,
      completed_at: null,
      ...(student?.account_id ? { audience: 'family' as const, family_account_id: student.account_id } : {}),
      ...(links.length ? { links } : {}),
      ...(replyTo ? { reply_to: replyTo } : {}),
    }
    const result = await appendContactNote({
      tenantId: tenantAccess.tenantId,
      contactId: id,
      field: 'student_notes_history',
      note,
    })
    if (!result) return NextResponse.json({ error: 'Contact not found.' }, { status: 404 })
    return NextResponse.json({ note: result.note, student_notes_history: result.history }, { status: 201 })
  } catch (error) {
    return NextResponse.json({ error: (error as Error).message }, { status: 500 })
  }
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const tenantAccess = await resolveRequestTenant(request, DEFAULT_TENANT_ID, { permission: PERMISSIONS.notesManage })
    if (!tenantAccess.ok) return NextResponse.json({ error: tenantAccess.error }, { status: tenantAccess.status })
    const { id } = await params
    const body = await request.json()
    const noteId = typeof body.note_id === 'string' ? body.note_id : undefined
    const timestamp = typeof body.timestamp === 'string' ? body.timestamp : undefined
    if (!noteId && !timestamp) return NextResponse.json({ error: 'A note identifier is required.' }, { status: 400 })

    const result = await toggleContactNoteCompletion({
      tenantId: tenantAccess.tenantId,
      contactId: id,
      field: 'student_notes_history',
      noteId,
      timestamp,
    })
    if (!result) return NextResponse.json({ error: 'Contact note not found.' }, { status: 404 })
    return NextResponse.json({ note: result.note, student_notes_history: result.history })
  } catch (error) {
    return NextResponse.json({ error: (error as Error).message }, { status: 500 })
  }
}
