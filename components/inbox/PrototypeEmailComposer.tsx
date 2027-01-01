'use client'

import { useContext, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { ContactComposerContext, ProfileComposerCancelContext, ProfileComposerToolbar } from './ProfileComposerToolbar'
import { Bold, Italic, Underline, List, ListOrdered, Send } from 'lucide-react'
import { ComposerFooter } from '@/components/ui/ComposerFooter'
import { Button, Notice, Modal, ModalHeader, ModalBody, ModalFooter, PageHeader } from '@/components/ui'
import { Checkbox } from '@/components/ui/Checkbox'
import { emailFooterOptions } from '@/lib/conversation-signature'
import { EmailComposerFields } from './EmailComposerFields'
import styles from './EmailComposer.module.css'
import { ControlButton } from '@/components/ui/ControlButton'
import { colors, spacing, typography } from '@/lib/tokens'
import { PROTOTYPE_EMAIL } from '@/lib/conversations-prototype'
import { prototypeHtmlText, prototypePreviewDocument, sanitizePrototypeHtml } from '@/lib/conversations-prototype-html'
import { unresolvedEmailPlaceholders } from '@/lib/headliner-email-templates'

export type PrototypeEmailDraft = { subject: string; html: string; recipients?: MockEmailRecipients; bodyText?: string; contactOnly?: boolean; contextThreadId?: string }
import PrototypeTemplates from '@/components/inbox/PrototypeTemplates'
import SharedEmailTemplates from '@/components/inbox/SharedEmailTemplates'
import { PrototypeEmailRecipients } from '@/components/inbox/PrototypeRecipients'
import { fillMockTemplate, mockTextHtml, validMockEmailRecipients, type MockEmailRecipients, type MockRecipient, type MockTemplate } from '@/lib/prototype-messaging'

const line: CSSProperties = { display: 'flex', alignItems: 'center', gap: spacing.sm, flexWrap: 'wrap' }

export default function PrototypeEmailComposer({ name, email, student, draft, onChange, onSend, people, templates, onCreateTemplate, signatureHtml, signatureImageUrl, companyLogoUrl, includeSignatureByDefault = true, senderName, senderEmail = PROTOTYPE_EMAIL, disabled = false, fromControl, recipientSummary, sendLabel = 'Send email', title, onBack, hideSendAction = false, allowBccOnly = false, sharedTemplateTenantId, footerLeadingAction }: {
  footerLeadingAction?: ReactNode
  sharedTemplateTenantId?: string
  name: string; email: string; student: string; draft: PrototypeEmailDraft
  onChange: (draft: PrototypeEmailDraft) => void
  onSend: (body: string, html: string) => void
  signatureHtml: string; senderName: string
  signatureImageUrl?: string
  companyLogoUrl?: string
  includeSignatureByDefault?: boolean
  senderEmail?: string; disabled?: boolean
  fromControl?: ReactNode; recipientSummary?: ReactNode; sendLabel?: string
  title?: string; onBack?: () => void; hideSendAction?: boolean
  allowBccOnly?: boolean
  onCollapse: () => void; onDiscard: () => void; replying: boolean; people: MockRecipient[]; templates: MockTemplate[]; onCreateTemplate: (template: MockTemplate) => void
}) {
  const mobileContact = useContext(ContactComposerContext)?.mobile
  const cancelProfileCompose = useContext(ProfileComposerCancelContext)
  const [managingRecipients, setManagingRecipients] = useState(false)
  const [mode, setMode] = useState<'write' | 'preview'>('write')
  const [undo, setUndo] = useState<PrototypeEmailDraft | null>(null)
  const [dismissedPlaceholders, setDismissedPlaceholders] = useState<string | null>(null)
  const editor = useRef<HTMLDivElement>(null)
  const savedSelection = useRef<Range | null>(null)
  const [includeSignature, setIncludeSignature] = useState<boolean | null>(null)
  const [includeLogo, setIncludeLogo] = useState<boolean | null>(null)
  const footer = emailFooterOptions(signatureHtml, signatureImageUrl, companyLogoUrl, includeSignature ?? includeSignatureByDefault, includeLogo ?? (includeSignatureByDefault && !!signatureImageUrl))
  const trustedImages = footer.logoUrl ? [footer.logoUrl] : []
  const messageHtml = () => sanitizePrototypeHtml(draft.html) + sanitizePrototypeHtml(footer.html, trustedImages)
  const placeholders = unresolvedEmailPlaceholders(`${draft.subject}\n${prototypeHtmlText(draft.html)}`)
  const placeholderKey = placeholders.join('|')
  const Templates = sharedTemplateTenantId ? SharedEmailTemplates : PrototypeTemplates
  useEffect(() => {
    if (mode === 'write' && editor.current && editor.current.innerHTML !== draft.html) {
      editor.current.innerHTML = sanitizePrototypeHtml(draft.html)
    }
  }, [draft.html, mode])

  function rememberSelection() {
    const selection = window.getSelection()
    if (selection?.rangeCount && editor.current?.contains(selection.getRangeAt(0).commonAncestorContainer)) savedSelection.current = selection.getRangeAt(0).cloneRange()
  }

  function format(command: string) {
    const target = editor.current
    if (!target || disabled) return
    const range = savedSelection.current
    target.focus()
    if (range && target.contains(range.commonAncestorContainer)) {
      const selection = window.getSelection()
      selection?.removeAllRanges(); selection?.addRange(range)
    }
    // Native editing commands preserve the browser's undo stack and work at a caret or on a selection.
    document.execCommand(command)
    rememberSelection()
    onChange({ ...draft, html: target.innerHTML })
  }

  // A disabled Send button must say what is missing; silence reads as a broken app.
  const sendBlockedReason = disabled ? ''
    : placeholders.length ? `Complete the placeholder ${placeholders.join(', ')} before sending.`
      : draft.recipients && !validMockEmailRecipients(draft.recipients, people, allowBccOnly) ? 'Add a recipient from this account who has an email address.'
        : ''

  const sendAction = !hideSendAction && <div aria-label="Email actions" style={{ ...line, justifyContent: 'flex-end', flexWrap: 'nowrap', flexShrink: 0 }}>
      <Button size={mobileContact ? 'toolbar' : 'md'} style={{ whiteSpace: 'nowrap' }} disabled={disabled || placeholders.length > 0 || !!draft.recipients && !validMockEmailRecipients(draft.recipients, people, allowBccOnly) || !draft.subject.trim() || !prototypeHtmlText(draft.html).trim()} onClick={() => { if (placeholders.length) return; const content = messageHtml(); onSend(prototypeHtmlText(content, trustedImages), content) }}><Send size={14} />{cancelProfileCompose ? 'Send' : sendLabel}</Button>
    </div>

  return <section aria-label="Email composer" style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0, width: '100%', minWidth: 0, maxWidth: '100%', overflowWrap: 'anywhere' }}>
    {mobileContact ? null : cancelProfileCompose ? <ProfileComposerToolbar channel="email" onCancel={cancelProfileCompose}>{sendAction}</ProfileComposerToolbar> : title ? <PageHeader title={title} onBack={onBack} backLabel="Back to Communications" right={sendAction} singleLine /> : !hideSendAction && !footerLeadingAction && <div style={{ padding: `${spacing.lg} ${spacing.xl}` }}>{sendAction}</div>}
    <div data-email-composer-body style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: `${spacing.lg} ${spacing.xl} ${spacing.xl}` }}>
      {sendBlockedReason && <p role="status" style={{ margin: `0 0 ${spacing.md}`, fontSize: typography.sizeSm, color: colors.textSecondary }}>{sendBlockedReason}</p>}
      <EmailComposerFields from={fromControl || <>{senderName} &lt;{senderEmail}&gt;</>} recipients={recipientSummary ? [{ label: 'To', content: recipientSummary }] : draft.recipients && !draft.contactOnly
        ? (['to', 'cc', 'bcc'] as const).filter(field => field === 'to' || draft.recipients![field].length).map(field => ({
          label: field === 'to' ? 'To' : field === 'cc' ? 'Cc' : 'Bcc',
          content: <div style={line}><span>{draft.recipients![field].length <= 3 ? draft.recipients![field].map(id => people.find(person => person.id === id)?.name || 'Recipient').join(', ') || 'No recipients selected' : `${draft.recipients![field].length} recipients`}</span>{field === 'to' && <Button variant="secondary" size="sm" onClick={() => setManagingRecipients(true)}>Manage recipients</Button>}</div>,
        }))
        : [{ label: 'To', content: <>{name} &lt;{email}&gt;</> }]}
        subject={draft.subject} onSubjectChange={subject => onChange({ ...draft, subject })} />
      {placeholders.length > 0 && dismissedPlaceholders !== placeholderKey && <Notice variant="warning" onDismiss={() => setDismissedPlaceholders(placeholderKey)} dismissLabel="Dismiss placeholder warning" style={{ marginTop: spacing.lg }}>Complete these placeholders before sending: {placeholders.join(', ')}. Confirm that the voicemail wording matches what you actually did.</Notice>}
      <div aria-label="Message input area" style={{ marginTop: spacing.lg, border: `1px solid ${colors.border}`, borderRadius: 8, background: colors.surface, minWidth: 0 }}>
        <div style={{ ...line, justifyContent: 'space-between', padding: spacing.sm, borderBottom: `1px solid ${colors.borderLight}` }}>
          <div aria-label="Email formatting" style={line}>
          {([{ command: 'bold', label: 'Bold', icon: Bold }, { command: 'italic', label: 'Italic', icon: Italic }, { command: 'underline', label: 'Underline', icon: Underline }, { command: 'insertUnorderedList', label: 'Bullets', icon: List }, { command: 'insertOrderedList', label: 'Numbering', icon: ListOrdered }] as const).map(({ command, label, icon: Icon }) => <Button type="button" variant="ghost" size="sm" key={command} disabled={disabled || mode !== 'write'} onMouseDown={event => { rememberSelection(); event.preventDefault() }} onClick={() => format(command)}><Icon size={15} aria-hidden="true" />{label}</Button>)}
          </div>
        <div aria-label="Template actions" style={{ ...line, marginLeft: 'auto', justifyContent: 'flex-end' }}>
        {undo && <Button variant="ghost" onClick={() => { onChange({ ...draft, subject: undo.subject, html: undo.html }); setUndo(null); setDismissedPlaceholders(null) }}>Undo template</Button>}
        <Templates key={sharedTemplateTenantId || 'preview'} tenantId={sharedTemplateTenantId || ''} compact triggerLabel="Use template" channel="email" templates={templates} onCreate={onCreateTemplate} currentBody={prototypeHtmlText(draft.html)} currentSubject={draft.subject} person={!draft.recipients || draft.recipients.to.length + draft.recipients.cc.length + draft.recipients.bcc.length === 1 ? people.find(person => person.id === draft.recipients?.to[0]) || { name, student } : undefined} onApply={(template) => {
          setUndo(draft)
          setDismissedPlaceholders(null)
          const person = !draft.recipients || draft.recipients.to.length + draft.recipients.cc.length + draft.recipients.bcc.length === 1 ? people.find(person => person.id === draft.recipients?.to[0]) || { name, student } : undefined
          const html = sanitizePrototypeHtml(template.html ? fillMockTemplate(template.html, person) : mockTextHtml(fillMockTemplate(template.body, person)))
          onChange({ ...draft, subject: fillMockTemplate(template.subject, person), html })
          setMode('write')
        }} />
        <ControlButton kind="toggle" aria-pressed={mode === 'preview'} selected={mode === 'preview'} onClick={() => setMode(mode === 'preview' ? 'write' : 'preview')}>{mode === 'preview' ? 'Write' : 'Preview'}</ControlButton>
        </div>
        </div>
      <div aria-label="Email signature options" style={{ ...line, padding: `${spacing.xs} ${spacing.md}`, borderBottom: `1px solid ${colors.borderLight}` }}>
        <Checkbox label="Include signature" checked={footer.hasSignature && (includeSignature ?? includeSignatureByDefault)} disabled={disabled || !footer.hasSignature} onChange={event => setIncludeSignature(event.target.checked)} />
        <Checkbox label="Include company logo" checked={!!footer.logoUrl && (includeLogo ?? (includeSignatureByDefault && !!signatureImageUrl))} disabled={disabled || !footer.logoUrl} onChange={event => setIncludeLogo(event.target.checked)} />
        <a href="/dashboard/settings" target="_blank" rel="noreferrer">{footer.hasSignature && footer.logoUrl ? 'Email signature settings' : 'Set up signature and logo in Settings'}</a>
      </div>
      {mode === 'write' && <div className={styles.writingArea}>
        <div ref={editor} className={styles.editor} data-placeholder="Write your message…" role="textbox" aria-label="Email body" aria-placeholder="Write your message…" aria-multiline="true" aria-readonly={disabled} contentEditable={!disabled} suppressContentEditableWarning onSelect={rememberSelection} onInput={event => onChange({ ...draft, html: event.currentTarget.innerHTML })}
          onPaste={event => {
            event.preventDefault()
            const selection = window.getSelection()
            if (!selection?.rangeCount) return
            const range = selection.getRangeAt(0)
            if (!editor.current?.contains(range.commonAncestorContainer)) return
            range.deleteContents()
            const text = document.createTextNode(event.clipboardData.getData('text/plain'))
            range.insertNode(text); range.setStartAfter(text); range.collapse(true)
            selection.removeAllRanges(); selection.addRange(range)
            onChange({ ...draft, html: editor.current.innerHTML })
          }} />
        {footer.html && <div aria-label="Your email signature" className={styles.signature}>
          {mobileContact && <div style={{ ...typography.bodySmall, color: colors.textSecondary }}>Signature</div>}
          <div dangerouslySetInnerHTML={{ __html: sanitizePrototypeHtml(footer.html, trustedImages) }} />
        </div>}
      </div>}
      {mode === 'preview' && <iframe title="Email preview" sandbox="" referrerPolicy="no-referrer" srcDoc={prototypePreviewDocument(messageHtml(), trustedImages)} style={{ border: 0, width: '100%', height: 390 }} />}
      </div>
    </div>
    {(mobileContact || footerLeadingAction) && <ComposerFooter sticky leading={footerLeadingAction}>{sendAction}</ComposerFooter>}
    {draft.recipients && <Modal isOpen={managingRecipients} onClose={() => setManagingRecipients(false)} ariaLabel="Manage recipients" size="lg">
      <ModalHeader title="Select email recipients" onClose={() => setManagingRecipients(false)} compact />
      <ModalBody style={{ display: 'flex', flexDirection: 'column' }}><PrototypeEmailRecipients people={people} recipients={draft.recipients} onChange={recipients => onChange({ ...draft, recipients })} fill /></ModalBody>
      <ModalFooter><Button onClick={() => setManagingRecipients(false)}>Done</Button></ModalFooter>
    </Modal>}
  </section>
}
