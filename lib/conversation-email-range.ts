/** Inclusive calendar days. Advance by date, never by elapsed hours across DST. */
export function recentConversationDates(now = new Date(), page = 0) {
  const day = (offset: number) => new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate() - page * 30 + offset)).toISOString().slice(0, 10)
  return { from: day(-29), to: day(0) }
}

export function localMessageDay(timestamp?: string) {
  if (!timestamp) return ''
  const date = new Date(timestamp)
  return Number.isFinite(date.getTime()) ? recentConversationDates(date).to : ''
}

export function localEmailBounds(from: string, to: string) {
  const defaults = recentConversationDates()
  const start = new Date((from || defaults.from) + 'T00:00:00')
  const end = new Date((to || defaults.to) + 'T00:00:00')
  end.setDate(end.getDate() + 1)
  return { startOffset: String(start.getTimezoneOffset()), endOffset: String(end.getTimezoneOffset()) }
}

export function emailDateRange(from: string | null, to: string | null, now = new Date(), offsets?: { startOffset: string; endOffset: string }) {
  const defaults = recentConversationDates(now)
  const start = from || defaults.from, end = to || defaults.to
  const valid = (value: string) => value >= '1000-01-01' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(`${value}T00:00:00Z`)) && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value
  if (!valid(start) || !valid(end) || start > end) throw new Error('Choose a valid email date range.')
  const first = Number(offsets?.startOffset ?? 0), last = Number(offsets?.endOffset ?? 0)
  if (![first, last].every(n => Number.isInteger(n) && Math.abs(n) <= 840) || Math.abs(first - last) > 180) throw new Error('Invalid date offsets.')
  return { from: start, to: end, start: Date.parse(start + 'T00:00:00Z') + first * 60000, end: Date.parse(end + 'T00:00:00Z') + 86400000 + last * 60000 }
}

export function isInboxEmailContact(person: { profileType?: string | null; aliases?: string[]; currentMember?: boolean }) {
  return (person.profileType === 'contact' && person.currentMember === true) || person.profileType === 'lead' || !!person.aliases?.some(alias => alias.startsWith('lead:'))
}

type EmailAudiencePerson = { profileType?: string | null; aliases?: string[]; currentMember?: boolean; accountRouted?: boolean; email?: string | null }

const audienceAddress = (person: EmailAudiencePerson) => (person.email || '').trim().toLowerCase()

/**
 * The inbox email audience. A person's own contact record is the record: it is
 * never replaced by a lead or by a student row. Two records that keep their own
 * address both stay. Only rows that repeat another record's address go: a CRM lead
 * that is the same person as the member sharing its address, and a student row
 * routed to the account holder that borrows that account's address.
 */
export function inboxEmailPeople<Person extends EmailAudiencePerson>(people: Person[]): Person[] {
  const audience = people.filter(isInboxEmailContact)
  const owned = new Set(audience.filter(person => !person.accountRouted && person.profileType !== 'lead')
    .map(audienceAddress).filter(Boolean))
  const borrowed = new Set<string>()
  return audience.filter(person => {
    if (!person.accountRouted && person.profileType !== 'lead') return true
    const address = audienceAddress(person)
    if (!address) return true
    if (person.profileType === 'lead') return !owned.has(address)
    if (owned.has(address) || borrowed.has(address)) return false
    borrowed.add(address)
    return true
  })
}
