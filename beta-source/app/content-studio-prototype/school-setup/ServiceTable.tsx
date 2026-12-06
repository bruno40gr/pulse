'use client'

import { Pencil } from 'lucide-react'
import { Button } from '@/beta-source/components/ui/Button'
import { DenseSectionPanel } from '@/beta-source/components/ui/DenseSectionPanel'
import { EmptyState } from '@/beta-source/components/ui/EmptyState'
import { SectionTitle } from '@/beta-source/components/ui/SectionTitle'
import { defaultLevelNames, lessonFormats, planLabelFor, schedulingChoices, selection, serviceDurations, type SetupRecord } from './setup-content'
import styles from './school-setup.module.css'

/** The first format a service lists, in the order a school reads them. */
function groupOf(values: Record<string, string>) {
  return lessonFormats.find(format => selection(values.formats).includes(format.id))?.id || 'other'
}

const names = (value: string | undefined, lookup: (id: string) => string | undefined) =>
  selection(value).map(lookup).filter(Boolean).join(' · ') || '—'

/**
 * The services list. Grouped by lesson format, because format is what a school scans for, and each
 * service's facts stack vertically: one row per fact reads faster than a wide spread of columns.
 */
export default function ServiceTable({ services, plans, levelNames, onEdit }: {
  services: SetupRecord[]
  plans: SetupRecord[]
  levelNames: Record<string, string>
  onEdit: (record: SetupRecord) => void
}) {
  const groups = [...lessonFormats.map(format => ({ id: format.id, label: format.label })), { id: 'other', label: 'Other' }]
    .map(group => ({ ...group, rows: services.filter(service => groupOf(service.values) === group.id) }))
    .filter(group => group.rows.length)

  if (!groups.length) return <EmptyState variant="panel" density="compact" title="No services yet" description="Add a service to set its lengths, formats and price." />

  return <div className={styles.serviceGroups}>
    {groups.map(group => <section key={group.id} aria-label={group.label}>
      <SectionTitle as="h3">{group.label}</SectionTitle>
      <div className={styles.serviceGroupRows}>{group.rows.map(service => {
        const values = service.values
        const priced = selection(values.planIds).map(id => plans.find(item => item.id === id)).filter((plan): plan is SetupRecord => !!plan)
        return <DenseSectionPanel key={service.id} title={<strong>{values.name}</strong>} headingLevel="h3"
          actions={<Button variant="ghost" aria-label={`Edit ${values.name}`} onClick={() => onEdit(service)}><Pencil size={15} aria-hidden="true" />Edit</Button>}>
          <dl className={styles.serviceFacts}>
            <div><dt>Lengths</dt><dd>{serviceDurations(values).map(minutes => `${minutes} min`).join(' · ') || '—'}</dd></div>
            <div><dt>Formats</dt><dd>{names(values.formats, id => lessonFormats.find(format => format.id === id)?.label)}</dd></div>
            <div><dt>Scheduling</dt><dd>{names(values.scheduling, value => schedulingChoices.find(option => option.value === value)?.label)}</dd></div>
            <div><dt>Ages</dt><dd>{values.minAge && values.maxAge ? `${values.minAge}–${values.maxAge}` : '—'}</dd></div>
            <div><dt>Levels</dt><dd>{names(values.levelIds, id => levelNames[id] || defaultLevelNames[id])}</dd></div>
            <div><dt>Prices</dt><dd>{priced.length ? priced.map(plan => <span key={plan.id}>{planLabelFor(plan, values)}</span>) : '—'}</dd></div>
          </dl>
        </DenseSectionPanel>
      })}</div>
    </section>)}
  </div>
}
