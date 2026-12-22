export type RecipientAccount = { name?: string | null; email?: string | null; phone?: string | null }
export type RecipientContact = {
  id: string; first_name?: string | null; last_name?: string | null; email?: string | null; phone?: string | null; opted_out?: boolean | null
  account_holders?: { account_id?: string | null; is_primary?: boolean | null }[] | null
  students?: Array<{
    is_minor?: boolean | null; message_routing?: string | null
    accounts?: RecipientAccount | RecipientAccount[] | null
    student_accounts?: Array<{ communication_enabled?: boolean; accounts?: RecipientAccount | RecipientAccount[] | null }> | null
  }> | null
}
export type ResolvedRecipient = { destination: string; name: string; contactIds: string[] }
export type RecipientResolution = { selectedCount: number; recipients: ResolvedRecipient[]; excluded: Array<{ id: string; name: string; reason: string }> }

/**
 * One routing rule for preview, delivery and the Contacts selection gate. A
 * student whose messages route to an account holder is never its own destination.
 */
export const routesToAccountHolder = (student: { is_minor?: boolean | null; message_routing?: string | null }) =>
  student.is_minor === true || student.message_routing === 'account_holder'

// A direct person selection is separate from messages routed about a student.
export const adultSmsContact = (contact: RecipientContact) =>
  (contact.students || []).every(student => student.is_minor === false)

const array = <T,>(value: T | T[] | null | undefined): T[] => value ? Array.isArray(value) ? value : [value] : []

/** Shared direct and linked account lookup for directory display and delivery. */
export const recipientAccounts = (students: NonNullable<RecipientContact['students']>) => students.flatMap(student => [
  ...array(student.accounts), ...(student.student_accounts || []).filter(link => link.communication_enabled !== false).flatMap(link => array(link.accounts)),
])
const emailAddress = (value?: string | null) => {
  const email = value?.trim().toLowerCase() || ''
  return email.length <= 254 && /^[A-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Z0-9.-]+\.[A-Z]{2,}$/i.test(email) ? email : ''
}
export const smsDestination = (value?: string | null) => {
  const text = value?.trim() || ''
  if (!text || !/^\+?[\d\s().-]+$/.test(text)) return ''
  const digits = text.replace(/\D/g, '')
  if (digits.length === 10 && !text.startsWith('+')) return `+1${digits}`
  return /^[1-9]\d{10,14}$/.test(digits) && (text.startsWith('+') || (digits.length === 11 && digits.startsWith('1'))) ? `+${digits}` : ''
}

/** One deterministic policy for preview and delivery. Never fall back to a minor's own details. */
export function resolveCommunicationRecipients(contacts: RecipientContact[], channel: 'email' | 'sms', suppressedContacts: RecipientContact[] = [], intent: 'routed' | 'direct' = 'routed'): RecipientResolution {
  const destinations = new Map<string, ResolvedRecipient>()
  const excluded: RecipientResolution['excluded'] = []
  // Identity order, not id order: a household's shared destination belongs to its
  // holder first, so a message never lands on whichever member sorted earliest.
  const holderRank = (contact: RecipientContact) => {
    const holders = contact.account_holders || []
    if (holders.some(holder => holder.is_primary)) return 0
    return holders.length ? 1 : 2
  }
  const uniqueContacts = [...new Map(contacts.map(contact => [contact.id, contact])).values()]
    .sort((a, b) => holderRank(a) - holderRank(b) || a.id.localeCompare(b.id))
  const blocked = new Set<string>()
  for (const contact of [...uniqueContacts, ...suppressedContacts].filter(contact => contact.opted_out)) {
    const accounts = recipientAccounts(contact.students || [])
    for (const target of [contact, ...accounts]) {
      const destination = channel === 'email' ? emailAddress(target.email) : smsDestination(target.phone)
      if (destination) blocked.add(destination)
    }
  }
  for (const contact of uniqueContacts) {
    const name = `${contact.first_name || ''} ${contact.last_name || ''}`.trim() || 'Contact'
    if (contact.opted_out) { excluded.push({ id: contact.id, name, reason: 'Opted out' }); continue }
    const students = contact.students || []
    const direct = intent === 'direct' && channel === 'sms'
    if (direct && (contacts.length !== 1 || !adultSmsContact(contact))) {
      excluded.push({ id: contact.id, name, reason: 'Direct recipient unavailable' })
      continue
    }
    const useAccounts = !direct && students.some(routesToAccountHolder)
    const accounts = recipientAccounts(students)
    const targets = useAccounts ? accounts : [{ name, email: contact.email, phone: contact.phone }]
    let reachable = false
    for (const target of targets) {
      const destination = channel === 'email' ? emailAddress(target.email) : smsDestination(target.phone)
      if (!destination || blocked.has(destination)) continue
      reachable = true
      const existing = destinations.get(destination)
      if (existing) {
        if (!existing.contactIds.includes(contact.id)) existing.contactIds.push(contact.id)
      } else destinations.set(destination, { destination, name: target.name?.trim() || name, contactIds: [contact.id] })
    }
    if (!reachable) excluded.push({ id: contact.id, name, reason: `No ${useAccounts ? 'account-holder ' : ''}${channel === 'email' ? 'email' : 'phone number'} on file` })
  }
  return { selectedCount: uniqueContacts.length, recipients: [...destinations.values()].sort((a, b) => a.destination.localeCompare(b.destination)), excluded }
}
