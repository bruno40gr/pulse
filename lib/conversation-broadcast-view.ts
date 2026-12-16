import type { SmsBroadcast } from '@/lib/inbox-broadcasts'
import type { PrototypeThread } from '@/lib/conversations-prototype'
import { normalizePhoneNumber } from '@/lib/phone'

/** One row per send, labelled by its audience — never by a band or group name. */
export function broadcastLabel(sentCount: number) {
  return `Message to ${sentCount} ${sentCount === 1 ? 'contact' : 'contacts'}`
}

export function broadcastRowId(campaignId: string) {
  return `broadcast:${campaignId}`
}

/** 404 means the feature is off; 403 means this person cannot see broadcasts. Neither is an outage. */
export function broadcastsUnavailable(status: number) {
  return status === 404 || status === 403
}

/** The message itself, quoted and shortened for a one-line meta. */
export function broadcastQuote(body: string, limit = 120) {
  const text = body.replace(/\s+/g, ' ').trim()
  const clipped = text.length > limit ? `${text.slice(0, limit - 1).trimEnd()}…` : text
  return `“${clipped}”`
}

/** Awaiting-reply count is the only actionable number on the row. */
export function broadcastMetaMeta(broadcast: SmsBroadcast) {
  const waiting = broadcast.awaitingCount
  return waiting ? `${waiting} awaiting repl${waiting === 1 ? 'y' : 'ies'}` : ''
}

export function broadcastLastActivity(broadcast: SmsBroadcast) {
  return broadcast.lastReplyAt ?? broadcast.sentAt
}

export function broadcastRecipientState(recipient: { failed: boolean; repliedAt: string | null }) {
  if (recipient.failed) return 'Not delivered'
  return recipient.repliedAt ? 'Replied' : ''
}

type BroadcastConversation = {
  threads: Array<{
    channel: string
    messages: Array<{ direction: string; campaignId?: string | null; timestamp?: string }>
  }>
}

export const BROADCAST_CONVERSATION_WINDOW_MS = 24 * 60 * 60 * 1000

/**
 * A contact stays under the broadcast while their conversation has no gap over
 * 24 hours. Both directions count as activity, so a reply to their reply keeps
 * the contact grouped. A new broadcast starts a new window; a direct message
 * after a longer gap, or any email history, restores the contact's own row.
 */
export function isBroadcastConversationWithinWindow(person: BroadcastConversation, campaignIds: Set<string>, windowMs = BROADCAST_CONVERSATION_WINDOW_MS) {
  if (!campaignIds.size) return false
  if (person.threads.some(thread => thread.channel !== 'sms')) return false
  const messages = person.threads.flatMap(thread => thread.messages)
    .map(message => ({ ...message, at: Date.parse(message.timestamp || '') }))
    .sort((left, right) => left.at - right.at)
  if (!messages.length || messages.some(message => !Number.isFinite(message.at))) return false
  if (!messages.some(message => message.direction === 'outbound' && message.campaignId && campaignIds.has(message.campaignId))) return false
  // A direct conversation that predates the first broadcast is its own thread.
  if (messages[0].direction !== 'outbound' || !messages[0].campaignId || !campaignIds.has(messages[0].campaignId)) return false

  for (let index = 0; index < messages.length; index++) {
    const message = messages[index]
    if (message.direction === 'outbound' && message.campaignId && campaignIds.has(message.campaignId)) continue
    const previous = messages[index - 1]
    if (!previous || message.at - previous.at > windowMs) return false
  }
  return true
}

export type BroadcastPerson = { id: string; name: string; phone: string; smsContactId?: string | null; profileId?: string | null }

/**
 * Older campaigns stored no contact on the message row, so a recipient has to be
 * resolved by its normalized phone as well as its id. Undefined means "no thread
 * to open" — the caller shows the number and says so instead of a dead click.
 */
export function resolveBroadcastRecipient(recipient: SmsBroadcast['recipients'][number], people: BroadcastPerson[]): BroadcastPerson | undefined {
  const byId = recipient.contactId
    ? people.find(person => person.smsContactId === recipient.contactId
      || person.profileId === recipient.contactId || person.id === recipient.contactId)
    : undefined
  if (byId) return byId
  const target = normalizePhoneNumber(recipient.destination)
  if (!target) return undefined
  return people.find(person => normalizePhoneNumber(person.phone) === target)
}

/** The pinned message above the recipient table; the reply bar lives in the contact thread. */
export function broadcastThread(broadcast: SmsBroadcast, time: string): PrototypeThread {
  return {
    id: broadcastRowId(broadcast.campaignId), contactId: '', channel: 'sms',
    name: broadcastLabel(broadcast.sentCount), student: `Sent to ${broadcast.sentCount} contacts`,
    initials: 'SM', email: '', phone: '', stage: '', interest: '', nextAction: '', note: '', unread: false,
    messages: [{
      id: `${broadcastRowId(broadcast.campaignId)}-send`,
      channel: 'sms',
      direction: 'outbound',
      body: broadcast.body,
      time,
      delivery: `Sent to ${broadcast.sentCount} ${broadcast.sentCount === 1 ? 'contact' : 'contacts'}`,
      ...(broadcast.failedCount ? { deliveryWarning: `${broadcast.failedCount} not delivered` } : {}),
    }],
  }
}
