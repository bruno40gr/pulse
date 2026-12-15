'use client'

import { useCallback, useEffect, useState } from 'react'
import { GraduationCap } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { EmptyState } from '@/components/ui/EmptyState'
import { StatusBadge } from '@/components/ui/StatusBadge'
import { Notice } from '@/components/ui/Notice'
import { ResponsiveDataTable } from '@/components/ui/DataGridTable'
import { PersonName } from '@/components/ui/PersonName'
import { ProgressStepper } from '@/components/ui/ProgressStepper'
import type { EnrollmentDraftRow } from '@/lib/enrollment/enrollment-draft-rows'

/** Enroll & Book: one row per enrollment, following the Beta screen of the same name. */
export default function EnrollmentDrafts({ tenantId, onOpen }: { tenantId: string; onOpen: (id: string) => void }) {
  const rows = useEnrollmentDrafts(tenantId)
  const [busy, setBusy] = useState<string | null>(null)
  // The page owns which draft is open. Pushing the same route with a new query does not remount it,
  // so the row action has to reach the page rather than the address bar.
  const open = (id: string) => onOpen(id)
  const discard = async (id: string) => {
    setBusy(id)
    try { await rows.remove(id) } finally { setBusy(null) }
  }

  if (rows.error) return <Notice>{rows.error}</Notice>
  return <EnrollmentDraftTable rows={rows.data} open={open} discard={discard} busy={busy} />
}

export function EnrollmentDraftTable({ rows, open, discard, busy }: { rows: EnrollmentDraftRow[] | null; open?: (id: string) => void; discard?: (id: string) => void; busy?: string | null }) {
  return <div aria-busy={!rows} aria-label={!rows ? "Loading enrollments" : undefined}><ResponsiveDataTable
    ariaLabel="Enrollments"
    rows={rows ?? []}
    loading={!rows}
    skeletonRows={4}
    getRowKey={row => row.id}
    minDesktopWidth={700}
    emptyContent={<EmptyState icon={<GraduationCap />} title="No enrollments" />}
    columns={[
      { id: 'people', header: 'People', width: '1.5fr', render: row => <PersonName as="button" onClick={() => open?.(row.id)}>{row.people}</PersonName> },
      { id: 'format', header: 'Format', width: '1fr', render: row => row.format },
      { id: 'service', header: 'Service', width: '1fr', render: row => row.service },
      { id: 'progress', header: 'Progress', width: '1.5fr', render: row => row.complete
        ? <StatusBadge status="active" label="Booked" />
        : row.progress.steps.length ? <ProgressStepper label="Workflow progress" steps={row.progress.steps} currentStep={row.progress.current} /> : null },
      { id: 'next', header: 'Next step', width: '1.2fr', render: row => row.nextStep },
      { id: 'actions', header: 'Actions', width: '1fr', render: row => <div style={{ display: 'flex', gap: 8 }}>
        <Button variant="secondary" onClick={() => open?.(row.id)}>{row.complete ? 'View' : 'Continue'}</Button>
        <Button variant="ghost" onClick={() => discard?.(row.id)} disabled={busy === row.id}>Discard</Button>
      </div> },
    ]}
  /></div>
}

function useEnrollmentDrafts(tenantId: string) {
  const [data, setData] = useState<EnrollmentDraftRow[] | null>(null)
  const [error, setError] = useState('')
  const load = useCallback(async () => {
    try {
      const response = await fetch(`/api/academy/enrollment-drafts?tenant=${encodeURIComponent(tenantId)}`, { cache: 'no-store' })
      const body = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(body.error || 'Enrollments could not be loaded.')
      setData(Array.isArray(body.drafts) ? body.drafts : [])
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Enrollments could not be loaded.') }
  }, [tenantId])
  useEffect(() => { void load() }, [load])
  const remove = useCallback(async (id: string) => {
    const response = await fetch(`/api/academy/enrollment-drafts?tenant=${encodeURIComponent(tenantId)}&draft_id=${encodeURIComponent(id)}`, { method: 'DELETE' })
    if (!response.ok) {
      const body = await response.json().catch(() => ({}))
      setError(body.error || 'That enrollment could not be discarded.')
      return
    }
    setData(current => (current || []).filter(row => row.id !== id))
  }, [tenantId])
  return { data, error, remove }
}

