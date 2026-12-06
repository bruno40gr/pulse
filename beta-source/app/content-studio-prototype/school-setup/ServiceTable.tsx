'use client'

import { Pencil } from 'lucide-react'
import { Button } from '@/beta-source/components/ui/Button'
import { EmptyState } from '@/beta-source/components/ui/EmptyState'
import { ResponsiveDataTable } from '@/beta-source/components/ui/DataGridTable'
import { SectionTitle } from '@/beta-source/components/ui/SectionTitle'
import { defaultLevelNames, lessonFormats, planLabelFor, schedulingChoices, selection, serviceDurations, type SetupRecord } from './setup-content'
import styles from './school-setup.module.css'

/** The first format a service lists, in the order a school reads them. */
function groupOf(values: Record<string, string>) {
  return lessonFormats.find(format => selection(values.formats).includes(format.id))?.id || 'other'
}

/** One value per line. A cell holding three schedules is read down, not across a dot-separated run. */
function stacked(values: string[]) {
  return values.length ? <div className={styles.cellList}>{values.map((value, index) => <span key={`${value}-${index}`}>{value}</span>)}</div> : '—'
}

const names = (value: string | undefined, lookup: (id: string) => string | undefined) =>
  selection(value).map(lookup).filter((entry): entry is string => !!entry)

/**
 * The services list: grouped by lesson format, one row per service, every value stacked in its cell.
 * Editing stays a card form.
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
      <ResponsiveDataTable
        ariaLabel={`${group.label} services`}
        rows={group.rows}
        getRowKey={service => service.id}
        minDesktopWidth={1024}
        emptyContent={<EmptyState variant="embedded" density="compact" title="No services in this group" description="Add a service to set its lengths, formats and price." />}
        columns={[
          { id: 'name', header: 'Service', width: 'minmax(140px, 1.2fr)', render: service => <strong>{service.values.name}</strong> },
          { id: 'lengths', header: 'Lengths', width: 'minmax(100px, .8fr)', render: service => stacked(serviceDurations(service.values).map(minutes => `${minutes} min`)) },
          { id: 'formats', header: 'Formats', width: 'minmax(120px, 1fr)', render: service => stacked(names(service.values.formats, id => lessonFormats.find(format => format.id === id)?.label)) },
          { id: 'scheduling', header: 'Scheduling', width: 'minmax(160px, 1.4fr)', render: service => stacked(names(service.values.scheduling, value => schedulingChoices.find(option => option.value === value)?.label)) },
          { id: 'ages', header: 'Ages', width: '80px', render: service => service.values.minAge && service.values.maxAge ? `${service.values.minAge}–${service.values.maxAge}` : 'All ages' },
          { id: 'levels', header: 'Levels', width: 'minmax(130px, 1.2fr)', render: service => stacked(names(service.values.levelIds, id => levelNames[id] || defaultLevelNames[id])) },
          { id: 'price', header: 'Prices', width: 'minmax(200px, 1.7fr)', render: service => stacked(selection(service.values.planIds).map(id => plans.find(item => item.id === id)).filter((plan): plan is SetupRecord => !!plan).map(plan => planLabelFor(plan, service.values))) },
          { id: 'edit', header: '', width: '90px', render: service => <Button variant="ghost" aria-label={`Edit ${service.values.name}`} onClick={() => onEdit(service)}><Pencil size={15} aria-hidden="true" />Edit</Button> },
        ]}
      />
    </section>)}
  </div>
}
