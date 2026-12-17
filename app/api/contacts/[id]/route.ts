/* eslint-disable @typescript-eslint/no-explicit-any -- TODO(contacts): joined Supabase rows are
   untyped here and the account relation is inferred as both object and array; typing these
   callbacks properly needs a verified row contract, tracked separately from this UI work. */
import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { enrichDemoContact } from '@/lib/demo-contact-enrichment'
import { isNonStudentBooking } from '@/lib/contact-kind'
import { getAccessScope, getRequestActor } from '@/lib/access'
import { requirePermission } from '@/lib/request-context'
import { PERMISSIONS } from '@/lib/permissions'
import { createDetailRequestTiming } from '@/lib/detail-request-timing'
import { getDurationMs } from '@/lib/request-runtime'
import { contactSubscriptions, currentStudentEnrollments, type SubscriptionTeacher } from '@/lib/contact-subscriptions'
import { isCurrentEnrollment } from '@/lib/current-enrollment'
import { currentSubscriptionTeacher } from '@/lib/current-subscription-teacher'

const DEFAULT_TENANT_ID = '00000000-0000-0000-0000-000000000001'

async function authorizeContactRead(request: Request, tenantId: string) {
  const actor = await getRequestActor(request)
  const scope = getAccessScope(actor)
  if (scope.kind === 'demo') return scope.tenantId === tenantId
    ? { ok: true as const, canReadNotes: true } : { ok: false as const, status: 403, error: 'You do not have access to this account.' }
  const access = await requirePermission(request, tenantId, PERMISSIONS.contactsRead)
  if (!access.ok) return access
  return { ok: true as const, canReadNotes: access.context.roleKey === 'owner' || access.context.permissions.has(PERMISSIONS.notesRead) || access.context.permissions.has(PERMISSIONS.notesManage) }
}

/** Demo labs keep their existing editing path; staff sessions must hold the permission. */
async function authorizeContactWrite(request: Request, tenantId: string) {
  const actor = await getRequestActor(request)
  const scope = getAccessScope(actor)
  if (scope.kind === 'demo') return scope.tenantId === tenantId
    ? { ok: true as const, context: null } : { ok: false as const, status: 403, error: 'You do not have access to this account.' }
  const access = await requirePermission(request, tenantId, PERMISSIONS.contactsManage)
  if (!access.ok) return access
  return { ok: true as const, context: access.context }
}

interface InstructorEnrollmentRow {
  id: string
  status?: string | null
  custom_fields?: Record<string, unknown> | null
  instrument: string | null
  service_type: string | null
  lesson_day: string | null
  lesson_time: string | null
  student: {
    client_status: string | null
    person: {
      id: string
      first_name: string | null
      last_name: string | null
    } | Array<{
      id: string
      first_name: string | null
      last_name: string | null
    }> | null
  } | Array<{
    client_status: string | null
    person: {
      id: string
      first_name: string | null
      last_name: string | null
    } | Array<{
      id: string
      first_name: string | null
      last_name: string | null
    }> | null
  }> | null
}

interface ActiveInstructorStudent {
  enrollment_id: string
  person_id: string
  name: string
  client_status: string
  instrument: string | null
  service_type: string | null
  lesson_day: string | null
  lesson_time: string | null
}

async function getActiveInstructorStudents(instructorPersonId: string, tenantId: string) {
  const { data, error } = await supabaseAdmin
    .from('enrollments')
    .select(`
      id, status, custom_fields, instrument, service_type, lesson_day, lesson_time,
      student:students (
        client_status,
        person:people ( id, first_name, last_name )
      )
    `)
    .eq('instructor_person_id', instructorPersonId)
    .eq('tenant_id', tenantId)

  if (error) throw error

  return ((data || []) as InstructorEnrollmentRow[])
    .filter(isCurrentEnrollment)
    .map((enrollment): ActiveInstructorStudent | null => {
      const student = Array.isArray(enrollment.student) ? enrollment.student[0] : enrollment.student
      const studentPerson = Array.isArray(student?.person) ? student.person[0] : student?.person
      const clientStatus = student?.client_status ?? null
      const name = studentPerson ? `${studentPerson.first_name || ''} ${studentPerson.last_name || ''}`.trim() : ''

      if (
        !studentPerson?.id ||
        !name ||
        (clientStatus !== 'active' && clientStatus !== 'member')
      ) {
        return null
      }

      return {
        enrollment_id: enrollment.id,
        person_id: studentPerson.id,
        name,
        client_status: clientStatus,
        instrument: enrollment.instrument ?? null,
        service_type: enrollment.service_type ?? null,
        lesson_day: enrollment.lesson_day ?? null,
        lesson_time: enrollment.lesson_time ?? null,
      }
    })
    .filter((student): student is ActiveInstructorStudent => student !== null)
    .sort((a, b) => a.name.localeCompare(b.name))
}

async function subscriptionTeachers(student: { enrollments?: { instructor_person_id?: string | null }[] }, tenantId: string) {
  const ids = [...new Set((student.enrollments ?? []).map(entry => entry.instructor_person_id).filter((id): id is string => Boolean(id)))]
  if (!ids.length) return new Map<string, SubscriptionTeacher>()
  const { data, error } = await supabaseAdmin.from('people')
    .select('id, first_name, last_name, phone, email, custom_fields')
    .eq('tenant_id', tenantId).in('id', ids)
  if (error) throw error
  return new Map<string, SubscriptionTeacher>((data ?? []).map(person => [person.id, person]))
}

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { requestLog, timings, measure, responseHeaders } = createDetailRequestTiming(request)
  const { id } = await params

  const tryFetch = async (useNewJoins: boolean) => {
    const selectClause = useNewJoins
      ? `
        *,
        students (
          id, client_status, last_attended, message_routing, is_minor, account_id,
          accounts ( name, phone, email ),
          student_accounts (
            relationship,
            is_primary,
            accounts ( id, name, phone, email )
          ),
          enrollments (
            id, status, instrument, service_type, lesson_day, lesson_time, plan_name, session_name, custom_fields, instructor_person_id
          )
        )
      `
      : `
        *,
        students (
          id, client_status, last_attended, message_routing, is_minor, account_id,
          accounts ( name, phone, email ),
          enrollments ( id, status, instrument, service_type, lesson_day, lesson_time, plan_name, session_name, custom_fields, instructor_person_id )
        )
      `

    return supabaseAdmin
      .from('people')
      .select(selectClause)
      .eq('id', id)
      .single()
  }

  try {
    let result = await measure('record', () => tryFetch(true))

    // If the new query failed because tables don't exist, fall back
    if (result.error && (
      result.error.message?.includes('student_accounts') ||
      result.error.message?.includes('staff') ||
      result.error.code === 'PGRST200'
    )) {
      console.warn('New joins not available yet, falling back to legacy query:', result.error.message)
      result = await measure('legacy_record', () => tryFetch(false))
    }

    const { data: person, error } = result
    if (error) throw error
    if (!person) return NextResponse.json({ error: 'Not found' }, { status: 404, headers: responseHeaders() })

    const access = await measure('access', () => authorizeContactRead(request, person.tenant_id))
    if (!access.ok) return NextResponse.json({ error: access.error }, { status: access.status, headers: responseHeaders() })

    const student = (person as any).students?.[0] || {}
    const account = student.accounts || {}
    const enrollment = currentStudentEnrollments(student.enrollments)[0] || {}
    const teachers = await measure('subscriptions', () => subscriptionTeachers(student, person.tenant_id))

    // Detect if this person is an instructor (staff) so they can be edited and sunset like a contact.
    const { data: ownInstructor } = await measure('instructor', () => supabaseAdmin
      .from('instructors')
      .select('id')
      .eq('person_id', person.id)
      .eq('tenant_id', person.tenant_id)
      .maybeSingle())
    const staffId = ownInstructor?.id ?? null
    const isInstructor = !!staffId
    const isActive = (person.custom_fields?.staff_status ?? 'active') !== 'sunset'
    const activeStudents = isInstructor ? await measure('students', () => getActiveInstructorStudents(person.id, person.tenant_id)) : []

    // Build account_holders array from student_accounts
    const studentAccounts = student.student_accounts ?? []
    const accountHolders = studentAccounts.map((sa: any) => ({
      name: sa.accounts?.name ?? null,
      phone: sa.accounts?.phone ?? null,
      email: sa.accounts?.email ?? null,
      relationship: sa.relationship ?? null,
      is_primary: sa.is_primary ?? false,
    }))

    // If no student_accounts yet (pre-migration), fall back to single account
    if (accountHolders.length === 0 && account.name) {
      accountHolders.push({
        name: account.name,
        phone: account.phone,
        email: account.email,
        relationship: null,
        is_primary: true,
      })
    }

    const instructor = teachers.get(enrollment.instructor_person_id ?? '')
    const nonStudentBooking = !currentStudentEnrollments(student.enrollments).length && isNonStudentBooking(student.enrollments?.[0])
    const instructorInfo = currentSubscriptionTeacher(instructor) ? {
      staff_id: null,
      person_id: instructor!.id,
      name: currentSubscriptionTeacher(instructor),
      phone: instructor!.phone ?? null,
      email: instructor!.email ?? null,
    } : null

    console.info('[contacts][detail]', {
      requestId: requestLog.requestId,
      timings,
      durationMs: getDurationMs(requestLog.startedAt),
    })
    return NextResponse.json(enrichDemoContact({
      id: person.id,
      profile_enrollments: contactSubscriptions(student.enrollments, teachers),
      profile_ended_enrollments: contactSubscriptions(student.enrollments, teachers, true),
      student_id: nonStudentBooking ? null : (student.id ?? null),
      account_id: nonStudentBooking ? null : (student.account_id ?? null),
      is_student: !nonStudentBooking && Boolean(student.id),
      tenant_id: person.tenant_id,
      first_name: person.first_name,
      last_name: person.last_name,
      phone: person.phone,
      email: person.email,
      date_of_birth: person.date_of_birth,
      opted_out: person.opted_out,
      client_status: student.client_status || 'active',
      last_attended: student.last_attended,
      message_routing: nonStudentBooking ? 'student' : (student.message_routing || 'student'),
      is_minor: nonStudentBooking ? false : (student.is_minor ?? false),
      account_holder_name: nonStudentBooking ? null : account.name,
      account_holder_phone: nonStudentBooking ? null : account.phone,
      account_holder_email: nonStudentBooking ? null : account.email,
      family_name: nonStudentBooking ? null : account.name,
      account_holders: nonStudentBooking ? [] : accountHolders,
      instructor: instructorInfo,
      staff_id: staffId,
      is_active: isActive,
      active_students: activeStudents,
      notes_history: access.canReadNotes ? person.notes_history || [] : [],
      student_notes_history: access.canReadNotes ? person.student_notes_history || [] : [],
      custom_fields: {
        ...person.custom_fields,
        ...enrollment.custom_fields,
        contact_kind: isInstructor ? 'instructor' : (nonStudentBooking ? 'booking' : 'student'),
        instrument: enrollment.instrument,
        service_type: enrollment.service_type,
        lesson_day: enrollment.lesson_day,
        lesson_time: enrollment.lesson_time,
        plan_name: enrollment.plan_name,
        session_name: enrollment.session_name,
        band_name: enrollment.custom_fields?.band_name || person.custom_fields?.band_name,
      },
    }), { headers: responseHeaders() })
  } catch (error) {
    console.error('[contacts][detail]', { requestId: requestLog.requestId, timings, durationMs: getDurationMs(requestLog.startedAt) })
    return NextResponse.json({ error: (error as Error).message }, { status: 500, headers: responseHeaders() })
  }
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  try {
    const body = await request.json().catch(() => null)
    if (!body || typeof body !== 'object' || Array.isArray(body)) return NextResponse.json({ error: 'Invalid contact update.' }, { status: 400 })

    const { data: existing } = await supabaseAdmin.from('people').select('tenant_id').eq('id', id).maybeSingle()
    if (!existing) return NextResponse.json({ error: 'Not found' }, { status: 404 })
    const access = await authorizeContactWrite(request, existing.tenant_id)
    if (!access.ok) return NextResponse.json({ error: access.error }, { status: access.status })
    const canEditNotes = !access.context || access.context.roleKey === 'owner' || access.context.permissions.has(PERMISSIONS.notesManage)
    const canReadNotes = !access.context || access.context.roleKey === 'owner' || access.context.permissions.has(PERMISSIONS.notesRead) || access.context.permissions.has(PERMISSIONS.notesManage)
    if (('notes_history' in body || 'student_notes_history' in body) && !canEditNotes) {
      return NextResponse.json({ error: 'You do not have permission to edit notes.' }, { status: 403 })
    }

    // Split fields by destination table
    const personFields = ['first_name', 'last_name', 'phone', 'email', 'date_of_birth',
                         'opted_out', 'notes_history', 'student_notes_history', 'custom_fields']
    const studentFields = ['client_status', 'last_attended', 'message_routing', 'is_minor', 'account_id']
    const enrollmentFields = ['band_name', 'instrument', 'service_type', 'lesson_day', 'lesson_time',
                              'plan_name', 'session_name', 'instructor', 'instructor_id']

    const personUpdate = Object.fromEntries(
      Object.entries(body).filter(([k]) => personFields.includes(k))
    )
    const studentUpdate = Object.fromEntries(
      Object.entries(body).filter(([k]) => studentFields.includes(k))
    )
    const enrollmentUpdate = Object.fromEntries(
      Object.entries(body).filter(([k]) => enrollmentFields.includes(k))
    )

    // Sunset/offboard support for instructors: persist staff_status on the person's custom_fields.
    if (typeof body.is_active === 'boolean') {
      const { data: existingPerson } = await supabaseAdmin
        .from('people')
        .select('custom_fields')
        .eq('id', id)
        .maybeSingle()
      const existingCustom = (existingPerson?.custom_fields as Record<string, any>) || {}
      personUpdate.custom_fields = {
        ...existingCustom,
        ...(personUpdate.custom_fields || {}),
        staff_status: body.is_active ? 'active' : 'sunset',
      }
    }

    // Update person
    if (Object.keys(personUpdate).length > 0) {
      const { data: updatedPerson, error } = await supabaseAdmin.from('people')
        .update({ ...personUpdate, updated_at: new Date().toISOString() })
        .eq('id', id).eq('tenant_id', existing.tenant_id).select('id').maybeSingle()
      if (error) throw error
      if (!updatedPerson) return NextResponse.json({ error: 'Not found' }, { status: 404 })
    }

    // Update student
    if (Object.keys(studentUpdate).length > 0) {
      const { error } = await supabaseAdmin.from('students')
        .update(studentUpdate)
        .eq('person_id', id).eq('tenant_id', existing.tenant_id)
      if (error) throw error
    }

    // Update enrollment custom_fields
    if (Object.keys(enrollmentUpdate).length > 0) {
      const { data: student, error: studentError } = await supabaseAdmin
        .from('students')
        .select('id')
        .eq('person_id', id)
        .eq('tenant_id', existing.tenant_id)
        .maybeSingle()
      if (studentError) throw studentError

      if (student) {
        const { data: enrollment, error: enrollmentError } = await supabaseAdmin
          .from('enrollments')
          .select('id, custom_fields')
          .eq('student_id', student.id)
          .maybeSingle()
        if (enrollmentError) throw enrollmentError

        if (enrollment) {
          // Separate instructor_id from custom_fields
          const { instructor_id, ...customFieldUpdates } = enrollmentUpdate

          const updatePayload: any = {
            custom_fields: { ...enrollment.custom_fields, ...customFieldUpdates },
          }

          if (instructor_id !== undefined) {
            updatePayload.instructor_id = instructor_id
          }

          const { error } = await supabaseAdmin.from('enrollments')
            .update(updatePayload)
            .eq('id', enrollment.id)
          if (error) throw error
        }
      }
    }

    // Return the same subscription contract as GET after contact updates.
    const { data: person } = await supabaseAdmin
      .from('people')
      .select(`
        *,
        students (
          id, client_status, last_attended, message_routing, is_minor, account_id,
          accounts ( name, phone, email ),
          enrollments ( id, status, instrument, service_type, lesson_day, lesson_time, plan_name, session_name, custom_fields, instructor_person_id )
        )
      `)
      .eq('id', id)
      .single()

    if (!person) throw new Error('Person not found')

    const student = (person as any).students?.[0] || {}
    const account = student.accounts || {}
    const enrollment = currentStudentEnrollments(student.enrollments)[0] || {}
    const teachers = await subscriptionTeachers(student, person.tenant_id)

    // Detect if this person is an instructor (staff) so they can be edited and sunset like a contact.
    const { data: ownInstructor } = await supabaseAdmin
      .from('instructors')
      .select('id')
      .eq('person_id', person.id)
      .eq('tenant_id', person.tenant_id)
      .maybeSingle()
    const staffId = ownInstructor?.id ?? null
    const isInstructor = !!staffId
    const isActive = (person.custom_fields?.staff_status ?? 'active') !== 'sunset'
    const activeStudents = isInstructor ? await getActiveInstructorStudents(person.id, person.tenant_id) : []

    // Build account_holders array
    const studentAccounts = student.student_accounts ?? []
    const accountHolders = studentAccounts.map((sa: any) => ({
      name: sa.accounts?.name ?? null,
      phone: sa.accounts?.phone ?? null,
      email: sa.accounts?.email ?? null,
      relationship: sa.relationship ?? null,
      is_primary: sa.is_primary ?? false,
    }))

    if (accountHolders.length === 0 && account.name) {
      accountHolders.push({
        name: account.name,
        phone: account.phone,
        email: account.email,
        relationship: null,
        is_primary: true,
      })
    }

    const instructor = teachers.get(enrollment.instructor_person_id ?? '')
    const nonStudentBooking = !currentStudentEnrollments(student.enrollments).length && isNonStudentBooking(student.enrollments?.[0])
    const instructorInfo = currentSubscriptionTeacher(instructor) ? {
      staff_id: null,
      person_id: instructor!.id,
      name: currentSubscriptionTeacher(instructor),
      phone: instructor!.phone ?? null,
      email: instructor!.email ?? null,
    } : null

    return NextResponse.json(enrichDemoContact({
      id: person.id,
      profile_enrollments: contactSubscriptions(student.enrollments, teachers),
      profile_ended_enrollments: contactSubscriptions(student.enrollments, teachers, true),
      student_id: nonStudentBooking ? null : (student.id ?? null),
      is_student: !nonStudentBooking && Boolean(student.id),
      tenant_id: person.tenant_id,
      first_name: person.first_name,
      last_name: person.last_name,
      phone: person.phone,
      email: person.email,
      date_of_birth: person.date_of_birth,
      opted_out: person.opted_out,
      client_status: student.client_status || 'active',
      last_attended: student.last_attended,
      message_routing: nonStudentBooking ? 'student' : (student.message_routing || 'student'),
      is_minor: nonStudentBooking ? false : (student.is_minor ?? false),
      account_holder_name: nonStudentBooking ? null : account.name,
      account_holder_phone: nonStudentBooking ? null : account.phone,
      account_holder_email: nonStudentBooking ? null : account.email,
      family_name: nonStudentBooking ? null : account.name,
      account_holders: nonStudentBooking ? [] : accountHolders,
      instructor: instructorInfo,
      staff_id: staffId,
      is_active: isActive,
      active_students: activeStudents,
      notes_history: canReadNotes ? person.notes_history || [] : [],
      student_notes_history: canReadNotes ? person.student_notes_history || [] : [],
      custom_fields: {
        ...person.custom_fields,
        ...enrollment.custom_fields,
        contact_kind: isInstructor ? 'instructor' : (nonStudentBooking ? 'booking' : 'student'),
        instrument: enrollment.instrument,
        service_type: enrollment.service_type,
        lesson_day: enrollment.lesson_day,
        lesson_time: enrollment.lesson_time,
        plan_name: enrollment.plan_name,
        session_name: enrollment.session_name,
        band_name: enrollment.custom_fields?.band_name || person.custom_fields?.band_name,
      },
    }))
  } catch (error) {
    return NextResponse.json({ error: (error as Error).message }, { status: 500 })
  }
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id: deleteId } = await params
  try {
    const tenantId = new URL(request.url).searchParams.get('tenant') || DEFAULT_TENANT_ID
    const permission = await requirePermission(request, tenantId, PERMISSIONS.contactsDelete)
    if (!permission.ok) return NextResponse.json({ error: permission.error }, { status: permission.status })

    const { data: contact, error: contactError } = await supabaseAdmin
      .from('contacts')
      .select('id')
      .eq('id', deleteId)
      .eq('tenant_id', tenantId)
      .maybeSingle()
    if (contactError) throw contactError
    if (!contact) return NextResponse.json({ error: 'Not found' }, { status: 404 })

    const { error } = await supabaseAdmin
      .from('contacts')
      .delete()
      .eq('id', deleteId)
      .eq('tenant_id', tenantId)
    if (error) throw error
    return NextResponse.json({ success: true })
  } catch (error) {
    return NextResponse.json({ error: (error as Error).message }, { status: 500 })
  }
}