'use client'

import { useCallback, useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/Button'
import { EmptyState } from '@/components/ui/EmptyState'
import { Notice } from '@/components/ui/Notice'
import { ResponsiveDataTable } from '@/components/ui/DataGridTable'
import { LoadingSkeleton } from '@/components/ui/LoadingSkeleton'
import { PersonName } from '@/components/ui/PersonName'
import { ProgressStepper } from '@/components/ui/ProgressStepper'
import { StatusBadge } from '@/components/ui/StatusBadge'
import type { EnrollmentDraftRow } from '@/lib/enrollment/enrollment-draft-rows'

/** Enroll & Book: one row per enrollment, following the Beta screen of the same name. */
export default function EnrollmentDrafts({ tenantId }: { tenantId: string }) {
  const rows = useEnrollmentDrafts(tenantId)
  const router = useRouter()
  const open = (id: string) => router.push(`/dashboard/enrollment?draft_id=${id}`)

  if (rows.error) return <Notice>{rows.error}</Notice>
  if (!rows.data) return <LoadingSkeleton label="Loading enrollments" rows={2} />

  return <ResponsiveDataTable
    ariaLabel="Enrollments"
    rows={rows.data}
    getRowKey={row => row.id}
    minDesktopWidth={700}
    emptyContent={<EmptyState title="No enrollments" />}
    columns={[
      { id: 'people', header: 'People', width: '1.5fr', render: row => <PersonName as="button" onClick={() => open(row.id)}>{row.people}</PersonName> },
      { id: 'payment', header: 'Payment', width: '1fr', render: row => <StatusBadge status={row.payment.settled ? 'active' : 'pending'} label={row.payment.label} /> },
      { id: 'type', header: 'Type', width: '1fr', render: row => row.type },
      { id: 'offering', header: 'Offering', width: '1fr', render: row => row.offering },
      {
        id: 'progress',
        header: 'Progress',
        width: '1.5fr',
        render: row => row.complete
          ? <StatusBadge status="active" label="Booked" />
          : row.progress.steps.length
            ? <ProgressStepper label="Workflow progress" steps={row.progress.steps} currentStep={row.progress.current} />
            : '—',
      },
      { id: 'actions', header: 'Actions', width: '1fr', render: row => <Button variant="secondary" onClick={() => open(row.id)}>{row.complete ? 'View' : 'Continue'}</Button> },
    ]}
  />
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
  return { data, error }
}

