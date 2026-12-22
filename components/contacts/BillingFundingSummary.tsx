'use client'

import { useEffect, useState } from 'react'
import type { Contact } from '@/app/dashboard/contacts/page'
import type { FundingCase } from '@/components/funding/types'
import type { BillingAccount } from '@/lib/contact-billing'
import { useIsMobile } from '@/lib/useMediaQuery'
import { Button } from '@/components/ui'
import { LoadingSkeleton } from '@/components/ui/LoadingSkeleton'
import { SectionTitle } from '@/components/ui/SectionTitle'
import { ResponsiveDataTable } from '@/components/ui/DataGridTable'
import { spacing } from '@/lib/tokens'

type Summary = Pick<FundingCase, 'id' | 'student' | 'fundingOrganization' | 'programType' | 'coverageCap' | 'coveragePercent' | 'statusLabel'>
type Target = { id: string; person: string; name: string }
const dollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 0 })

function coverage(item: Summary) {
  return [Number.isFinite(item.coveragePercent) && `${item.coveragePercent}%`,
    item.coverageCap != null && Number.isFinite(item.coverageCap) && `${dollars.format(item.coverageCap)} cap`,
  ].filter(Boolean).join(' · ') || 'Unavailable'
}

export function BillingFundingSummary({ tenant, account, people, students, filter, onView }: {
  tenant: string; account: string; people: Contact[]; students: BillingAccount['students']; filter: string; onView?: () => void
}) {
  const targets = students.filter(st => !filter || st.id === filter).flatMap(st => {
    const contact = people.find(p => p.tenant_id === tenant && p.account_id === account && p.student_id === st.id)
    return contact?.id ? [{ ...st, person: contact.id }] : []
  })
  if (!targets.length) return null
  const scope = JSON.stringify(targets)
  return <ProgramRows key={scope} tenant={tenant} scope={scope} onView={onView} />
}

function ProgramRows({ tenant, scope, onView }: { tenant: string; scope: string; onView?: () => void }) {
  const mobile = useIsMobile(760)
  const [rows, setRows] = useState<Summary[] | 'error'>()
  useEffect(() => {
    const controller = new AbortController()
    const targets: Target[] = JSON.parse(scope)
    async function read(target: Target): Promise<Summary[]> {
      const query = new URLSearchParams({ tenant, student_person_id: target.person })
      const response = await fetch('/api/funding/cases?' + query, { cache: 'no-store', signal: controller.signal })
      if (response.status === 403) return []
      if (!response.ok) throw Error('Funding unavailable')
      const cases: FundingCase[] = await response.json()
      return cases.filter(item => item.studentId === target.id && item.studentPersonId === target.person)
        .map(({ id, fundingOrganization, programType, coverageCap, coveragePercent, statusLabel }) =>
          ({ id, student: target.name, fundingOrganization, programType, coverageCap, coveragePercent, statusLabel }))
    }
    Promise.all(targets.map(read)).then(results => {
      if (!controller.signal.aborted) setRows(results.flat())
    }).catch(() => { if (!controller.signal.aborted) setRows('error') })
    return () => controller.abort()
  }, [tenant, scope])

  if (!rows) return <LoadingSkeleton label="Loading funding programs" />
  if (rows === 'error') return <p role="alert">Could not load funding programs.</p>
  if (!rows.length) return null
  return <section style={{ display: 'grid', gap: spacing.lg, minWidth: 0 }}>
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm, flexWrap: 'wrap' }}>
      <SectionTitle as="h2" variant="card">Funding programs</SectionTitle>
      {onView && <Button type="button" variant="secondary" size="sm" onClick={onView}>View funding program</Button>}
    </div>
    <ResponsiveDataTable rows={rows} getRowKey={item => item.id} ariaLabel="Funding programs" minDesktopWidth={mobile ? 0 : 620}
      stickyHeader={false} emptyContent="No funding programs" columns={mobile ? [
        { id: 'program', header: 'Program', width: '1fr', render: item => <span>{item.fundingOrganization}
          {item.programType !== item.fundingOrganization && <small>{item.programType}</small>}<small>{item.student}</small></span> },
        { id: 'coverage', header: 'Coverage', width: '1fr', render: item => <span>{coverage(item)}<small>{item.statusLabel}</small></span> },
      ] : [
        { id: 'program', header: 'Program', width: '1.4fr', render: item => <span>{item.fundingOrganization}
          {item.programType !== item.fundingOrganization && <small>{item.programType}</small>}</span> },
        { id: 'student', header: 'Student', width: '1fr', render: item => item.student },
        { id: 'coverage', header: 'Coverage', width: '1fr', render: coverage },
        { id: 'status', header: 'Status', width: '1fr', render: item => item.statusLabel },
      ]} />
  </section>
}