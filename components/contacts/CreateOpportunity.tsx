'use client'

import { useState } from 'react'
import { LEAD_COUNT_EVENT } from '@/lib/lead-count'
import { GROUP_PROGRAM_GROUPS, LESSON_PROGRAM_GROUPS } from '@/lib/lead-lesson-details'
import { SERVICE_TYPE_OPTIONS } from '@/lib/lead-value'
import { spacing } from '@/lib/tokens'
import { Button } from '@/components/ui/Button'
import { Notice } from '@/components/ui/Notice'
import { RecipientChip } from '@/components/ui/RecipientChip'
import { Select } from '@/components/ui/Select'
import { Modal, ModalBody, ModalFooter, ModalHeader } from '@/components/ui/Modal'

type Student = { id: string; name: string }
type Result = { person_id: string; result: 'created' | 'existing'; lead_ids: string[] }
type InquiryType = 'lesson_inquiry' | 'service_inquiry'

/** Group lessons and seasonal camps are date-limited but are still recorded as
 *  the opportunity's programme; no event or band is created here. */
const PROGRAM_GROUPS = [
  { label: 'Private lessons', options: LESSON_PROGRAM_GROUPS[0].options },
  { label: 'Semi-private lessons', options: LESSON_PROGRAM_GROUPS[1].options },
  { label: 'Headliner group lessons', options: GROUP_PROGRAM_GROUPS[0].options },
  { label: 'Headliner camps', options: GROUP_PROGRAM_GROUPS[1].options },
]

export default function CreateOpportunity({ tenantId, students, onClose }: { tenantId: string; students: Student[]; onClose: () => void }) {
  const [selected, setSelected] = useState<Student[]>(students)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [results, setResults] = useState<Result[] | null>(null)
  const [inquiryType, setInquiryType] = useState<InquiryType>('lesson_inquiry')
  const [label, setLabel] = useState('')
  const create = async () => {
    setSaving(true); setError('')
    try {
      const response = await fetch('/api/contacts/opportunities', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tenant_id: tenantId, person_ids: selected.map(student => student.id), inquiry_type: inquiryType, label }) })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error || 'Could not create opportunities.')
      if (!Array.isArray(body.opportunities)) throw new Error('The response could not be verified. Check Opportunities before retrying.')
      setResults(body.opportunities)
      window.dispatchEvent(new Event(LEAD_COUNT_EVENT))
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not create opportunities.') }
    finally { setSaving(false) }
  }
  return <Modal isOpen onClose={saving ? undefined : onClose} closeOnEscape={!saving} closeOnBackdrop={!saving} ariaLabel="Create opportunities">
    <ModalHeader title="Create opportunities" onClose={saving ? undefined : onClose} />
    {selected.length > 0 && <div role="group" aria-label="Selected students" style={{ display: 'flex', flexWrap: 'wrap', gap: spacing.xs, padding: `${spacing.md} ${spacing.xl} 0`, maxHeight: 108, overflowY: 'auto' }}>
      {selected.map(student => <RecipientChip key={student.id} name={student.name} removeLabel={`Remove ${student.name} from selected students`} onRemove={() => setSelected(current => current.filter(item => item.id !== student.id))} />)}
    </div>}
    <ModalBody style={{ display: 'grid', gap: '16px' }}>
      {error && <Notice variant="error">{error}</Notice>}
      {!selected.length ? <Notice variant="warning">Select existing students in the Students view first.</Notice> : results ? <>
        <Notice variant="success">Request completed. Existing open opportunities were not duplicated.</Notice>
        <ul>{results.map(row => <li key={row.person_id}>{selected.find(student => student.id === row.person_id)?.name || 'Student'}: {row.result === 'created' ? 'Created' : `Already has an open ${label} opportunity`}</li>)}</ul>
      </> : <>
        <Select label="Inquiry type" value={inquiryType} onChange={event => { setInquiryType(event.target.value as InquiryType); setLabel(''); setError('') }}>
          <option value="lesson_inquiry">Lesson inquiry</option>
          <option value="service_inquiry">Service inquiry</option>
        </Select>
        {inquiryType === 'lesson_inquiry' ? <Select label="Program" value={label} onChange={event => { setLabel(event.target.value); setError('') }}>
          <option value="">Choose a programme</option>
          {PROGRAM_GROUPS.map(group => <optgroup key={group.label} label={group.label}>{group.options.map(option => <option key={option} value={option}>{option.replace(/^(Private|Semi-private) · /, '')}</option>)}</optgroup>)}
        </Select> : <Select label="Service" value={label} onChange={event => { setLabel(event.target.value); setError('') }}>
          <option value="">Choose a service</option>
          {SERVICE_TYPE_OPTIONS.map(option => <option key={option.value} value={option.label}>{option.label}</option>)}
        </Select>}
      </>}
    </ModalBody>
    <ModalFooter><Button variant="secondary" disabled={saving} onClick={onClose}>{results ? 'Close' : 'Cancel'}</Button>
      {!results && <Button disabled={saving || !selected.length || !label} onClick={() => void create()}>{saving ? 'Creating…' : 'Create opportunities'}</Button>}</ModalFooter>
  </Modal>
}
