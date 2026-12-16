/**
 * One text to several contacts is a broadcast: one send, one row per destination,
 * and each reply landing in that contact's own thread. Everything here is derived
 * from `messages` rows that already exist — no new storage, no provider calls.
 */
import { BROADCAST_CONVERSATION_WINDOW_MS } from './conversation-broadcast-view'

export type BroadcastMessageRow = {
  id: string
  campaign_id: string | null
  contact_id: string | null
  direction: string
  body: string
  status: string | null
  error_message: string | null
  created_at: string
  to_phone: string | null
  from_phone: string | null
}

export type BroadcastRecipient = {
  contactId: string | null
  destination: string
  failed: boolean
  repliedAt: string | null
  /** They replied and nothing has gone back to them since. */
  awaitingReply: boolean
  /** Filled by the route from the contact directory; never client-supplied. */
  name?: string
}

export type SmsBroadcast = {
  campaignId: string
  body: string
  /** Per-recipient text differs, so the stored body is one example, not the exact copy. */
  personalised: boolean
  sentAt: string
  recipients: BroadcastRecipient[]
  sentCount: number
  failedCount: number
  repliedCount: number
  awaitingCount: number
  lastReplyAt: string | null
}

const FAILED_STATUSES = new Set(['failed', 'undelivered'])

/** Compare destinations by their last ten digits so stored formats never split a recipient. */
function destinationKey(phone: string | null) {
  return (phone || '').replace(/[^0-9]/g, '').slice(-10)
}

function failed(row: BroadcastMessageRow) {
  return Boolean(row.error_message) || FAILED_STATUSES.has((row.status || '').toLowerCase())
}

export function smsBroadcasts(messages: BroadcastMessageRow[]): SmsBroadcast[] {
  const ordered = [...messages].sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id))
  const byCampaign = new Map<string, BroadcastMessageRow[]>()
  for (const message of ordered) {
    // A hand-typed reply carries no campaign: it never becomes a broadcast.
    if (message.direction !== 'outbound' || !message.campaign_id) continue
    const rows = byCampaign.get(message.campaign_id) || []
    rows.push(message)
    byCampaign.set(message.campaign_id, rows)
  }

  const broadcasts: SmsBroadcast[] = []
  for (const [campaignId, rows] of byCampaign) {
    const perDestination = new Map<string, BroadcastMessageRow>()
    for (const row of rows) {
      const key = destinationKey(row.to_phone)
      if (key && !perDestination.has(key)) perDestination.set(key, row)
    }
    // One destination is a personal text that happened to be recorded as a send.
    if (perDestination.size < 2) continue

    const recipients = [...perDestination.entries()].map(([destination, row]): BroadcastRecipient => {
      // Follow only this destination's continuous conversation after this send.
      // Once a gap exceeds 24 hours or a newer campaign starts, later messages
      // belong to their own conversation and cannot revive this broadcast.
      const conversation = ordered.filter(message => message.created_at > row.created_at
        && destinationKey(message.direction === 'inbound' ? message.from_phone : message.to_phone) === destination)
      const activity: BroadcastMessageRow[] = []
      let previousAt = Date.parse(row.created_at)
      for (const message of conversation) {
        const at = Date.parse(message.created_at)
        if (!Number.isFinite(previousAt) || !Number.isFinite(at)
          || at - previousAt > BROADCAST_CONVERSATION_WINDOW_MS
          || (message.direction === 'outbound' && message.campaign_id && message.campaign_id !== campaignId)) break
        activity.push(message)
        previousAt = at
      }
      const replies = activity.filter(message => message.direction === 'inbound')
      const repliedAt = replies.at(-1)?.created_at ?? null
      const latestConversationMessage = conversation.at(-1)
      const awaitingReply = Boolean(repliedAt) && latestConversationMessage?.direction === 'inbound'
        && latestConversationMessage.id === replies.at(-1)?.id
      return { contactId: row.contact_id, destination, failed: failed(row), repliedAt, awaitingReply }
    })

    const sentAt = rows.reduce((earliest, row) => (row.created_at < earliest ? row.created_at : earliest), rows[0].created_at)
    const replyTimes = recipients.flatMap(recipient => (recipient.repliedAt ? [recipient.repliedAt] : [])).sort()
    broadcasts.push({
      campaignId,
      body: rows[0].body,
      personalised: new Set(rows.map(row => row.body)).size > 1,
      sentAt,
      recipients,
      sentCount: recipients.length,
      failedCount: recipients.filter(recipient => recipient.failed).length,
      repliedCount: replyTimes.length,
      awaitingCount: recipients.filter(recipient => recipient.awaitingReply).length,
      lastReplyAt: replyTimes.at(-1) ?? null,
    })
  }

  return broadcasts.sort((a, b) => (b.lastReplyAt ?? b.sentAt).localeCompare(a.lastReplyAt ?? a.sentAt)
    || a.campaignId.localeCompare(b.campaignId))
}
