'use client'

import { useContext, useEffect, useRef, useState } from 'react'
import { ContactComposerContext, ProfileComposerCancelContext, ProfileComposerToolbar } from '@/components/inbox/ProfileComposerToolbar'
import { Sparkles } from 'lucide-react'
import { Button, Textarea, Notice, emptyTextStyle } from '@/components/academy/ui'
import { colors, spacing, typography } from '@/lib/academy/tokens'
import { fillMockTemplate, type MockRecipient } from '@/lib/academy/prototype-messaging'
import type { PrototypeThread } from '@/lib/academy/conversations-prototype'
import { formatMessageTimestamp } from '@/lib/academy/message-timestamp'

import PrototypeSmsPreview from '@/components/academy/inbox/PrototypeSmsPreview'
import { useMediaQuery } from '@/lib/academy/useMediaQuery'
import styles from './PrototypeSmsConversation.module.css'
import { LoadingSkeleton } from '@/components/ui/LoadingSkeleton'

/** Mirrors the live SMS inbox's bubble/reply-bar presentation; never calls its handlers. */
export default function PrototypeSmsConversation({ thread, mobile, draft, onChange, onSend, recipients, disabled = false, sendDisabled = false, panelLayout = false, live = false, onDraft, compact = false, recipientControl, historyPending = false, historyError }: {
  thread: PrototypeThread; mobile: boolean; draft: string; onChange: (value: string) => void; onSend: () => void; recipients?: MockRecipient[]
  disabled?: boolean; sendDisabled?: boolean; panelLayout?: boolean; live?: boolean; onDraft?: () => Promise<string>; compact?: boolean; recipientControl?: import('react').ReactNode; historyPending?: boolean; historyError?: string
}) {
  const contact = useContext(ContactComposerContext)
  const cancelProfileCompose = useContext(ProfileComposerCancelContext)
  const wide = useMediaQuery('(min-width: 1000px)')
  const desktop = wide && !compact
  const [drafting, setDrafting] = useState(false)
  const [draftError, setDraftError] = useState('')
  async function draftWithAI() {
    if (drafting || disabled) return
    setDrafting(true); setDraftError('')
    try {
      const body = await onDraft?.()
      if (!body) throw new Error('Could not draft a reply.')
      onChange(body)
    } catch (error) { setDraftError(error instanceof Error ? error.message : 'Could not draft a reply.') }
    finally { setDrafting(false) }
  }
  const missingPhone = recipients?.filter(person => !person.phone) || []
  const previewRecipient = recipients?.find(person => person.phone)
  const previewName = recipients ? previewRecipient?.name || 'Message preview' : thread.name
  const previewBody = recipients ? fillMockTemplate(draft, previewRecipient) : draft
  const profileCompose = !!cancelProfileCompose
  const showHistory = !recipients || recipients.length === 1
  const end = useRef<HTMLDivElement>(null)
  useEffect(() => { end.current?.scrollIntoView({ block: 'nearest' }) }, [thread.id, thread.messages.length])
  return <section aria-label="Text message composer" style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0, minWidth: 0, overflow: 'hidden' }}>
    {contact?.mobile ? recipientControl : cancelProfileCompose && <ProfileComposerToolbar channel="sms" recipientName={previewName} recipientControl={recipientControl} onCancel={cancelProfileCompose}><Button disabled={disabled || sendDisabled || !draft.trim()} onClick={onSend}>Send</Button></ProfileComposerToolbar>}
    <div aria-label="SMS workspace" className={contact ? undefined : profileCompose ? styles.profileLayout : panelLayout ? styles.panelLayout : undefined} style={{ display: 'grid', gridTemplateColumns: contact ? 'minmax(0, 1fr)' : profileCompose ? undefined : panelLayout ? undefined : desktop ? 'minmax(0, 3fr) minmax(0, 7fr)' : 'minmax(0, 1fr)', flex: 1, minWidth: 0, minHeight: 0, overflow: profileCompose ? 'auto' : 'hidden' }}>
    <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0, minHeight: 0, overflow: 'hidden' }}>
    {missingPhone.length > 0 && <Notice variant="warning" title="Excluded from sending" style={{ margin: spacing.md }}>{missingPhone.map(person => `${person.name} — No phone number`).join(', ')}</Notice>}
    {showHistory && <div role="region" aria-label="SMS history" style={{ flex: 1, minHeight: 180, maxHeight: recipients ? 320 : undefined, overflowY: 'auto', padding: mobile || profileCompose ? spacing.md : `${spacing['2xl']} ${spacing['3xl']}`, display: 'flex', flexDirection: 'column', gap: spacing.md }}>
      {recipients && <strong style={{ ...typography.bodySmall, color: colors.textSecondary }}>SMS history with {thread.name}</strong>}
      {historyPending && <LoadingSkeleton label="Loading SMS history" />}
      {historyError && <Notice variant="error">{historyError}</Notice>}
      {!historyPending && !historyError && !thread.messages.length && <p style={emptyTextStyle}>No text messages yet. Write one below.</p>}
      {!historyPending && thread.messages.map(message => <div key={message.id} style={{ display: 'flex', justifyContent: message.direction === 'outbound' ? 'flex-end' : 'flex-start' }}>
        <div style={{ maxWidth: '92%' }}>
          <div style={{ maxWidth: mobile ? '100%' : '620px', padding: `${spacing.sm} ${spacing.md}`, borderRadius: message.direction === 'outbound' ? '16px 16px 4px 16px' : '16px 16px 16px 4px', background: message.direction === 'outbound' ? (panelLayout ? colors.link : '#007AFF') : colors.backgroundSecondary, color: message.direction === 'outbound' ? 'white' : colors.text, fontSize: typography.sizeBase, fontFamily: typography.fontSans, lineHeight: 1.5, border: message.direction === 'inbound' ? `1px solid ${colors.border}` : 'none', wordBreak: 'break-word', whiteSpace: 'pre-wrap' }}>{message.body}</div>
          <div style={{ fontSize: typography.sizeXs, color: panelLayout ? colors.textSecondary : colors.textMuted, marginTop: 4, textAlign: message.direction === 'outbound' ? 'right' : 'left' }}>{message.timestamp ? formatMessageTimestamp(message.timestamp) : message.time}{message.status ? ` · ${message.status}` : ''}{message.simulated ? ' · Mock only — not sent' : ''}</div>
        </div>
      </div>)}
      <div ref={end} />
    </div>}
    <div style={{ padding: mobile ? spacing.md : spacing['2xl'], borderTop: `1px solid ${colors.border}`, background: colors.surface, display: 'flex', flexDirection: 'column', gap: spacing.sm, flexShrink: 0 }}>
      <div>
        <Textarea disabled={disabled} aria-label="SMS message" value={draft} onChange={event => onChange(event.target.value)} onKeyDown={event => { if (!profileCompose && event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); if (!disabled && !sendDisabled && draft.trim()) onSend() } }} placeholder={recipients ? 'Write a text message…' : `Reply to ${thread.name}...`} style={{ width: '100%', minHeight: 60, maxHeight: 120, resize: 'none' }} />
      </div>
      {draftError && <Notice variant="error">{draftError}</Notice>}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: spacing.md }}>
        {!live && <Button variant="secondary" size={panelLayout ? 'md' : 'sm'} onClick={() => onChange(draft.trim() ? `Hi ${recipients ? '{{firstName}}' : thread.name.split(' ')[0]}! ${draft.trim()}` : `Hi ${recipients ? '{{firstName}}' : thread.name.split(' ')[0]}! Thanks for reaching out. What days and times work best for you?`)}><Sparkles size={12} />{draft.trim() ? 'Polish with AI' : 'Draft with AI'} (sample)</Button>}
        {live && onDraft && <Button variant="secondary" size="sm" disabled={disabled || drafting} onClick={() => void draftWithAI()}><Sparkles size={12} />{drafting ? 'Drafting…' : draft.trim() ? 'Polish with AI' : 'Draft with AI'}</Button>}
        {!onDraft && live && <span />}
        {(contact?.mobile || !cancelProfileCompose) && <Button size={contact?.mobile ? 'toolbar' : 'md'} onClick={onSend} disabled={disabled || sendDisabled || !draft.trim() || (recipients && (!recipients.some(person => person.phone)))}>Send</Button>}
      </div>
      {draft.trim() && <span style={{ fontSize: typography.sizeSm, color: panelLayout ? colors.textSecondary : colors.textMuted }}>SMS · {Math.ceil(draft.length / 160)} {live ? 'estimated' : 'sample'} segment{draft.length > 160 ? 's' : ''}</span>}
    </div>
    </div>
    {!contact && (profileCompose || desktop || panelLayout) && <aside className={panelLayout ? styles.preview : undefined} aria-label="SMS preview pane" style={{ minWidth: 0, minHeight: 0, overflowY: 'auto', borderLeft: `1px solid ${colors.border}`, background: colors.backgroundSecondary, padding: spacing.xl, display: 'flex', flexDirection: 'column', justifyContent: 'safe center' }}><PrototypeSmsPreview name={previewName} body={previewBody} highContrast={panelLayout} /></aside>}
  </div>
  </section>
}
