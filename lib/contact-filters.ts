import { lessonServicesForContact, matchesDuration, matchesFormat, matchesLesson, matchesLevel } from './service-types'
import { contactDestination, type ContactPresentation } from './contact-presentation'
import { matchesClientTypes } from './contact-client-types'
import { matchesContactFollowUp } from './contact-follow-up-summary'

export const DEFAULT_CONTACT_FILTERS: Record<string, string> = { active_only: 'true' }

type FilterContact = ContactPresentation & {
  follow_up_at?: string | null
  first_name: string; last_name: string; client_status: string | null; last_attended: string | null
  funded?: boolean; instructor?: { person_id: string | null; name: string | null } | null
  status_class?: 'active' | 'inactive' | 'unknown'
  profile_enrollments?: { service_type?: string | null; instrument?: string | null; session_name?: string | null; appointment_class_name?: string | null; instructor_person_id?: string | null }[]
  date_of_birth?: string | null
}

/** Applied filters only; editing a drawer draft never invokes a query. */
export function matchesContactFilters(contact: FilterContact, filters: Record<string, string>, now = Date.now()) {
  const destination = contactDestination(contact)
  const contains = (value: string | null | undefined, query: string) => (value || '').toLowerCase().includes(query.trim().toLowerCase())
  for (const [key, value] of Object.entries(filters)) {
    if (!value) continue
    switch (key) {
      case 'follow_up':
        if (!matchesContactFollowUp(contact.follow_up_at, value, new Date(now))) return false
        break
      case 'client_types':
        // Imported lesson enrollments are a separate source from explicitly recorded service types.
        if (!matchesClientTypes(contact.custom_fields?.client_types, value) &&
          !(value.split('|').includes('Lessons') && contact.is_student !== false &&
            contact.profile_enrollments?.some(enrollment => ['private', 'semi-private', 'group', 'band'].includes((enrollment.service_type || '').trim().toLowerCase())))) return false
        break
      case 'name':
        if (!contains(`${contact.first_name} ${contact.last_name}`, value) && !contains(contact.account_holder_name, value)) return false
        break
      case 'client_status':
        if (contact.client_status !== value) return false
        break
      case 'active_only':
        // A person with no recorded status is not "active": the column can be empty.
        if (value === 'true' && ((contact.status_class ?? (['active', 'member'].includes((contact.client_status || '').trim().toLowerCase()) ? 'active' : 'inactive')) !== 'active'
          || !(contact.is_student === true || (contact.is_student !== false && contact.student_id)))) return false
        break
      case 'email':
        if (!contains(destination.email, value)) return false
        break
      case 'last_active': {
        const attended = contact.last_attended ? Date.parse(contact.last_attended) : NaN
        if (value === 'never') { if (Number.isFinite(attended)) return false; break }
        const days = (now - attended) / 86400000
        if (!Number.isFinite(days) || days < 0) return false
        if (value === 'over_90' ? days <= 90 : days > Number(value)) return false
        break
      }
      case 'instructor':
        if (contact.instructor?.person_id !== value && !contact.profile_enrollments?.some(enrollment => enrollment.instructor_person_id === value)) return false
        break
      case 'program':
        if (!['program', 'instrument'].some(key => contact.custom_fields?.[key] === value) && !contact.profile_enrollments?.some(enrollment => enrollment.instrument === value)) return false
        break
      // Multi-select filters store their picks joined with a pipe.
      case 'lesson':
        if (!lessonServicesForContact(contact).some(service => value.split('|').some(pick => matchesLesson(service, pick)))) return false
        break
      case 'service_format':
        if (!lessonServicesForContact(contact).some(service => value.split('|').some(pick => matchesFormat(service, pick)))) return false
        break
      case 'level':
        if (!lessonServicesForContact(contact).some(service => value.split('|').some(pick => matchesLevel(service, pick)))) return false
        break
      case 'duration':
        if (!lessonServicesForContact(contact).some(service => value.split('|').some(pick => matchesDuration(service, pick)))) return false
        break
      // Kept so a saved filter from before the dimensions existed still narrows.
      case 'service_class':
        if (!lessonServicesForContact(contact).some(service => matchesLesson(service, value))) return false
        break
      case 'age_min':
      case 'age_max': {
        // Age comes from a birthday; a record with only a reported age cannot match.
        const birthday = contact.date_of_birth
        const born = birthday ? new Date(`${birthday.slice(0, 10)}T12:00:00Z`) : null
        if (!born || Number.isNaN(born.getTime())) return false
        const today = new Date(now)
        let age = today.getUTCFullYear() - born.getUTCFullYear()
        const monthDelta = today.getUTCMonth() - born.getUTCMonth()
        if (monthDelta < 0 || (monthDelta === 0 && today.getUTCDate() < born.getUTCDate())) age -= 1
        if (key === 'age_min' && age < Number(value)) return false
        if (key === 'age_max' && age > Number(value)) return false
        break
      }
      case 'funded':
        if (Boolean(contact.funded) !== (value === 'yes')) return false
        break
      default:
        if (contact.custom_fields?.[key] !== value) return false
    }
  }
  return true
}