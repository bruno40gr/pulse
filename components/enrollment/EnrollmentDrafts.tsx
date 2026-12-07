'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { Button } from '@/components/ui/Button'
import { EmptyState } from '@/components/ui/EmptyState'
import { Notice } from '@/components/ui/Notice'
import { ResponsiveDataTable } from '@/components/ui/DataGridTable'
import { LoadingSkeleton } from '@/components/ui/LoadingSkeleton'
import type { EnrollmentDraftRow } from '@/lib/enrollment/enrollment-draft-rows'

/** The enrolments in progress, and the way back into any of them. */
export default function EnrollmentDrafts({ tenantId }: { tenantId: string }) {
  const [rows, setRows] = useState<EnrollmentDraftRow[] | null>(null)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    try {
      const response = await fetch(`/api/academy/enrollment-drafts?tenant=${encodeURIComponent(tenantId)}`, { cache: 'no-store' })
      const body = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(body.error || 'Enrolment drafts could not be loaded.')
      setRows(Array.isArray(body.drafts) ? body.drafts : [])
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Enrolment drafts could not be loaded.') }
  }, [tenantId])

  useEffect(() => { void load() }, [load])

  if (error) return <Notice>{error}</Notice>
  if (!rows) return <LoadingSkeleton label="Loading enrolments" rows={2} />

  if (!rows.length) return <EmptyState
    title="No enrolments in progress"
    description="Start one and it stays here until it is finished, so nobody has to remember where they stopped."
    action={<Button onClick={() => window.location.assign(`/dashboard/enrollment?draft_id=${crypto.randomUUID()}`)}>Start an enrolment</Button>} />

  return <ResponsiveDataTable
    ariaLabel="Enrolments in progress"
    rows={rows}
    getRowKey={row => row.id}
    minDesktopWidth={640}
    emptyContent={<p>No enrolments in progress.</p>}
    columns={[
      { id: 'student', header: 'Student', width: 'minmax(180px, 1.4fr)', render: row => <strong>{row.student}</strong> },
      { id: 'step', header: 'Stopped at', width: 'minmax(120px, 1fr)', render: row => row.step },
      { id: 'status', header: 'Status', width: '110px', render: row => row.status },
      { id: 'updated', header: 'Last touched', width: '160px', render: row => row.updatedAt ? new Date(row.updatedAt).toLocaleString() : '—' },
      { id: 'resume', header: '', width: '110px', render: row => <Link href={`/dashboard/enrollment?draft_id=${row.id}`}><Button variant="secondary" size="sm">Resume</Button></Link> },
    ]}
  />
}
