'use client'

import { useState } from 'react'
import { Pencil, Tag } from 'lucide-react'
import { Button } from '@/components/academy/ui/Button'
import { EmptyState } from '@/components/academy/ui/EmptyState'
import { ResponsiveDataTable } from '@/components/academy/ui/DataGridTable'
import { TableContextActionBar, TableResultCount, TableResultsSlot } from '@/components/ui/TableWorkspaceControls'
import BulkServicePanel from './BulkServicePanel'
import { SectionTitle } from '@/components/academy/ui/SectionTitle'
import { orderBases, orderTimings } from '@/lib/academy/service-order'
import { defaultLevelNames, lessonFormats, planLabelFor, schedulingChoices, selection, serviceAgeLabel, serviceDurations, type ServiceBulkChanges, type SetupRecord } from './setup-content'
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
export default function ServiceTable({ services, plans, levelNames, enabledLevels, onEdit, onBulkApply }: {
  services: SetupRecord[]
  plans: SetupRecord[]
  levelNames: Record<string, string>
  enabledLevels: string[]
  onEdit: (record: SetupRecord) => void
  onBulkApply: (ids: string[], changes: ServiceBulkChanges) => Promise<boolean>
}) {
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [bulkOpen, setBulkOpen] = useState(false)
  const chosen = services.filter(service => selected.has(service.id))
  const toggle = (id: string) => setSelected(current => {
    const next = new Set(current)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    return next
  })
  const groups = [...lessonFormats.map(format => ({ id: format.id, label: format.label })), { id: 'other', label: 'Other' }]
    .map(group => ({ ...group, rows: services.filter(service => groupOf(service.values) === group.id) }))
    .filter(group => group.rows.length)

  if (!groups.length) return <EmptyState icon={<Tag />} variant="panel" density="compact" title="No services yet" description="Add a service to set its lengths, formats and price." />

  return <div className={styles.serviceGroups}>
    <TableResultsSlot
      result={<TableResultCount>{services.length} {services.length === 1 ? 'service' : 'services'}</TableResultCount>}
      contextual={chosen.length ? <TableContextActionBar
        selectedCount={chosen.length}
        selectionNoun=" service"
        actions={[{ id: 'edit', label: 'Edit', onClick: () => setBulkOpen(true) }]}
        onClear={() => setSelected(new Set())}
      /> : undefined}
    />
    {bulkOpen && <BulkServicePanel services={chosen} plans={plans} levelNames={levelNames} enabledLevels={enabledLevels} onClose={() => setBulkOpen(false)} onApply={async changes => {
      if (!await onBulkApply([...selected], changes)) return false
      setBulkOpen(false)
      setSelected(new Set())
      return true
    }} />}
    {groups.map(group => <section key={group.id} aria-label={group.label}>
      <SectionTitle as="h3">{group.label}</SectionTitle>
      <ResponsiveDataTable
        ariaLabel={`${group.label} services`}
        rows={group.rows}
        getRowKey={service => service.id}
        minDesktopWidth={1024}
        selection={{
          selectedKeys: selected,
          isSelectable: () => true,
          onToggle: service => toggle(service.id),
          onToggleAll: () => setSelected(current => current.size === services.length ? new Set() : new Set(services.map(service => service.id))),
          allSelected: services.length > 0 && services.every(service => selected.has(service.id)),
          someSelected: selected.size > 0 && selected.size < services.length,
          selectAllLabel: 'Select all services',
          getRowLabel: service => String(service.values.name || 'service'),
        }}
        emptyContent={<EmptyState icon={<Tag />} variant="embedded" density="compact" title="No services in this group" description="Add a service to set its lengths, formats and price." />}
        columns={[
          { id: 'name', header: 'Service', width: 'minmax(140px, 1.2fr)', render: service => <strong>{service.values.name}</strong> },
          { id: 'lengths', header: 'Lengths', width: 'minmax(100px, .8fr)', render: service => stacked(serviceDurations(service.values).map(minutes => `${minutes} min`)) },
          { id: 'formats', header: 'Formats', width: 'minmax(120px, 1fr)', render: service => stacked(names(service.values.formats, id => lessonFormats.find(format => format.id === id)?.label)) },
          { id: 'scheduling', header: 'Scheduling', width: 'minmax(160px, 1.4fr)', render: service => service.values.bookingKind === 'order' ? 'No time slot' : stacked(names(service.values.scheduling, value => schedulingChoices.find(option => option.value === value)?.label)) },
          { id: 'ages', header: 'Ages', width: '80px', render: service => serviceAgeLabel(service.values) },
          { id: 'levels', header: 'Levels', width: 'minmax(130px, 1.2fr)', render: service => stacked(names(service.values.levelIds, id => levelNames[id] || defaultLevelNames[id])) },
          { id: 'price', header: 'Prices', width: 'minmax(200px, 1.7fr)', render: service => service.values.bookingKind === 'order' ? stacked([
            '$' + service.values.orderRate + ' · ' + orderBases[service.values.orderBasis as keyof typeof orderBases],
            orderTimings[service.values.invoiceTiming as keyof typeof orderTimings],
          ]) : stacked(selection(service.values.planIds).map(id => plans.find(item => item.id === id)).filter((plan): plan is SetupRecord => !!plan).map(plan => planLabelFor(plan, service.values))) },
          { id: 'edit', header: '', width: '90px', render: service => <Button variant="ghost" aria-label={`Edit ${service.values.name}`} onClick={() => onEdit(service)}><Pencil size={15} aria-hidden="true" />Edit</Button> },
        ]}
      />
    </section>)}
  </div>
}
