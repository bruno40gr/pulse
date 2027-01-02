'use client'

import { useId, useState, type ReactNode } from 'react'
import { Button, DenseSectionPanel, DetailField, FieldGrid, FieldRow, FieldValue, Input, SlidePanel, SlidePanelHeader } from '@/components/academy/ui'
import { SlidePanelContent } from '@/components/ui/SlidePanelContent'
import { formatScheduleDate } from '@/lib/academy/academy-enrollment-schedule'
import { spacing } from '@/lib/academy/tokens'
import { MetadataRow } from './MetadataRow'
import { birthdayAge } from '@/lib/academy/lead-birthday'
import type { FamilyAction, PreviewContact } from '@/lib/academy/academy-family-preview'

export function ContactEditor({ contact, accountId, onApply, dependentCount, title = 'Contact details', actions, hideName = false, compact = false, horizontal = false, readOnly = false, lockEmail = false, list = false, birthdayFirst = false, identity, editLabel = 'Edit contact', editBelow = false, panelEdit = false, panelOpen = true, children }: { contact: PreviewContact; accountId: string; onApply: (action: FamilyAction) => string | null | Promise<string | null>; dependentCount?: number; title?: string; actions?: ReactNode; hideName?: boolean; compact?: boolean; horizontal?: boolean; readOnly?: boolean; lockEmail?: boolean; list?: boolean; birthdayFirst?: boolean; identity?: ReactNode; editLabel?: string; editBelow?: boolean; panelEdit?: boolean; panelOpen?: boolean; children?: ReactNode }) {
  const id = useId()
  const [editing, setEditing] = useState(false)
  const [original, setOriginal] = useState(contact)
  const changed = (['firstName', 'lastName', 'phone', 'email', 'birthday'] as const)
    .some(field => (original[field] || '') !== (contact[field] || ''))
  const [draft, setDraft] = useState(contact)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const formId = `${id}-contact`
  const age = contact.birthday ? birthdayAge(contact.birthday) : null
  const showForm = editing && !readOnly
  const close = () => { setEditing(false); setError('') }
  const begin = () => { setOriginal(contact); setDraft(contact); setEditing(true) }
  const editButton = <Button variant={editBelow ? 'ghost' : 'secondary'} size={list ? 'sm' : 'md'} onClick={begin}>{editLabel}</Button>
  const formActions = <div key="editing" style={{ display: 'flex', flexWrap: 'wrap', gap: spacing.sm }}><Button variant="secondary" onClick={close}>Cancel</Button><Button type="submit" form={formId} disabled={saving}>Save</Button></div>
  const form = <form id={formId} onSubmit={async event => { event.preventDefault(); if (saving) return; if (changed) { setError('These details changed. Cancel and reopen the contact to see the latest version.'); return } setSaving(true); try { const message = await onApply({ kind: 'contact-details', accountId, contact: draft }); setError(message || ''); if (!message) setEditing(false) } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not save contact.') } finally { setSaving(false) } }}><FieldGrid>{(['firstName', 'lastName', 'email', 'phone', 'birthday'] as const).map(field => { const label = { firstName: 'First name', lastName: 'Last name', email: 'Email', phone: 'Phone', birthday: 'Birthday' }[field]; return <Input key={field} disabled={lockEmail && field === 'email'} label={label} required={field === 'firstName' || field === 'lastName'} type={field === 'email' ? 'email' : field === 'phone' ? 'tel' : field === 'birthday' ? 'date' : 'text'} value={draft[field] || ''} onChange={event => setDraft(current => ({ ...current, [field]: event.target.value }))} /> })}</FieldGrid>{error && <p role="alert">{error}</p>}</form>
  const fields = list ? <div>
    {!hideName && <FieldRow label="Name" labelWidth="35%"><FieldValue>{contact.firstName} {contact.lastName}</FieldValue></FieldRow>}
    {(birthdayFirst ? ['birthday', 'email', 'phone'] as const : ['email', 'phone', 'birthday'] as const).map(field => <FieldRow key={field} labelWidth="35%" label={{ email: 'Email', phone: 'Phone', birthday: 'Birthday' }[field]}><FieldValue>{field === 'birthday' && contact.birthday ? formatScheduleDate(contact.birthday, { month: 'short', day: 'numeric', year: 'numeric' }) : contact[field] || 'Not added'}</FieldValue></FieldRow>)}
  </div> : compact ? (contact.email?.trim() || contact.phone?.trim() || age !== null) ? <MetadataRow label={`${title} contact summary`}>{contact.email?.trim() && <span>{contact.email}</span>}{contact.phone?.trim() && <span>{contact.phone}</span>}{age !== null && <span>{age}yo</span>}</MetadataRow> : null : horizontal ? <MetadataRow label={`${title} metadata`}>{!hideName && <DetailField label="Name" value={`${contact.firstName} ${contact.lastName}`} />}<DetailField label="Email" value={contact.email || 'Not added'} /><DetailField label="Phone" value={contact.phone || 'Not added'} /><DetailField label="Birthday" value={contact.birthday || 'Not added'} /></MetadataRow> : <FieldGrid>{!hideName && <DetailField label="Name" value={`${contact.firstName} ${contact.lastName}`} />}<DetailField label="Email" value={contact.email || 'Not added'} /><DetailField label="Phone" value={contact.phone || 'Not added'} /><DetailField label="Birthday" value={contact.birthday || 'Not added'} /></FieldGrid>
  return <>
    <DenseSectionPanel contentStyle={compact || list ? { display: 'flex', flexDirection: 'column', gap: compact ? spacing.xl : spacing.md } : undefined} title={title} headerAlignment={list ? 'center' : 'flex-start'} actions={readOnly ? actions : showForm && !panelEdit ? formActions : <div key="viewing" style={{ display: 'flex', flexWrap: 'wrap', gap: spacing.sm }}>{actions}{!editBelow && editButton}</div>}>
      {dependentCount !== undefined && <DetailField label="Dependents" value={String(dependentCount)} />}
      {identity}
      {showForm && !panelEdit ? form : fields}
      {editBelow && !readOnly && !showForm && <div>{editButton}</div>}
      {children}
    </DenseSectionPanel>
    {panelEdit && <SlidePanel isOpen={showForm && panelOpen} onClose={close} width="min(100%, 480px)" viewportWidthOnly ariaLabel={editLabel}>
      <SlidePanelHeader title={editLabel} onClose={close} actions={formActions} />
      <SlidePanelContent tone="default">{form}</SlidePanelContent>
    </SlidePanel>}
  </>
}
