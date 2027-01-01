import { NextResponse } from 'next/server'
import { authorizeTenantRequest } from '@/lib/tenant-request'
import { PERMISSIONS } from '@/lib/permissions'
import { validatedNoteAttachments } from '@/lib/note-links'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { createFamilyPreview } from '@/lib/academy/academy-family-preview'
import type { FamilyPreviewData, PreviewAccount } from '@/lib/academy/academy-family-preview'

const headers = { 'Cache-Control': 'private, no-store', Vary: 'Cookie, Authorization' }

type OccurrenceRow = { id?: string; teacher_person_id?: string | null; student_person_ids?: string[] }
type NoteRow = { id?: string; text?: string; timestamp?: string; actor_name?: string; actor_id?: string; audience?: 'family' | 'internal'; completed_at?: string | null; links?: unknown; reply_to?: string }

function note(note: NoteRow, audience: 'family' | 'internal') {
  return {
    id: String(note.id || crypto.randomUUID()),
    text: String(note.text || ''),
    timestamp: String(note.timestamp || new Date().toISOString()),
    actor_name: String(note.actor_name || 'Staff'),
    ...(note.actor_id ? { actor_id: String(note.actor_id) } : {}),
    audience: audience === 'internal' ? 'internal' as const : note.audience,
    links: validatedNoteAttachments(note.links) || [],
    ...(note.reply_to ? { reply_to: note.reply_to } : {}),
    ...(note.completed_at ? { completed_at: note.completed_at } : {}),
  }
}

/** Minimal teacher-scoped student context. It never returns billing, subscription, scheduling or family-management data. */
export async function GET(request: Request) {
  const access = await authorizeTenantRequest(request, { permission: PERMISSIONS.studentContextRead, allowDemo: false })
  if (!access.ok) return NextResponse.json({ error: access.error }, { status: access.status, headers })
  if (!access.context) return NextResponse.json({ error: 'A staff account is required.' }, { status: 403, headers })
  const context = access.context
  const canReadNotes = context.roleKey === 'owner' || context.permissions.has(PERMISSIONS.notesRead)
  const canWriteNotes = context.roleKey === 'owner' || context.permissions.has(PERMISSIONS.notesManage)
  const studentPersonId = new URL(request.url).searchParams.get('student_person_id')?.trim() || ''
  if (!studentPersonId) return NextResponse.json({ error: 'Choose a student.' }, { status: 400, headers })
  try {
    const [{ data: calendarRows, error: calendarError }, studentResult, accountHolderResult] = await Promise.all([
      supabaseAdmin.rpc('read_school_calendar_occurrences', { p_tenant: access.tenantId }),
      supabaseAdmin.from('students').select('id, person_id, account_id, person:people(id, first_name, last_name, email, phone, notes_history, student_notes_history)').eq('tenant_id', access.tenantId).eq('person_id', studentPersonId).maybeSingle(),
      supabaseAdmin.from('account_holders').select('account_id, person_id, relationship, is_primary').eq('tenant_id', access.tenantId).order('is_primary', { ascending: false }),
    ])
    if (calendarError || studentResult.error || accountHolderResult.error) throw new Error('Student context could not be read.')
    const student = studentResult.data
    const person = Array.isArray(student?.person) ? student.person[0] : student?.person
    if (!student || !person) return NextResponse.json({ error: 'Student not found.' }, { status: 404, headers })
    const row = (Array.isArray(calendarRows) ? calendarRows as OccurrenceRow[] : []).find(item => item.student_person_ids?.includes(studentPersonId) && (['owner', 'admin'].includes(context.roleKey) || item.teacher_person_id === context.personId))
    if (!row) return NextResponse.json({ error: 'This student is not on your teaching day.' }, { status: 403, headers })
    const { data: account } = await supabaseAdmin.from('accounts').select('id, name, email, phone').eq('tenant_id', access.tenantId).eq('id', student.account_id || '').maybeSingle()
    const holder = (accountHolderResult.data || []).find(item => item.account_id === student.account_id)
    const holderPerson = holder?.person_id ? (await supabaseAdmin.from('people').select('id, first_name, last_name, email').eq('tenant_id', access.tenantId).eq('id', holder.person_id).maybeSingle()).data : null
    const accountId = account?.id || student.account_id || `account:${student.id}`
    const holderId = holder?.person_id || accountId
    const accountRecord: PreviewAccount = {
      id: accountId,
      name: account?.name || `${person.first_name || ''} ${person.last_name || ''}`.trim() || 'Student account',
      holderId,
      holderName: holderPerson ? `${holderPerson.first_name || ''} ${holderPerson.last_name || ''}`.trim() : account?.name || 'Account holder',
      email: account?.email || person.email || '',
      studentIds: [student.id],
    }
    const base = createFamilyPreview()
    const studentNotes = canReadNotes && Array.isArray(person.student_notes_history) ? person.student_notes_history as NoteRow[] : []
    const internalNotes = canReadNotes && Array.isArray(person.notes_history) ? person.notes_history as NoteRow[] : []
    const data: FamilyPreviewData = {
      ...base,
      accounts: [accountRecord],
      students: [{
        id: student.id,
        firstName: person.first_name || '',
        lastName: person.last_name || '',
        email: person.email || '',
        phone: person.phone || '',
        family: [],
        communicationContactId: holderId,
        enrollments: [],
        notes: studentNotes.map(item => note(item, 'family')),
        messages: [],
      }],
      lessons: [],
      cards: [],
      invoices: [],
      payments: [],
      paymentAttempts: [],
      paymentRefunds: [],
      billingArrangements: [],
      billingDrafts: [],
      contacts: [],
      calendarBookings: [],
    }
    return NextResponse.json({
      contact: {
        id: person.id, student_id: student.id, first_name: person.first_name || '', last_name: person.last_name || '',
        phone: person.phone, email: person.email, is_student: true, client_status: '', opted_out: false,
        last_attended: null, notes: null, family_name: null, custom_fields: {},
        account_holder_name: accountRecord.holderName, account_holder_email: account?.email || null,
        account_holder_phone: account?.phone || null, student_notes_history: studentNotes, notes_history: internalNotes,
      },
      data,
      notes: internalNotes.length ? { [`${student.id}:internal`]: internalNotes.map(item => note(item, 'internal')) } : {},
      canReadNotes,
      canWriteNotes,
    }, { headers })
  } catch (error) {
    console.error('[teacher-day][student]', error instanceof Error ? error.message : error)
    return NextResponse.json({ error: 'The student context could not be loaded.' }, { status: 503, headers })
  }
}
