'use client'

import { useEffect, useRef, useState } from 'react'
import { ChevronRight, CalendarClock, Plus, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { ControlButton } from '@/components/ui/ControlButton'
import { DenseSectionPanel } from '@/components/ui/DenseSectionPanel'
import { ResponsiveDataTable } from '@/components/ui/DataGridTable'
import { EmptyState } from '@/components/ui/EmptyState'
import { Input } from '@/components/ui/Input'
import { LoadingSkeleton } from '@/components/ui/LoadingSkeleton'
import { Notice } from '@/components/ui/Notice'
import { Modal, ModalBody, ModalFooter, ModalHeader } from '@/components/ui/Modal'
import { administrativeDutiesError, administrativeTimeDescription, saveAdministrativeDuties } from '@/lib/administrative-time-duties'
import type { SetupRecord } from '@/lib/school-setup-content'
import { colors, spacing, typography } from '@/lib/tokens'

type Catalogue = { revision: number; duties: SetupRecord[] }

/**
 * The school owns the duty list; staff profiles only choose from it. Saving goes through
 * the same authorized workspace writer as the rest of school onboarding, so duties and
 * school settings cannot disagree about which copy is current.
 */
export default function AdministrativeTimeSettings({ tenantId }: { tenantId: string }) {
  const [catalogue, setCatalogue] = useState<Catalogue | null>(null)
  const [loadError, setLoadError] = useState('')
  const [reload, setReload] = useState(0)
  const [draft, setDraft] = useState<SetupRecord[] | null>(null)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [blocked, setBlocked] = useState(false)
  const savingRef = useRef(false)
  const endpoint = `/api/staff/admin-duties?tenant=${encodeURIComponent(tenantId)}`

  useEffect(() => {
    const controller = new AbortController()
    setLoadError('')
    void fetch(endpoint, { cache: 'no-store', signal: controller.signal }).then(async response => {
      const data = await response.json().catch(() => null)
      if (!response.ok) throw new Error(data?.error || 'Administrative duties could not be loaded.')
      if (!Number.isSafeInteger(data?.revision) || !Array.isArray(data?.duties) || administrativeDutiesError(data.duties)) throw new Error('Saved administrative duties require review.')
      if (!controller.signal.aborted) { setCatalogue(data); setBlocked(false) }
    }).catch(cause => {
      if (!controller.signal.aborted) setLoadError(cause instanceof Error ? cause.message : 'Administrative duties could not be loaded.')
    })
    return () => controller.abort()
  }, [endpoint, reload])

  const active = (catalogue?.duties || []).filter(item => item.values.enabled !== 'No')
  const dirty = draft !== null && JSON.stringify(draft) !== JSON.stringify(active)
  const close = () => { if (saving) return; if (dirty && !window.confirm('Discard unsaved duty changes?')) return; setDraft(null); setError('') }
  const edit = (id: string, name: string) => { setDraft(current => (current || []).map(row => row.id === id ? { ...row, values: { ...row.values, name } } : row)); setError('') }
  const remove = (id: string) => { setDraft(current => (current || []).filter(row => row.id !== id)); setError('') }
  const add = () => { setDraft(current => [...(current || []), { id: crypto.randomUUID(), values: { name: '', enabled: 'Yes' } }]); setError('') }

  async function save() {
    if (!draft || !catalogue || savingRef.current) return
    if (blocked) { setError('Reopen administrative time before saving again. Your changes are still on this page.'); return }
    savingRef.current = true
    setSaving(true)
    setError('')
    try {
      const duties = saveAdministrativeDuties(catalogue.duties, draft)
      const response = await fetch(endpoint, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ revision: catalogue.revision, duties }) })
      const data = await response.json().catch(() => null)
      if (!response.ok) {
        // A rejected draft can be corrected and retried; any other failure needs a fresh read.
        if (response.status !== 422 && response.status !== 400) setBlocked(true)
        throw new Error(data?.error || 'Duties were not saved. Your changes are still here.')
      }
      if ((data?.revision !== catalogue.revision + 1 && !(data?.unchanged === true && data.revision === catalogue.revision)) || !Array.isArray(data?.duties) || administrativeDutiesError(data.duties)) {
        setBlocked(true)
        throw new Error('Save was not confirmed. Reopen administrative time before retrying.')
      }
      setCatalogue({ revision: data.revision, duties: data.duties })
      setDraft(null)
    } catch (cause) {
      if (cause instanceof TypeError || cause instanceof SyntaxError) setBlocked(true)
      setError(cause instanceof Error ? cause.message : 'Duties were not saved. Your changes are still here.')
    } finally { savingRef.current = false; setSaving(false) }
  }

  if (loadError) return <div style={{ display: 'grid', gap: spacing.md }}>
    <Notice variant="error">{loadError}</Notice>
    <div><Button variant="secondary" disabled={saving} onClick={() => setReload(value => value + 1)}>Try again</Button></div>
  </div>
  if (!catalogue) return <LoadingSkeleton label="Loading administrative duties" rows={4} />

  return <div style={{ display: 'flex', flexDirection: 'column', gap: spacing['2xl'] }}>
    <DenseSectionPanel title="Administrative time" headingLevel="h2"
      actions={<Button variant="secondary" aria-label="Configure administrative time" onClick={() => { setDraft(active.map(item => ({ ...item, values: { ...item.values } }))); setError('') }}>Configure<ChevronRight size={16} aria-hidden="true" /></Button>}
      contentStyle={{ display: 'flex', flexDirection: 'column', gap: spacing.lg }}>
      <p style={{ ...typography.body, color: colors.textSecondary, margin: 0 }}>{administrativeTimeDescription}</p>
      <ResponsiveDataTable ariaLabel="Administrative time duties" rows={active} getRowKey={item => item.id} minDesktopWidth={0} mobileBreakpoint={600}
        emptyContent={<EmptyState icon={<CalendarClock />} title="No administrative duties yet" description="Choose Configure to add the duties you want to schedule." />}
        columns={[{ id: 'name', header: 'Duty', width: 'minmax(160px, 1fr)', render: duty => duty.values.name }]} />
      {blocked && <Notice variant="error">Reopen administrative time before saving again.</Notice>}
    </DenseSectionPanel>
    {draft !== null && <Modal isOpen onClose={close} closeOnEscape={!saving} closeOnBackdrop={!saving} size="md" ariaLabel="Configure administrative time">
      <ModalHeader title="Configure administrative time" onClose={close} />
      <ModalBody style={{ display: 'flex', flexDirection: 'column', gap: spacing.lg }}>
        <p style={{ margin: 0 }}>{administrativeTimeDescription}</p>
        <p style={{ ...typography.helper, color: colors.textSecondary, margin: 0 }}>Removing a duty stops new bookings for it. Existing assignments keep their original duty.</p>
        {draft.map((item, index) => <div key={item.id} style={{ display: 'flex', alignItems: 'flex-end', gap: spacing.sm }}>
          <Input disabled={saving} label={`Duty ${index + 1}`} value={item.values.name} onChange={event => edit(item.id, event.target.value)} />
          <ControlButton disabled={saving} kind="icon" aria-label={`Remove duty ${index + 1}`} onClick={() => remove(item.id)}><Trash2 size={17} /></ControlButton>
        </div>)}
        {!draft.length && <p style={{ margin: 0 }}>No duties configured. Add a duty to get started.</p>}
        {error && <Notice variant="error">{error}</Notice>}
      </ModalBody>
      <ModalFooter leading={<Button disabled={saving} variant="secondary" onClick={add}><Plus size={16} aria-hidden="true" />Add duty</Button>}>
        <Button disabled={saving} variant="secondary" onClick={close}>Cancel</Button>
        <Button disabled={saving || !dirty} onClick={() => void save()}>{saving ? 'Saving…' : 'Save changes'}</Button>
      </ModalFooter>
    </Modal>}
  </div>
}

