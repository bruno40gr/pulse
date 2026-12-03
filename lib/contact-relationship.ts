import { isALaCarteEnrollment, isNonStudentBooking } from './contact-kind'

export type RelationshipBadge = 'Enrolled' | 'Disenrolled' | 'À la carte' | 'Service client'

export type RelationshipEnrollment = {
  status?: string | null
  plan_name?: string | null
  session_name?: string | null
  service_type?: string | null
  lesson_day?: string | null
  lesson_time?: string | null
  instrument?: string | null
  custom_fields?: Record<string, unknown> | null
}

type RelationshipContact = {
  relationship_badges?: RelationshipBadge[]
  is_student?: boolean
  student_id?: string | null
  client_status?: string | null
  status_class?: 'active' | 'inactive' | 'unknown'
  enrollments?: RelationshipEnrollment[] | null
  custom_fields?: Record<string, unknown> | null
}

function enrollmentBadges(enrollments: RelationshipEnrollment[]): RelationshipBadge[] {
  const badges: RelationshipBadge[] = []
  const lessons = enrollments.filter(enrollment => !isNonStudentBooking(enrollment))
  const services = enrollments.some(enrollment => isNonStudentBooking(enrollment))
  const activeSubscription = lessons.some(enrollment =>
    String(enrollment.status || '').toLowerCase() === 'active' && !isALaCarteEnrollment(enrollment))
  const aLaCarte = lessons.some(enrollment => isALaCarteEnrollment(enrollment))
  const endedSubscription = lessons.some(enrollment =>
    ['ended', 'inactive', 'cancelled', 'canceled', 'dropped'].includes(String(enrollment.status || '').toLowerCase())
    && !isALaCarteEnrollment(enrollment))

  if (activeSubscription) badges.push('Enrolled')
  else if (aLaCarte) badges.push('À la carte')
  else if (endedSubscription) badges.push('Disenrolled')
  if (services) badges.push('Service client')
  return badges
}

/** Presentation of recorded relationships, never inferred from lead/trial activity. */
export function contactRelationshipBadges(contact: RelationshipContact): RelationshipBadge[] {
  if (contact.relationship_badges) return contact.relationship_badges
  if (Array.isArray(contact.enrollments)) return enrollmentBadges(contact.enrollments)
  return []
}

/** A returning student is enrolled, not simultaneously disenrolled. */
export function mergeRelationshipBadges(groups: RelationshipBadge[][]): RelationshipBadge[] {
  const badges = new Set(groups.flat())
  if (badges.has('Enrolled')) {
    badges.delete('Disenrolled')
    badges.delete('À la carte')
  } else if (badges.has('À la carte')) badges.delete('Disenrolled')
  return [...badges]
}