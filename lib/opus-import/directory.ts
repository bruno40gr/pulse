import { supabaseAdmin } from '@/lib/supabase/admin'
import type { DirectoryEnrollment, DirectoryPerson, DirectoryStudent, ImportDirectory } from './model'

function list<T>(value: T | T[] | null | undefined): T[] {
  if (Array.isArray(value)) return value
  return value ? [value] : []
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

type RawEnrollment = DirectoryEnrollment & { custom_fields: Record<string, unknown> | null }
type RawStudent = Omit<DirectoryStudent, 'enrollments'> & { enrollments: RawEnrollment | RawEnrollment[] | null }
type RawPerson = Omit<DirectoryPerson, 'students' | 'external_id'> & {
  custom_fields: Record<string, unknown> | null
  students: RawStudent | RawStudent[] | null
}

/** Reads the existing people → students → enrollments tree; never creates any of them. */
export async function loadImportDirectory(tenantId: string): Promise<ImportDirectory> {
  const { data, error } = await supabaseAdmin
    .from('people')
    .select(`
      id, first_name, last_name, custom_fields,
      students (
        id, client_status, last_attended,
        enrollments (
          id, status, instrument, service_type, plan_name, session_name,
          instructor_person_id, custom_fields
        )
      )
    `)
    .eq('tenant_id', tenantId)
  if (error) throw error

  const peopleByExternalId = new Map<string, DirectoryPerson[]>()
  const enrollmentBySubscriptionId = new Map<string, { person: DirectoryPerson; student: DirectoryStudent; enrollment: DirectoryEnrollment }[]>()
  const calendarEnrollmentIds = new Set<string>()
  const calendarEnrollmentSlots = new Map<string, { date: string; wallStart: string }[]>()
  try {
    const { data: calendar } = await supabaseAdmin.rpc('read_school_calendar_occurrences', { p_tenant: tenantId })
    for (const occurrence of Array.isArray(calendar) ? calendar : []) {
      if (typeof occurrence?.enrollment_id !== 'string') continue
      calendarEnrollmentIds.add(occurrence.enrollment_id)
      if (typeof occurrence.date === 'string' && typeof occurrence.wall_start === 'string') {
        const slots = calendarEnrollmentSlots.get(occurrence.enrollment_id) || []
        slots.push({ date: occurrence.date, wallStart: occurrence.wall_start })
        calendarEnrollmentSlots.set(occurrence.enrollment_id, slots)
      }
    }
  } catch {
    // Calendar evidence is an optional tie-breaker; matching still works without it.
  }

  for (const raw of (data || []) as RawPerson[]) {
    const externalId = text(raw.custom_fields?.external_id)?.toLowerCase() || null
    const students = list(raw.students).map((student): DirectoryStudent => ({
      id: student.id,
      client_status: student.client_status,
      last_attended: student.last_attended,
      enrollments: list(student.enrollments).map(enrollment => ({
        id: enrollment.id,
        status: enrollment.status,
        instrument: enrollment.instrument,
        service_type: enrollment.service_type,
        plan_name: enrollment.plan_name,
        session_name: enrollment.session_name,
        instructor_person_id: enrollment.instructor_person_id,
        custom_fields: enrollment.custom_fields,
      })),
    }))
    const person: DirectoryPerson = {
      id: raw.id,
      first_name: raw.first_name,
      last_name: raw.last_name,
      external_id: externalId,
      students,
    }
    if (externalId) {
      const matches = peopleByExternalId.get(externalId) || []
      matches.push(person)
      peopleByExternalId.set(externalId, matches)
    }
    for (const student of students) {
      for (const enrollment of student.enrollments) {
        const subscriptionId = text(enrollment.custom_fields?.subscription_id)?.toLowerCase()
        if (!subscriptionId) continue
        const matches = enrollmentBySubscriptionId.get(subscriptionId) || []
        matches.push({ person, student, enrollment })
        enrollmentBySubscriptionId.set(subscriptionId, matches)
      }
    }
  }

  return { peopleByExternalId, enrollmentBySubscriptionId, calendarEnrollmentIds, calendarEnrollmentSlots }
}
