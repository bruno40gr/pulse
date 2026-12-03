import { LESSON_PROGRAM_OPTIONS, lessonProgramService } from '@/lib/lead-lesson-details'
import { SERVICE_TYPE_OPTIONS } from '@/lib/lead-value'

const SERVICE_LABELS = SERVICE_TYPE_OPTIONS.map(option => option.label)

/**
 * The programme or service for a staff-initiated opportunity is chosen from our own
 * vocabulary, and the labels that get written are derived here — never supplied by
 * the client. A seasonal camp is a programme under the Group service.
 */
export function opportunityLabels(inquiryType: unknown, label: unknown): { intakeType: 'lesson_inquiry' | 'service_inquiry'; programLabel: string | null; serviceLabel: string | null } | null {
  if (typeof label !== 'string') return null
  const value = label.trim()
  if (!value) return null
  if (inquiryType === 'lesson_inquiry') {
    if (!LESSON_PROGRAM_OPTIONS.includes(value)) return null
    return { intakeType: 'lesson_inquiry', programLabel: value, serviceLabel: lessonProgramService(value) || null }
  }
  if (inquiryType === 'service_inquiry') {
    if (!SERVICE_LABELS.includes(value)) return null
    return { intakeType: 'service_inquiry', programLabel: null, serviceLabel: value }
  }
  return null
}
