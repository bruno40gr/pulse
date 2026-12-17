import type { ContactPresentation } from './contact-presentation'
import type { DisplayAccountHolder } from './family-account'

type Person = ContactPresentation & { first_name?: string | null; last_name?: string | null }
/** Presentation only: saved family links, never matching names or destinations. */
export function profileFamilyMembers<T extends Person>(people: T[], holders: DisplayAccountHolder[], tenantId: string, currentPersonId?: string, currentAccountId?: string) {
  const local = new Map(people.filter(person => person.tenant_id === tenantId).map(person => [person.id, person]))
  const rows = new Map<string, { id: string; name: string; phone: string | null; email: string | null; person?: T; accountId?: string; holder: boolean; student: boolean }>()
  const headerHolder = currentAccountId ? holders.find(holder => holder.account_id === currentAccountId) : undefined
  const headerPersonId = headerHolder?.person_id || headerHolder?.display_person_id
  for (const holder of holders) {
    const personId = holder.person_id || holder.display_person_id
    if ((currentPersonId && personId === currentPersonId) || holder === headerHolder) continue
    const person = personId ? local.get(personId) : undefined
    if (personId && !person) continue
    const id = person ? `person:${person.id}` : holder.account_id ? `account:${holder.account_id}` : null
    if (!id || !holder.name) continue
    rows.set(id, { id, name: person ? `${person.first_name || ''} ${person.last_name || ''}`.trim() : holder.name,
      phone: person ? person.phone ?? null : holder.phone ?? null,
      email: person ? person.email ?? null : holder.email ?? null,
      person, accountId: holder.account_id, holder: true, student: person?.is_student === true || (person?.is_student !== false && !!person?.student_id) })
  }
  for (const person of local.values()) {
    if (person.id === currentPersonId || person.id === headerPersonId || !(person.is_student === true || (person.is_student !== false && person.student_id))) continue
    const id = `person:${person.id}`
    if (!rows.has(id)) rows.set(id, { id, name: `${person.first_name || ''} ${person.last_name || ''}`.trim(), phone: person.phone ?? null, email: person.email ?? null, person, holder: false, student: true })
  }
  return [...rows.values()].sort((a, b) => Number(b.holder) - Number(a.holder))
}