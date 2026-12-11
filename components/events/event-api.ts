export const participantLabels = {
  prospect: 'Interested', interested: 'Interested', waitlisted: 'Waitlisted', confirmed: 'Confirmed',
  awaiting_approval: 'Awaiting approval', awaiting_payment: 'Awaiting payment', cancelled: 'Cancelled',
} as const
export type ParticipantStatus = keyof typeof participantLabels
export type SavedEvent = {
  id: string; name: string; event_type_id: string; event_type_name: string; location_id: string; room_id: string;
  starts_on: string; through_date: string; starts_at: string; duration_minutes: number; capacity: number;
  status: 'scheduled' | 'cancelled'; notes: string; minimum_staff: number;
}
export type Catalogue = {
  school_name?: string;
  staff?: { id: string; values: { name: string } }[];
  event_types: { id: string; name: string; description: string; minimum_staff: number }[];
  locations: { id: string; name: string; rooms: { id: string; name: string; capacity?: string }[] }[];
}
export type EventPage = Catalogue & { events: SavedEvent[]; next_offset: number | null }
export type Student = { student_id: string; first_name: string | null; last_name: string | null }
export type Participant = Student & { status: ParticipantStatus; waitlisted_at: string | null; person_id?: string; session_id?: string | null; attended?: boolean;
  email?: string | null; phone?: string | null; date_of_birth?: string | null;
  enrollments?: import('@/lib/contact-relationship').RelationshipEnrollment[] }
export type Candidate = Student & { status: ParticipantStatus | null; enrolled: boolean }
export type EventAttendance = { student_id: string; session_id: string; date: string; status: 'Present' | 'No-show' }
export type Roster = { event: SavedEvent; students: Participant[]; sessions?: { id: string; name: string; capacity: number; confirmed: number }[];
  dates?: string[]; timezone?: string | null; attendance?: EventAttendance[]; message?: string; message_revision?: number }
export type Staffing = { event: SavedEvent; assigned: { id: string; name: string }[]; revision: number; instructors: { id: string; name: string }[] }

export const studentName = (student: Student) => [student.first_name, student.last_name].filter(Boolean).join(' ') || 'Unnamed student'

export class EventRequestError extends Error {
  constructor(message: string, readonly code?: string) { super(message) }
}

export async function eventRequest<T>(tenant: string, options: { eventId?: string; staffing?: boolean; drafts?: boolean; draftId?: string; query?: string; offset?: number; body?: object; signal?: AbortSignal } = {}): Promise<T> {
  const params = new URLSearchParams()
  if (tenant) params.set('tenant', tenant)
  if (options.eventId) params.set('event_id', options.eventId)
  if (options.draftId) params.set('draft_id', options.draftId)
  if (options.query !== undefined) params.set('q', options.query)
  if (options.offset !== undefined) params.set('offset', String(options.offset))
  const response = await fetch(`/api/academy/events${options.drafts ? '/drafts' : options.staffing ? '/staffing' : options.eventId ? '/roster' : ''}?${params}`, {
    cache: 'no-store', signal: options.signal,
    ...(options.body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(options.body) } : {}),
  })
  const data = await response.json().catch(() => null)
  if (!response.ok || !data) throw new EventRequestError(data?.error || 'Events could not be reached. Please try again.', data?.code)
  return data as T
}