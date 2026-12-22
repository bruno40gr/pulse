import { smsDestination } from '@/lib/communication-recipients'
import type { ConversationPerson } from '@/lib/conversations-live'

/** Preserve the routed directory for email and group sends. */
export function directSmsPerson(person: ConversationPerson) {
  const own = person.smsPicker
  if (!own?.directAdult) return undefined
  return { ...person, name: own.name, phone: smsDestination(own.phone), student: '' }
}

/** An outbound contact ID can identify the student a household text concerned. */
export function smsHistoryOwner(people: ConversationPerson[], linked: ConversationPerson | undefined, phone: string) {
  const destination = smsDestination(phone)
  if (!destination) return linked?.smsPicker?.directAdult ? undefined : linked
  if (linked && !linked.smsPicker?.directAdult) return linked
  if (linked && smsDestination(linked.smsPicker?.phone) === destination) return linked
  const matches = people.filter(person => person.smsPicker && smsDestination(person.smsPicker.phone) === destination)
  if (matches.length !== 1) return undefined
  const owner = matches[0]
  return owner.smsPicker?.directAdult || smsDestination(owner.phone) === destination ? owner : undefined
}

export function directDraftId(person: ConversationPerson) {
  return `direct-sms:${person.id}:${smsDestination(person.smsPicker?.phone)}`
}
