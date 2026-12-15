'use client'

import { Mail } from 'lucide-react'
import { useContext, useState, type ReactNode } from 'react'
import { Button, EmptyState, FieldValue, SlidePanel, SlidePanelHeader, SurfacePanel } from '@/components/academy/ui'
import { ControlButton } from '@/components/academy/ui/ControlButton'
import { Disclosure } from '@/components/academy/ui/Disclosure'
import PrototypeSmsConversation from '@/components/academy/inbox/PrototypeSmsConversation'
import PrototypeEmailComposer, { type PrototypeEmailDraft } from '@/components/academy/inbox/PrototypeEmailComposer'
import { initialMockTemplates } from '@/lib/academy/prototype-messaging'
import { PROTOTYPE_EMAIL, type PrototypeThread } from '@/lib/academy/conversations-prototype'
import { useIsMobile } from '@/lib/academy/useMediaQuery'
import { colors, spacing, typography } from '@/lib/academy/tokens'
import { formatMessageTimestamp } from '@/lib/academy/message-timestamp'
import { formatScheduleDate } from '@/lib/academy/academy-enrollment-schedule'
import type { WorkspaceSectionProps } from './WorkspaceSections'
import styles from './StudentWorkspace.module.css'
import { ProfileComposerCancelContext } from '@/components/inbox/ProfileComposerToolbar'

export function StudentCommunication({ account, students, location, channel, drafts, onDraft }: WorkspaceSectionProps) {
  const [templates, setTemplates] = useState(initialMockTemplates)
  const draftPrefix = `${account.id}:communication:${students.map(student => student.id).join(',')}`
  const holder = students.find(student => student.id === account.holderId)
  const manager = students.flatMap(student => student.family).find(member => member.id === account.holderId)
  const selectedStudent = students.find(student => student.id === location.studentId)
  const person = selectedStudent ? { id: selectedStudent.id, name: `${selectedStudent.firstName} ${selectedStudent.lastName}`, email: selectedStudent.email, phone: selectedStudent.phone, student: selectedStudent.firstName } : { id: account.holderId, name: account.holderName, email: account.email, phone: holder?.phone || manager?.phone || '', student: students.map(student => student.firstName).join(', ') }
  const messages = students.flatMap(student => student.messages.map(message => ({ ...message, student }))).sort((a, b) => a.timestamp.localeCompare(b.timestamp))
  // Preview fixtures have no provider thread IDs: group only matching student + subject.
  const threads = [...new Set(messages.filter(message => message.channel === 'email').map(message => `${message.student.id}:${(message.subject || 'No subject').replace(/^(re:\s*)+/i, '').toLowerCase()}`))].map(id => {
    const entries = messages.filter(message => message.channel === 'email' && `${message.student.id}:${(message.subject || 'No subject').replace(/^(re:\s*)+/i, '').toLowerCase()}` === id)
    return { id, subject: entries[0].subject || 'No subject', messages: entries }
  }).sort((a, b) => b.messages.at(-1)!.timestamp.localeCompare(a.messages.at(-1)!.timestamp))
  const smsThread: PrototypeThread = { id: `${draftPrefix}:sms`, contactId: person.id, channel: 'sms', name: person.name, student: person.student, initials: person.name.split(' ').map(part => part[0]).join(''), email: person.email, phone: person.phone, stage: '', interest: '', nextAction: '', note: '', unread: false, messages: messages.filter(message => message.channel === 'sms').map(message => ({ id: `${message.student.id}:${message.id}`, channel: 'sms', direction: message.direction, body: message.text, timestamp: message.timestamp, time: formatMessageTimestamp(message.timestamp) })) }
  return <CommunicationCanvas channel={channel} person={person} smsThread={smsThread} draftPrefix={draftPrefix} drafts={drafts} onDraft={onDraft}
    threads={threads.map(thread => ({ ...thread, messages: thread.messages.map(message => ({ ...message,
      from: message.direction === 'inbound' ? person.email : PROTOTYPE_EMAIL,
      to: message.direction === 'inbound' ? PROTOTYPE_EMAIL : person.email,
    })) }))}
    renderEmail={({ draft, onChange, onBack, replying }) => <PrototypeEmailComposer name={person.name} email={person.email} student={person.student} draft={draft} onChange={onChange} onSend={() => {}} signatureHtml="" senderName="Preview staff" disabled people={[person]} templates={templates} onCreateTemplate={template => setTemplates(current => [...current, template])} onCollapse={onBack} onDiscard={() => {}} replying={replying} />} />
}

export type CommunicationThread = { id: string; subject: string; messages: { id: string; text: string; timestamp: string; direction: 'inbound' | 'outbound'; from?: string; to?: string }[] }
export function CommunicationCanvas({ person, channel, smsThread, threads, draftPrefix: key, drafts, onDraft, renderEmail, liveSms, notice, emailHistoryPending, renderDraftPanel, composeInPlace = false, smsRecipientControl, smsHistoryPending, smsHistoryError }: {
  person: { name: string; phone: string; email: string }; channel: 'sms' | 'email'; smsThread: PrototypeThread; threads: CommunicationThread[]
  draftPrefix: string; drafts: Record<string, string>; onDraft: (key: string, value: string) => void
  renderEmail: (options: { draft: PrototypeEmailDraft; onChange: (draft: PrototypeEmailDraft) => void; onBack: () => void; replying: boolean; threadId?: string }) => ReactNode
  liveSms?: { onSend: (body: string) => void; disabled: boolean; onDraft?: () => Promise<string> }; notice?: ReactNode; emailHistoryPending?: boolean
  renderDraftPanel?: (options: { name: string; close: () => void; children: ReactNode }) => ReactNode
  composeInPlace?: boolean; smsRecipientControl?: ReactNode; smsHistoryPending?: boolean; smsHistoryError?: string
}) {
  const profileCompose = useContext(ProfileComposerCancelContext)
  const [composing, setComposing] = useState(false)
  const [replyingTo, setReplyingTo] = useState<string | null>(null)
  const [selectedEmail, setSelectedEmail] = useState<string | null>(null)
  const [mobileReader, setMobileReader] = useState(false)
  const mobile = useIsMobile()
  const emailDraft = { subject: drafts[`${key}:subject`] || '', html: drafts[`${key}:html`] || '' }
  const sms = drafts[`${key}:sms`] || ''
  const active = threads.find(thread => thread.id === selectedEmail) || threads[0]
  const replyKey = active ? `${key}:reply:${active.id}` : ''
  const replyDraft: PrototypeEmailDraft = { subject: drafts[`${replyKey}:subject`] || '', html: drafts[`${replyKey}:html`] || '' }
  function openComposer(reply: boolean) {
    if (reply && active) {
      if (!replyDraft.subject) onDraft(`${replyKey}:subject`, `Re: ${active.subject.replace(/^(re:\s*)+/i, '')}`)
      setReplyingTo(active.id)
      return
    }
    setComposing(true)
  }
  const inlineReply = active && replyingTo === active.id
  function composer(draft: PrototypeEmailDraft, draftKey: string, inline: boolean) {
    return renderEmail({ draft, onChange: value => { onDraft(`${draftKey}:subject`, value.subject); onDraft(`${draftKey}:html`, value.html) }, onBack: () => inline ? setReplyingTo(null) : setComposing(false), replying: inline, threadId: inline ? active?.id : undefined })
  }
  if (channel === 'email' && composeInPlace) return <section aria-label="Email composer" className={styles.communication}>
    {notice}
    {composer(emailDraft, key, false)}
  </section>
  const conversation = <>
    {channel === 'sms' && <SurfacePanel appearance="flat" padding="0" style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0, minWidth: 0, overflow: 'hidden', ...(profileCompose ? { border: 0, borderRadius: 0 } : {}) }}>
      <PrototypeSmsConversation historyPending={smsHistoryPending} historyError={smsHistoryError} recipientControl={smsRecipientControl} panelLayout compact={composeInPlace} thread={smsThread} mobile={mobile} draft={sms} onChange={value => onDraft(`${key}:sms`, value)} onSend={() => liveSms?.onSend(sms)} live={!!liveSms} onDraft={liveSms?.onDraft} sendDisabled={!liveSms || liveSms.disabled} />
    </SurfacePanel>}
    {channel === 'email' && <SurfacePanel appearance="flat" padding="0" style={{ overflow: 'hidden', display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
      <div className={styles.emailBrowser} data-reader={mobileReader}>
        <aside aria-label="Email conversations" className={styles.emailList}>
          {threads.map(thread => { const latest = thread.messages.at(-1)!; return <ControlButton kind="row" key={thread.id} selected={active?.id === thread.id} aria-pressed={active?.id === thread.id} aria-label={`Read email: ${thread.subject}`} onClick={() => { setSelectedEmail(thread.id); setReplyingTo(null); setMobileReader(true) }} style={{ display: 'block', borderRadius: 0, borderBottom: `1px solid ${colors.borderLight}`, padding: spacing.lg }}>
            <div style={{ ...typography.bodySmall, color: colors.text, overflowWrap: 'anywhere' }}>{latest.direction === 'inbound' ? '↙' : '↗'} {latest.from}</div>
            <div style={{ ...typography.bodySmall, color: colors.text, marginTop: spacing.sm }}>{formatScheduleDate(latest.timestamp.slice(0, 10))}</div>
            <strong style={{ display: 'block', marginTop: spacing.md }}>{thread.subject}</strong><p className={styles.emailSnippet}>{latest.text}</p>
          </ControlButton> })}
          {!threads.length && !emailHistoryPending && <EmptyState icon={<Mail />} title="No emails yet" />}
        </aside>
        <section aria-label="Email reader" className={styles.emailReader}>
          <div className={styles.emailBack}><Button variant="secondary" size="md" onClick={() => setMobileReader(false)}>Back to emails</Button></div>
          {active ? <>
            <header className={styles.toolbar} style={{ justifyContent: 'space-between', marginBottom: spacing.lg }}><h3 style={{ ...typography.h2, margin: 0 }}>{active.subject}</h3></header>
            {active.messages.map((message, index) => {
              const sender = message.from
              const header = <div className={styles.emailMessageHeader}><strong style={{ overflowWrap: 'anywhere' }}>{message.direction === 'inbound' ? '↙' : '↗'} {sender}</strong><span style={{ ...typography.bodySmall, color: colors.text }}>{formatMessageTimestamp(message.timestamp)}</span></div>
              const body = <div className={styles.emailMessageContent}><dl className={styles.emailMetadata}><dt>From</dt><dd>{sender}</dd><dt>To</dt><dd>{message.to}</dd></dl><p className={styles.emailMessageBody}>{message.text}</p></div>
              return index < active.messages.length - 1 ? <Disclosure key={message.id} summary={header} className={styles.emailMessage}>{body}</Disclosure> : <article key={message.id} className={styles.emailMessage}>{header}{body}</article>
            })}
            {inlineReply ? <section aria-label="Reply to email" className={styles.emailReply}>
              <div className={styles.emailMessageHeader}><h4>Reply to {person.name}</h4><Button variant="secondary" size="md" onClick={() => setReplyingTo(null)}>Close reply</Button></div>
              {composer(replyDraft, replyKey, true)}
            </section> : <Button variant="secondary" size="md" onClick={() => openComposer(true)}>{replyDraft.subject || replyDraft.html ? 'Continue reply' : 'Reply'}</Button>}
          </> : <EmptyState icon={<Mail />} title="Select an email to read" />}
        </section>
      </div>
    </SurfacePanel>}
  </>
  const recipientDetails = <section aria-label={`Messaging ${person.name}`} style={{ flexShrink: 0, minWidth: 0 }}>
    <FieldValue style={{ display: 'flex', alignItems: 'baseline', flexWrap: 'wrap', gap: spacing.sm }}><strong>Messaging {person.name}</strong><span style={{ color: colors.textSecondary }}>{channel === 'sms' ? person.phone || 'No phone number on file' : person.email || 'No email address on file'}</span></FieldValue>
  </section>
  return <section aria-label="Communication" className={styles.communication}>
    {channel === 'email' && <header className={styles.communicationToolbar}>
      {recipientDetails}
      <Button variant="secondary" size="md" onClick={() => openComposer(false)}>{emailDraft.subject || emailDraft.html ? 'Continue draft' : 'New email'}</Button>
    </header>}
    {channel !== 'email' && !profileCompose && recipientDetails}
    {notice}
    {conversation}
    {composing && (() => {
      const close = () => setComposing(false)
      const children = <div className={styles.communicationDraft} style={{ background: colors.surfaceMuted }}><div className={styles.communicationDraftInner}>
        <SurfacePanel appearance="flat" padding={spacing.lg}>{composer(emailDraft, key, false)}</SurfacePanel>
      </div></div>
      return renderDraftPanel ? renderDraftPanel({ name: person.name, close, children }) : <SlidePanel isOpen fullScreen ariaLabel="Email drafting workspace" onClose={close}>
        <SlidePanelHeader title="Draft email" subtitle={person.name} onBack={close} backLabel="Back to email conversation" onClose={close} />
        {children}
      </SlidePanel>
    })()}
  </section>
}