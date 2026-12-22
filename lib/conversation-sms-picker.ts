import { smsDestination } from '@/lib/communication-recipients'
import type { MockRecipient } from '@/lib/prototype-messaging'

export type SmsPickerIdentity = { directAdult?: boolean; name: string; phone: string; isStudent: boolean; families: { id: string; role: 'primary' | 'holder' | 'student' }[] }
export type SmsPickerContact = MockRecipient & { profileId?: string | null; smsContactId?: string | null; smsPicker?: SmsPickerIdentity }
export type SmsPickerGroup = { id: string; members: SmsPickerContact[] }

/** Household identity and destination eligibility are independent. */
export function smsPickerGroups(people: SmsPickerContact[]): SmsPickerGroup[] {
  const groups = new Map<string, SmsPickerGroup>()
  for (const person of people) {
    const keys = person.smsPicker?.families.map(family => `family:${family.id}`) || []
    for (const key of keys.length ? keys : [`contact:${person.id}`]) {
      const existing = groups.get(key)
      if (existing) existing.members.push(person)
      else groups.set(key, { id: key, members: [person] })
    }
  }
  for (const group of groups.values()) {
    const rank = (person: SmsPickerContact) => {
      const role = person.smsPicker?.families.find(family => `family:${family.id}` === group.id)?.role
      return role === 'primary' ? 0 : role === 'holder' ? 1 : 2
    }
    group.members.sort((a, b) => rank(a) - rank(b) || smsPickerName(a).localeCompare(smsPickerName(b)))
  }
  return [...groups.values()]
}

export const smsPickerName = (person: SmsPickerContact) => person.smsPicker?.name || person.student || person.name
export const smsPickerPhone = (person: SmsPickerContact) => person.smsPicker?.phone ?? person.phone

/** R2: the family row speaks for the household; member rows keep only their own number. */
export function smsPickerFamilyPhones(groups: SmsPickerGroup[]): Map<string, string> {
  const phones = new Map<string, string>()
  for (const group of groups) {
    const household = group.members.map(smsPickerPhone).find(phone => smsDestination(phone))
    if (household) phones.set(group.id, household)
  }
  return phones
}

/**
 * R1: a family is one recipient. Selecting its row selects the account holders,
 * so one text goes to the household and a second only when a second holder has
 * their own number. Students never become their own destination.
 */
export function smsPickerFamilySelection(groups: SmsPickerGroup[], people: SmsPickerContact[], ids: string[]): string[] {
  const selected = new Set(ids)
  const byId = new Map(people.map(person => [person.id, person]))
  for (const group of groups) {
    const head = group.members[0]
    if (!head) continue
    if (!selected.has(head.id)) continue
    for (const member of group.members) {
      const role = member.smsPicker?.families.find(family => `family:${family.id}` === group.id)?.role
      if (role === 'primary' || role === 'holder') { if (byId.has(member.id)) selected.add(member.id) }
    }
  }
  return [...selected]
}

export function smsPickerMatches(person: SmsPickerContact, query: string) {
  const normalize = (value: string) => value.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim()
  const term = normalize(query)
  return [smsPickerName(person), smsPickerPhone(person)].some(value => normalize(value).includes(term))
}

/** Keep distinct recipient identities; server delivery resolves and deduplicates destinations. */
export function eligibleSmsPickerSelection(people: SmsPickerContact[], ids: string[]): string[] {
  const available = new Set(people.filter(person => smsDestination(smsPickerPhone(person))).map(person => person.id))
  return [...new Set(ids)].filter(id => available.has(id))
}

export type SmsPickerBand = { members?: { person_id: string }[] }

/** Resolve band members through stable person IDs, never through display names. */
export function bandRecipientIds(band: SmsPickerBand, people: SmsPickerContact[]): string[] {
  const byPerson = new Map<string, string>()
  for (const person of people) {
    if (person.profileId) byPerson.set(person.profileId, person.id)
    if (person.smsContactId) byPerson.set(person.smsContactId, person.id)
    byPerson.set(person.id, person.id)
  }
  return [...new Set((band.members || []).map(member => byPerson.get(member.person_id)).filter((id): id is string => Boolean(id)))]
}