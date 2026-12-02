'use client'

import { useEffect, useRef, useState } from 'react'
import { ArrowDownLeft, Users } from 'lucide-react'
import { PageContainer } from '@/components/ui/PageContainer'
import { PageHeader } from '@/components/ui/PageHeader'
import { PersonName } from '@/components/ui/PersonName'
import { SurfacePanel } from '@/components/ui/SurfacePanel'
import { ResponsiveDataTable } from '@/components/ui/DataGridTable'
import PrototypeSmsConversation from '@/components/inbox/PrototypeSmsConversation'
import type { PrototypeMessage, PrototypeThread } from '@/lib/conversations-prototype'
import { colors, spacing, typography } from '@/lib/tokens'
import { useIsMobile } from '@/lib/useMediaQuery'

const broadcastBody = 'Rehearsal is cancelled tonight — Mr. Bell is out sick. I will confirm Thursday by noon.'
const broadcastAt = 'Mon · 4:12 PM'
const quote = `“${broadcastBody}”`

const metaStyle = { ...typography.helper, color: colors.textSecondary, marginTop: 2, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' } as const

type Recipient = { id: string; name: string; replied: string; awaiting: boolean; failed: boolean }
const recipients: Recipient[] = [
  { id: 'vocalist', name: 'Vocalist Dad · Leo', replied: 'a moment ago', awaiting: true, failed: false },
  { id: 'bass', name: 'Bass Mom · Sam', replied: 'a moment ago', awaiting: true, failed: false },
  { id: 'guitar', name: 'Guitar Dad · Ava', replied: 'Yesterday', awaiting: false, failed: false },
  { id: 'drums', name: 'Drummer Mom · Mia', replied: 'Yesterday', awaiting: false, failed: false },
  { id: 'keys', name: 'Keys Mom · Noah', replied: '', awaiting: false, failed: true },
]

const messageLabel = `Message to ${recipients.length} contacts`

const conversations = [
  { key: 'shauna', name: 'Shauna H', meta: 'Unread · Unattended · 2 new SMS', time: 'Yesterday', broadcast: false },
  { key: 'andrea', name: 'Andrea C', meta: '3 new SMS', time: 'Yesterday', broadcast: false },
  { key: 'broadcast', name: messageLabel, meta: quote, time: 'Yesterday', broadcast: true },
  { key: 'nikki', name: 'Nikki', meta: '1 new SMS', time: 'Monday', broadcast: false },
]

const baseThread: PrototypeThread = {
  id: 'broadcast:rehearsal', contactId: '', channel: 'sms', name: messageLabel, student: `Sent to ${recipients.length} contacts`,
  initials: 'BM', email: '', phone: '', stage: '', interest: '', nextAction: '', note: '', unread: false,
  messages: [{ id: 'broadcast-1', channel: 'sms', direction: 'outbound', body: broadcastBody, time: broadcastAt, delivery: 'Sent to 5 contacts', deliveryWarning: 'Keys Mom not delivered' }],
}

const guitarThread: PrototypeThread = {
  id: 'person:guitar', contactId: '', channel: 'sms', name: 'Guitar Dad', student: 'Ava', initials: 'GD',
  email: '', phone: '415 444 4400', stage: '', interest: '', nextAction: '', note: '', unread: false,
  messages: [
    { id: 'guitar-1', channel: 'sms', direction: 'outbound', body: broadcastBody, time: broadcastAt, delivery: 'Sent to 5 contacts' },
    { id: 'guitar-2', channel: 'sms', direction: 'inbound', body: 'Confirm!', time: 'Yesterday · 6:02 PM' },
  ],
}

export default function BroadcastMessageExample() {
  const mobile = useIsMobile()
  const [view, setView] = useState<'list' | 'broadcast' | 'person'>('list')
  const [draft, setDraft] = useState('')
  const [sent, setSent] = useState<PrototypeMessage[]>([])
  const workspace = useRef<HTMLDivElement>(null)
  const [workspaceHeight, setWorkspaceHeight] = useState<number>()
  // Same measurement the inbox uses: fill from the header down to the viewport edge.
  useEffect(() => {
    const resize = () => {
      if (workspace.current) setWorkspaceHeight(Math.max(360, window.innerHeight - workspace.current.getBoundingClientRect().top - (mobile ? 12 : 28)))
    }
    resize()
    window.addEventListener('resize', resize)
    return () => window.removeEventListener('resize', resize)
  }, [view, mobile])
  const send = () => {
    if (!draft.trim()) return
    setSent(current => [...current, { id: `sent-${current.length}`, channel: 'sms', direction: 'outbound', body: draft.trim(), time: 'Now' }])
    setDraft('')
  }

  return <PageContainer>
    {view === 'list' ? <>
      <PageHeader title="Communications" />
      <ResponsiveDataTable rows={conversations} getRowKey={row => row.key} ariaLabel="Conversations" minDesktopWidth={440}
        emptyContent="No conversations yet." onRowClick={row => setView(row.broadcast ? 'broadcast' : 'person')} columns={[
          { id: 'name', header: 'Name', width: 'minmax(260px, 2fr)', render: row => <div style={{ display: 'flex', alignItems: 'center', gap: spacing.sm, minWidth: 0 }}>
            {row.broadcast
              ? <span style={{ color: colors.tealDark, display: 'inline-flex', flexShrink: 0 }}><Users size={18} aria-hidden="true" /></span>
              : row.meta.startsWith('Unread') ? <span style={{ color: colors.tealDark, display: 'inline-flex', flexShrink: 0 }}><ArrowDownLeft size={18} aria-hidden="true" /></span> : null}
            <div style={{ minWidth: 0 }}>
              <PersonName>{row.name}</PersonName>
              <div style={metaStyle}>{row.meta}</div>
            </div>
          </div> },
          { id: 'time', header: 'Last contact', width: 'minmax(130px, .7fr)', render: row => row.time },
        ]} />
    </> : null}

    {view === 'broadcast' ? <>
      <PageHeader title={messageLabel} onBack={() => setView('list')} backLabel="Back to Communications" />
      <div ref={workspace}>
        <SurfacePanel padding="0" style={{ height: workspaceHeight ?? 'max(440px, calc(100dvh - 160px))', overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
          <div style={{ height: mobile ? 168 : 188, flexShrink: 0, display: 'flex', minHeight: 0, padding: `${spacing.md} 0`, borderBottom: `1px solid ${colors.borderLight}` }}>
            <PrototypeSmsConversation thread={baseThread} mobile={mobile} draft="" onChange={() => {}} onSend={() => {}} live compact hideReplyBar />
          </div>
          <div style={{ flex: 1, minHeight: 0, overflowY: 'auto' }}>
            <ResponsiveDataTable rows={recipients} getRowKey={row => row.id} ariaLabel="Recipients" minDesktopWidth={380} style={{ border: 'none', borderRadius: 0 }}
              emptyContent="No recipients." onRowClick={() => setView('person')} columns={[
                { id: 'name', header: 'Contact', width: 'minmax(200px, 1.4fr)', render: row => <div style={{ display: 'flex', alignItems: 'center', gap: spacing.sm, minWidth: 0 }}>
                  {row.awaiting && <span style={{ color: colors.tealDark, display: 'inline-flex', flexShrink: 0 }} title="Awaiting your reply"><ArrowDownLeft size={16} aria-hidden="true" /></span>}
                  <PersonName>{row.name}</PersonName>
                </div> },
                { id: 'state', header: '', width: 'minmax(110px, .8fr)', render: row => row.failed
                  ? <span style={{ color: colors.error }}>Not delivered</span>
                  : row.replied ? <span style={{ color: colors.textSecondary }}>Replied</span> : <span style={{ color: colors.textMuted }}>—</span> },
                { id: 'time', header: 'Last reply', width: 'minmax(110px, .6fr)', render: row => row.replied },
              ]} />
          </div>
        </SurfacePanel>
      </div>
    </> : null}

    {view === 'person' ? <>
      <PageHeader title="Guitar Dad" onBack={() => setView('broadcast')} backLabel="Back to message"
        right={<span style={{ ...typography.helper, color: colors.textSecondary }}>Ava · 415 444 4400 · SMS</span>} />
      <div ref={workspace}>
        <SurfacePanel padding="0" style={{ height: workspaceHeight ?? 'max(440px, calc(100dvh - 160px))', overflow: 'hidden' }}>
          <PrototypeSmsConversation thread={{ ...guitarThread, messages: [...guitarThread.messages, ...sent] }} mobile={mobile} draft={draft} onChange={setDraft} onSend={send} live />
        </SurfacePanel>
      </div>
    </> : null}
  </PageContainer>
}

