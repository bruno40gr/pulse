export type SeatParticipant = {
  id: string; name: string; status: string; sessionId: string | null; waitlistedAt?: string | null;
  email?: string | null; phone?: string | null; dateOfBirth?: string | null;
  enrollments?: import('@/lib/contact-relationship').RelationshipEnrollment[];
}
export type SeatSession = { id: string; name: string; capacity: number }
export function sessionParticipants(people: SeatParticipant[], sessionId: string) {
  return people.filter(person => !person.sessionId || person.sessionId === sessionId)
}
export function orderedWaitlist(people: SeatParticipant[]) {
  return people.filter(person => person.status === 'waitlisted').sort((a, b) =>
    (a.waitlistedAt ?? '\uffff').localeCompare(b.waitlistedAt ?? '\uffff') || a.id.localeCompare(b.id))
}
export function sessionSeats(session: SeatSession, people: SeatParticipant[]) {
  const confirmed = sessionParticipants(people, session.id).filter(person => person.status === 'confirmed')
    .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
  return Array.from({ length: Math.max(session.capacity, confirmed.length) }, (_, index) => ({
    id: `${session.id}:${index}`, number: index + 1, person: confirmed[index] as SeatParticipant | undefined,
  }))
}