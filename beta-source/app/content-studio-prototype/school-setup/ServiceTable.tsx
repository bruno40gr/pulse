'use client'

import { Pencil } from 'lucide-react'
import { Button } from '@/beta-source/components/ui/Button'
import { ResponsiveDataTable } from '@/beta-source/components/ui/DataGridTable'
import { EmptyState } from '@/beta-source/components/ui/EmptyState'
import { SectionTitle } from '@/beta-source/components/ui/SectionTitle'
import { defaultLevelNames, lessonFormats, planLabelFor, selection, serviceDurations, type SetupRecord } from './setup-content'
import styles from './school-setup.module.css'

/** The first format a service lists, in the order a school reads them. */
function groupOf(values: Record<string, string>) {
  return lessonFormats.find(format => selection(values.formats).includes(format.id))?.id || 'other'
}

const ageRange = (values: Record<string, string>) =>
  values.minAge && values.maxAge ? `${values.minAge}–${values.maxAge}` : '—'

/**
 * The services list. Grouped by lesson format rather than by name, because format is what a school
 * actually scans for, and it is already recorded on every service. Editing stays a card form.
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
  return <div className={styles.serviceTableGroups}>
    {groups.map(group => <section key={group.id} aria-label={group.label}>
      <SectionTitle as="h3">{group.label}</SectionTitle>
      <ResponsiveDataTable
        ariaLabel={`${group.label} services`}
        rows={group.rows}
        getRowKey={service => service.id}
        minDesktopWidth={720}
        emptyContent={<EmptyState variant="embedded" density="compact" title="No services yet" description="Add a service to set its lengths, formats and price." />}
        columns={[
          { id: 'name', header: 'Service', width: 'minmax(140px, 1.2fr)', render: service => <strong>{service.values.name}</strong> },
          { id: 'lengths', header: 'Lengths', width: 'minmax(110px, 1fr)', render: service => serviceDurations(service.values).map(minutes => `${minutes} min`).join(' · ') || '—' },
          { id: 'ages', header: 'Ages', width: '90px', render: service => ageRange(service.values) },
          { id: 'levels', header: 'Levels', width: 'minmax(140px, 1.4fr)', render: service => selection(service.values.levelIds).map(id => levelNames[id] || defaultLevelNames[id]).filter(Boolean).join(' · ') || '—' },
          { id: 'price', header: 'Price', width: 'minmax(180px, 1.6fr)', render: service => {
            const plan = plans.find(item => selection(service.values.planIds).includes(item.id))
            return plan ? planLabelFor(plan, service.values) : '—'
          } },
          { id: 'edit', header: '', width: '90px', render: service => <Button variant="ghost" aria-label={`Edit ${service.values.name}`} onClick={() => onEdit(service)}><Pencil size={15} aria-hidden="true" />Edit</Button> },
        ]}
      />
    </section>)}
  </div>
}
