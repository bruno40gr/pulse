import { NextResponse } from 'next/server'
import { authorizeTenantRequest } from '@/lib/tenant-request'
import { PERMISSIONS } from '@/lib/permissions'
import { supabaseAdmin } from '@/lib/supabase/admin'
import type { SetupRecord } from '@/lib/school-setup-content'
import type { CalendarOccurrence } from '@/lib/academy/beta-academy-calendar'

const headers = { 'Cache-Control': 'private, no-store', Vary: 'Cookie, Authorization' }
const attendanceStatuses = new Set(['Present', 'No-show', 'Excused absence'])
const alias = (name: string) => {
  const value = name.trim().toLowerCase()
  if (value.includes('alto')) return 'alto saxophone'
  if (value.includes('kids n keys') || value === 'keys') return 'tiny keys'
  if (value.includes('rock city') || value === 'rock') return 'little rockers'
  if (value.includes('beat')) return 'beat making'
  if (value.startsWith('foundations of ')) return value.slice('foundations of '.length)
  return value
}
const clock = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`
const key = (occurrenceId: string, personId: string) => `${occurrenceId}:${personId}`
const occurrenceChunkSize = 100

async function readOccurrenceRows<T>(table: string, columns: string, tenantId: string, occurrenceIds: string[]): Promise<T[]> {
  const rows: T[] = []
  for (let index = 0; index < occurrenceIds.length; index += occurrenceChunkSize) {
    const { data, error } = await supabaseAdmin.from(table).select(columns).eq('tenant_id', tenantId).in('occurrence_id', occurrenceIds.slice(index, index + occurrenceChunkSize))
    if (error) throw error
    rows.push(...((data || []) as T[]))
  }
  return rows
}

type OccurrenceRow = Record<string, unknown> & {
  id?: string
  teacher_person_id?: string | null
  date?: string
  wall_start?: string
  duration_minutes?: number
  instrument?: string
  service_type?: string
  teacher_name?: string
  room?: string
  room_id?: string | null
  location_id?: string | null
  enrollment_id?: string | null
  status?: string
  student_person_ids?: string[]
  student_names?: string[]
}

/** A teacher sees only the operational lessons assigned to their own person record. */
export async function GET(request: Request) {
  const access = await authorizeTenantRequest(request, { permission: PERMISSIONS.staffRead, allowDemo: false })
  if (!access.ok) return NextResponse.json({ error: access.error }, { status: access.status, headers })
  if (!access.context) return NextResponse.json({ error: 'A staff account is required.' }, { status: 403, headers })
  const context = access.context
  const requestedTeacher = new URL(request.url).searchParams.get('teacher')?.trim() || ''
  if (requestedTeacher && requestedTeacher !== context.personId && !['owner', 'admin'].includes(context.roleKey)) {
    return NextResponse.json({ error: 'You can only open your own teaching day.' }, { status: 403, headers })
  }
  const teacherPersonId = requestedTeacher || context.personId
  try {
    const [{ data, error }, workspace] = await Promise.all([
      supabaseAdmin.rpc('read_school_calendar_occurrences', { p_tenant: access.tenantId }),
      supabaseAdmin.from('academy_workspaces').select('state').eq('tenant_id', access.tenantId).maybeSingle(),
    ])
    if (error) throw error
    const services: SetupRecord[] = workspace.data?.state?.setup?.services || []
    const rows = (Array.isArray(data) ? data : []).filter((row: OccurrenceRow) => row.teacher_person_id === teacherPersonId)
    const occurrences: CalendarOccurrence[] = rows.map((row: OccurrenceRow) => {
      const wall = String(row.wall_start || '')
      const start = wall.slice(11, 16)
      const duration = Number(row.duration_minutes) || 0
      const serviceId = services.find(service => alias(service.values.name) === alias(String(row.instrument || '')))?.id
      return {
        id: String(row.id),
        kind: 'lesson',
        date: String(row.date || wall.slice(0, 10)),
        start,
        end: clock(Number(start.slice(0, 2)) * 60 + Number(start.slice(3)) + duration),
        title: String(row.instrument || 'Lesson'),
        program: String(row.instrument || 'Lesson'),
        serviceType: String(row.service_type || 'private'),
        serviceId,
        teacherId: teacherPersonId,
        teacherName: String(row.teacher_name || ''),
        room: String(row.room || ''),
        roomId: row.room_id ? String(row.room_id) : undefined,
        locationId: row.location_id ? String(row.location_id) : undefined,
        studentIds: Array.isArray(row.student_person_ids) ? row.student_person_ids.map(String) : [],
        studentNames: Array.isArray(row.student_names) ? row.student_names.map(String) : [],
        enrollmentId: row.enrollment_id ? String(row.enrollment_id) : undefined,
        status: String(row.status || '').toLowerCase() === 'cancelled' ? 'Cancelled' : String(row.status || '').toLowerCase() === 'confirmed' ? 'Scheduled' : String(row.status || 'Scheduled'),
      }
    })
    const occurrenceIds = occurrences.map(item => item.id)
    const studentPersonIds = [...new Set(occurrences.flatMap(item => item.studentIds))]
    const [attendanceRows, noteRows, messageRows, studentResult] = await Promise.all([
      occurrenceIds.length
        ? readOccurrenceRows<{ occurrence_id: string; student_person_id: string; status: string; updated_at: string }>('operational_lesson_attendance', 'occurrence_id, student_person_id, status, updated_at', access.tenantId, occurrenceIds)
        : Promise.resolve([]),
      occurrenceIds.length
        ? readOccurrenceRows<{ occurrence_id: string; student_person_id: string; body: string; updated_at: string }>('operational_lesson_notes', 'occurrence_id, student_person_id, body, updated_at', access.tenantId, occurrenceIds)
        : Promise.resolve([]),
      occurrenceIds.length
        ? readOccurrenceRows<{ id: string; occurrence_id: string; student_person_id: string; account_id: string; channel: 'sms' | 'email'; body: string; updated_at: string }>('operational_lesson_message_drafts', 'id, occurrence_id, student_person_id, account_id, channel, body, updated_at', access.tenantId, occurrenceIds)
        : Promise.resolve([]),
      studentPersonIds.length
        ? supabaseAdmin.from('students').select('id, person_id, account_id').eq('tenant_id', access.tenantId).in('person_id', studentPersonIds)
        : Promise.resolve({ data: [], error: null }),
    ])
    if (studentResult.error) throw new Error('Teacher day records could not be read.')
    const accountIds = [...new Set((studentResult.data || []).map(row => row.account_id).filter(Boolean))]
    const accountsResult = accountIds.length
      ? await supabaseAdmin.from('accounts').select('id, name, email, phone').eq('tenant_id', access.tenantId).in('id', accountIds)
      : { data: [], error: null }
    if (accountsResult.error) throw new Error('Family records could not be read.')
    const accountsById = new Map((accountsResult.data || []).map(account => [account.id, account]))
    const studentsByPerson = new Map((studentResult.data || []).map(student => [student.person_id, student]))
    const accountsByPerson = Object.fromEntries(studentPersonIds.map(personId => {
      const student = studentsByPerson.get(personId)
      const account = student?.account_id ? accountsById.get(student.account_id) : null
      return [personId, account ? { id: account.id, name: account.name, email: account.email, phone: account.phone } : null]
    }))
    const attendance = Object.fromEntries(attendanceRows.map(row => [key(row.occurrence_id, row.student_person_id), row.status]))
    const notes = Object.fromEntries(noteRows.map(row => [key(row.occurrence_id, row.student_person_id), { body: row.body, updated_at: row.updated_at }]))
    const messages = messageRows.map(row => ({ ...row, status: 'draft' as const }))
    const canWriteNotes = context.roleKey === 'owner' || context.permissions.has(PERMISSIONS.notesManage)
    const canReadStudentContext = context.roleKey === 'owner' || context.permissions.has(PERMISSIONS.studentContextRead)
    return NextResponse.json({
      teacher_person_id: teacherPersonId,
      occurrences,
      attendance,
      notes,
      messages,
      accounts: accountsByPerson,
      permissions: {
        attendance: context.roleKey === 'owner' || context.permissions.has(PERMISSIONS.staffRead),
        notes: canWriteNotes,
        messages: context.roleKey === 'owner' || context.permissions.has(PERMISSIONS.communicationsSend),
        studentContext: canReadStudentContext,
        billing: context.roleKey === 'owner' || context.permissions.has(PERMISSIONS.billingRead),
        subscriptions: context.roleKey === 'owner' || context.permissions.has(PERMISSIONS.subscriptionsRead),
        scheduling: context.roleKey === 'owner' || context.permissions.has(PERMISSIONS.schedulingManage),
        families: context.roleKey === 'owner' || context.permissions.has(PERMISSIONS.familiesManage),
        previewTeacher: ['owner', 'admin'].includes(context.roleKey),
      },
    }, { headers })
  } catch (error) {
    console.error('[teacher-day][GET]', error instanceof Error ? error.message : error)
    return NextResponse.json({ error: 'The teaching day could not be loaded.' }, { status: 503, headers })
  }
}

export async function POST(request: Request) {
  const access = await authorizeTenantRequest(request, { permission: PERMISSIONS.staffRead, allowDemo: false })
  if (!access.ok) return NextResponse.json({ error: access.error }, { status: access.status, headers })
  if (!access.context) return NextResponse.json({ error: 'A staff account is required.' }, { status: 403, headers })
  const context = access.context
  try {
    const body = await request.json() as { action?: string; occurrence_id?: string; student_person_id?: string; status?: string; body?: string; channel?: 'sms' | 'email'; account_id?: string }
    const occurrenceId = typeof body.occurrence_id === 'string' ? body.occurrence_id : ''
    const studentPersonId = typeof body.student_person_id === 'string' ? body.student_person_id : ''
    if (!occurrenceId || !studentPersonId) return NextResponse.json({ error: 'Choose a lesson and participant.' }, { status: 400, headers })
    const { data: occurrence, error: occurrenceError } = await supabaseAdmin
      .from('operational_calendar_occurrences')
      .select('id, tenant_id, teacher_person_id')
      .eq('id', occurrenceId)
      .eq('tenant_id', access.tenantId)
      .maybeSingle()
    if (occurrenceError) throw occurrenceError
    if (!occurrence) return NextResponse.json({ error: 'The lesson is no longer available.' }, { status: 404, headers })
    if (!['owner', 'admin'].includes(context.roleKey) && occurrence.teacher_person_id !== context.personId) {
      return NextResponse.json({ error: 'You can only update your own lessons.' }, { status: 403, headers })
    }
    const { data: calendarRows, error: calendarError } = await supabaseAdmin.rpc('read_school_calendar_occurrences', { p_tenant: access.tenantId })
    if (calendarError) throw calendarError
    const row = (Array.isArray(calendarRows) ? calendarRows : []).find((item: OccurrenceRow) => item.id === occurrenceId)
    const roster = Array.isArray(row?.student_person_ids) ? row!.student_person_ids!.map(String) : []
    if (!row || !roster.includes(studentPersonId)) return NextResponse.json({ error: 'That student is not on this lesson.' }, { status: 409, headers })

    if (body.action === 'attendance') {
      const status = typeof body.status === 'string' ? body.status : ''
      if (!attendanceStatuses.has(status)) return NextResponse.json({ error: 'Choose a valid attendance outcome.' }, { status: 400, headers })
      const { data, error } = await supabaseAdmin.from('operational_lesson_attendance').upsert({
        tenant_id: access.tenantId,
        occurrence_id: occurrenceId,
        student_person_id: studentPersonId,
        status,
        marked_by_membership_id: context.membershipId,
        marked_by_person_id: context.personId,
        updated_at: new Date().toISOString(),
      }, { onConflict: 'tenant_id,occurrence_id,student_person_id' }).select('occurrence_id, student_person_id, status, updated_at').single()
      if (error?.code === 'PT409') {
        const message = error.message === 'Review booked makeup'
          ? 'This credit has a booked or completed makeup. Review that lesson before correcting attendance.'
          : error.message === 'Lesson has not started' || error.message === 'Replacement has not started'
            ? 'Wait until the lesson starts to record this attendance.'
            : 'Check the makeup credit and school policy before saving attendance.'
        return NextResponse.json({ error: message }, { status: 409, headers })
      }
      if (error) throw error
      return NextResponse.json({ attendance: data }, { headers })
    }

    if (body.action === 'note') {
      if (context.roleKey !== 'owner' && !context.permissions.has(PERMISSIONS.notesManage)) {
        return NextResponse.json({ error: 'You do not have permission to save lesson notes.' }, { status: 403, headers })
      }
      const note = typeof body.body === 'string' ? body.body.trim() : ''
      if (!note || note.length > 12000) return NextResponse.json({ error: 'Enter a lesson note of 1–12000 characters.' }, { status: 400, headers })
      const { data, error } = await supabaseAdmin.from('operational_lesson_notes').upsert({
        tenant_id: access.tenantId,
        occurrence_id: occurrenceId,
        student_person_id: studentPersonId,
        body: note,
        author_membership_id: context.membershipId,
        author_person_id: context.personId,
        updated_at: new Date().toISOString(),
      }, { onConflict: 'tenant_id,occurrence_id,student_person_id' }).select('occurrence_id, student_person_id, body, updated_at').single()
      if (error) throw error
      return NextResponse.json({ note: data }, { headers })
    }

    if (body.action === 'message') {
      if (context.roleKey !== 'owner' && !context.permissions.has(PERMISSIONS.communicationsSend)) {
        return NextResponse.json({ error: 'You do not have permission to save messages.' }, { status: 403, headers })
      }
      const channel = body.channel
      const accountId = typeof body.account_id === 'string' ? body.account_id : ''
      const draft = typeof body.body === 'string' ? body.body.trim() : ''
      if ((channel !== 'sms' && channel !== 'email') || !accountId || !draft || draft.length > 12000) {
        return NextResponse.json({ error: 'Choose a family, channel, and message of 1–12000 characters.' }, { status: 400, headers })
      }
      const { data: student, error: studentError } = await supabaseAdmin.from('students').select('account_id').eq('tenant_id', access.tenantId).eq('person_id', studentPersonId).maybeSingle()
      if (studentError) throw studentError
      if (!student || student.account_id !== accountId) return NextResponse.json({ error: 'That family is not linked to this student.' }, { status: 409, headers })
      const { data, error } = await supabaseAdmin.from('operational_lesson_message_drafts').insert({
        tenant_id: access.tenantId,
        occurrence_id: occurrenceId,
        student_person_id: studentPersonId,
        account_id: accountId,
        channel,
        body: draft,
        author_membership_id: context.membershipId,
        author_person_id: context.personId,
      }).select('id, occurrence_id, student_person_id, account_id, channel, body, updated_at').single()
      if (error) throw error
      return NextResponse.json({ message: { ...data, status: 'draft' } }, { headers })
    }
    return NextResponse.json({ error: 'Choose an attendance, lesson-note, or message update.' }, { status: 400, headers })
  } catch (error) {
    console.error('[teacher-day][POST]', error instanceof Error ? error.message : error)
    return NextResponse.json({ error: 'The teaching day update could not be saved.' }, { status: 503, headers })
  }
}
