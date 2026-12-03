'use client'

import { ChevronRight, Users } from 'lucide-react'
import { Avatar, Notice, SurfacePanel } from '@/components/ui'
import { ControlButton } from '@/components/ui/ControlButton'
import PrototypeSmsConversation from '@/components/inbox/PrototypeSmsConversation'
import { broadcastLabel, resolveBroadcastRecipient, type BroadcastPerson } from '@/lib/conversation-broadcast-view'
import type { SmsBroadcast } from '@/lib/inbox-broadcasts'
import type { LiveThread } from '@/lib/conversations-live'
import { formatCommunicationTimestamp } from '@/lib/communication-time'
import { formatPhoneNumber } from '@/lib/phone'
import { colors, interaction, motion, radius, spacing, typography } from '@/lib/tokens'
import { useMediaQuery } from '@/lib/useMediaQuery'

type WorkspaceThread = { channel: string; messages: Array<{ direction: string; body?: string; timestamp?: string }> }
type WorkspaceContact = { id: string; name: string; phone: string; threads: WorkspaceThread[] }

type Props = {
  broadcast: SmsBroadcast
  contacts: WorkspaceContact[]
  selectedContact: WorkspaceContact | null
  thread?: LiveThread
  draft: string
  onDraftChange: (value: string) => void
  onSend: () => void
  onDraft: () => Promise<string>
  onSelect: (contactId: string) => void
  mobile: boolean
  desktop: boolean
  sending: boolean
  sendError?: string
}

const recipientName = (person: BroadcastPerson | undefined, fallback: string | undefined, destination: string) =>
  person?.name || fallback || formatPhoneNumber(destination) || destination

const nameParts = (name: string) => {
  const [first = '', ...rest] = name.split(/\s+/)
  return { first, last: rest.join(' ') }
}

/** The bulk overview and recipient thread are views of the same campaign, not copies. */
export default function BroadcastSmsWorkspace({ broadcast, contacts, selectedContact, thread, draft, onDraftChange, onSend, onDraft, onSelect, mobile, desktop, sending, sendError }: Props) {
  const reduceMotion = useMediaQuery('(prefers-reduced-motion: reduce)')
  const personFor = (recipient: SmsBroadcast['recipients'][number]) => resolveBroadcastRecipient(recipient, contacts)
  const replyFor = (person: BroadcastPerson | undefined) => {
    if (!person) return ''
    const messages = contacts.find(contact => contact.id === person.id)?.threads.flatMap(item => item.messages) || []
    return messages
      .filter(message => message.direction === 'inbound' && message.timestamp && message.timestamp > broadcast.sentAt)
      .sort((left, right) => (left.timestamp || '').localeCompare(right.timestamp || ''))
      .at(-1)?.body?.trim() || ''
  }
  const recipientList = (compact = false) => <aside aria-label="Recipients" style={{
    minWidth: 0, minHeight: 0, overflowY: 'auto', padding: compact ? spacing.lg : spacing.xl,
    borderLeft: compact ? undefined : `1px solid ${colors.borderLight}`,
    borderRight: compact ? `1px solid ${colors.borderLight}` : undefined,
    background: colors.surface,
    animation: reduceMotion ? undefined : `bulkRecipientListIn ${motion.quick}`,
  }}>
    <div style={{ fontSize: typography.sizeLg, fontWeight: typography.weightBold, color: colors.text }}>Recipients</div>
    <div style={{ ...typography.bodySmall, color: colors.textSecondary, marginTop: spacing.xs }}>{broadcast.repliedCount} of {broadcast.sentCount} replied</div>
    <div style={{ display: 'grid', gap: spacing.xs, marginTop: spacing.lg }}>
      {broadcast.recipients.map(recipient => {
        const person = personFor(recipient)
        const name = recipientName(person, recipient.name, recipient.destination)
        const reply = replyFor(person)
        const selected = Boolean(person && selectedContact?.id === person.id)
        const status = recipient.failed ? 'Not delivered' : reply || (recipient.repliedAt ? 'Replied' : 'No reply yet')
        const parts = nameParts(name)
        return <ControlButton key={recipient.destination} kind="row" aria-pressed={selected}
          aria-label={`${name}${person ? `, ${status}` : ', no thread'}`}
          disabled={!person} onClick={() => person && onSelect(person.id)}
          style={{ border: `1px solid ${selected ? interaction.selected : 'transparent'}`, borderRadius: radius.md, background: selected ? colors.surfaceSelected : colors.surface, minHeight: 58 }}>
          <span style={{ display: 'flex', alignItems: 'center', gap: spacing.sm, minWidth: 0 }}>
            <Avatar firstName={parts.first} lastName={parts.last} size={30} />
            <span style={{ display: 'grid', gap: 2, minWidth: 0 }}>
              <strong style={{ ...typography.body, color: colors.text, overflowWrap: 'anywhere' }}>{name}</strong>
              <span style={{ ...typography.bodySmall, color: recipient.repliedAt ? colors.textSecondary : colors.textMuted, overflowWrap: 'anywhere' }}>{status}</span>
            </span>
          </span>
          {person && <ChevronRight size={17} aria-hidden="true" style={{ color: colors.textMuted, flexShrink: 0 }} />}
        </ControlButton>
      })}
    </div>
  </aside>
  const threadPane = selectedContact && thread ? <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0, minHeight: 0, flex: 1, animation: reduceMotion ? undefined : `bulkThreadIn ${motion.quick}` }}>
    {sendError && <Notice variant="error" style={{ margin: spacing.md }}>{sendError}</Notice>}
    <PrototypeSmsConversation thread={thread} mobile={mobile} compact={false} live disabled={sending || !selectedContact.phone}
      draft={draft} onChange={onDraftChange} onSend={onSend} onDraft={onDraft} bulkCampaignId={broadcast.campaignId}
      replyScopeName={selectedContact.name} previewLabel="Draft preview" sendLabel="Send reply" />
  </div> : null
  return <section aria-label={broadcastLabel(broadcast.sentCount)} data-bulk-workspace style={{ width: '100%', minWidth: 0 }}>
    <style>{`@keyframes bulkRecipientListIn{from{opacity:0;transform:translateX(10px)}to{opacity:1;transform:none}}@keyframes bulkThreadIn{from{opacity:0;transform:translateX(20px)}to{opacity:1;transform:none}}@media (prefers-reduced-motion: reduce){[data-bulk-workspace] *{animation:none!important;transition:none!important}}`}</style>
    <SurfacePanel padding="0" style={{ minHeight: mobile ? 420 : 520, height: mobile ? undefined : 'calc(100dvh - 160px)', overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
      {selectedContact && thread ? <div style={{ display: 'grid', gridTemplateColumns: desktop ? '300px minmax(0, 1fr)' : 'minmax(0, 1fr)', flex: 1, minHeight: 0 }}>
        {desktop && recipientList(true)}
        {threadPane}
      </div> : <div style={{ display: 'grid', gridTemplateColumns: desktop ? 'minmax(0, 1fr) 320px' : 'minmax(0, 1fr)', flex: 1, minHeight: 0 }}>
        <div style={{ padding: mobile ? spacing.lg : spacing['3xl'], overflowY: 'auto', minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: spacing.md, marginBottom: spacing.lg }}>
            <span aria-hidden="true" style={{ width: 38, height: 38, borderRadius: radius.md, background: colors.surfaceSelected, color: colors.tealDark, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}><Users size={20} /></span>
            <div><div style={{ ...typography.h2, color: colors.text }}>Original bulk text</div><div style={{ ...typography.bodySmall, color: colors.textSecondary, marginTop: spacing.xs }}>{formatCommunicationTimestamp(broadcast.sentAt)} · SMS</div></div>
          </div>
          <p style={{ ...typography.body, color: colors.text, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', lineHeight: 1.7, maxWidth: 760 }}>{broadcast.body}</p>
          {broadcast.personalised && <p style={{ ...typography.bodySmall, color: colors.textMuted }}>Each recipient received a personalized message.</p>}
        </div>
        {recipientList()}
      </div>}
    </SurfacePanel>
  </section>
}
