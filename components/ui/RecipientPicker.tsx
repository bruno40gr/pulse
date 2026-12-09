'use client'

import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { ResponsiveDataTable } from './DataGridTable'
import { Input } from './Input'
import { Button } from './Button'
import { RecipientChip } from './RecipientChip'
import { PersonName } from './PersonName'
import { TablePersonName } from './TablePersonName'
import { colors, spacing, typography } from '@/lib/tokens'
import styles from './RecipientPicker.module.css'

export interface PickerRecipient { id: string; rowKey?: string; name: string; detail: string; disabled?: boolean; children?: { id: string; name: string; detail?: string; disabled?: boolean }[] }

/** Shared SMS/email layout. The containing modal owns padding. */
export function RecipientPicker({ label, people, selected, onChange, query, onQueryChange, loading = false, fill = false, controls, detailLabel = 'Email', selectionKey = person => person.id, onTogglePerson, compactColumns = false, inlineControls = false, groupedRows = false, selectedPlacement = 'below' }: {
  label: string; people: PickerRecipient[]; selected: PickerRecipient[]; onChange: (ids: string[]) => void
  query: string; onQueryChange: (query: string) => void; loading?: boolean; fill?: boolean; controls?: ReactNode; detailLabel?: string
  selectionKey?: (person: PickerRecipient) => string
  onTogglePerson?: (person: PickerRecipient) => void
  compactColumns?: boolean
  inlineControls?: boolean
  groupedRows?: boolean
  selectedPlacement?: 'above' | 'below'
}) {
  const [expanded, setExpanded] = useState(false)
  const [visibleCount, setVisibleCount] = useState(10)
  const measurement = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const node = measurement.current
    if (!node) return
    const measure = () => {
      const widths = Array.from(node.querySelectorAll<HTMLElement>('[data-chip-measure]')).map(child => child.getBoundingClientRect().width)
      const suffix = node.querySelector<HTMLElement>('[data-summary-measure]')?.getBoundingClientRect().width || 0
      const width = node.clientWidth
      const gap = parseFloat(spacing.xs)
      for (let count = Math.min(10, selected.length); count >= 0; count--) {
        const items = widths.slice(0, count)
        if (count < selected.length) items.push(suffix)
        let rows = 1; let used = 0
        for (const item of items) {
          if (used > 0 && used + gap + item > width) { rows++; used = item }
          else used += (used > 0 ? gap : 0) + item
        }
        if (rows <= 2) { setVisibleCount(count); break }
      }
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    return () => observer.disconnect()
  }, [selected])
  const selectedIds = selected.map(person => person.id)
  const eligible = people.flatMap(person => [person, ...(person.children || []).flatMap(child => child.detail === undefined ? [] : [{ ...child, detail: child.detail }])]).filter(person => !person.disabled)
  const allSelected = eligible.length > 0 && eligible.every(person => selectedIds.includes(selectionKey(person)))
  const rowLabel = (person: PickerRecipient) => `${selectedIds.includes(selectionKey(person)) ? 'Remove' : 'Add'} ${person.name} ${selectedIds.includes(selectionKey(person)) ? 'from' : 'to'} ${label}`
  const toggle = (person: PickerRecipient) => {
    if (person.disabled) return
    const key = selectionKey(person)
    if (onTogglePerson) onTogglePerson(person)
    else onChange(selectedIds.includes(key) ? selectedIds.filter(id => id !== key) : [...selectedIds, key])
  }
  const selectedBlock = selected.length > 0 && <div style={{ position: 'relative', minWidth: 0, flexShrink: 0 }}>
    <div ref={measurement} aria-hidden="true" inert style={{ position: 'absolute', inset: '0 0 auto', visibility: 'hidden', pointerEvents: 'none', display: 'flex', flexWrap: 'wrap', gap: spacing.xs }}>
      {selected.slice(0, 10).map(person => <span data-chip-measure key={person.id} style={{ display: 'inline-flex', maxWidth: '100%' }}><RecipientChip name={person.name} removeLabel="Measure recipient" onRemove={() => {}} /></span>)}
      <span data-summary-measure style={{ display: 'inline-flex', alignItems: 'center', gap: spacing.xs, whiteSpace: 'nowrap' }}><span style={typography.bodySmall}>…and {selected.length} more</span><Button variant="secondary" size="sm">See all</Button></span>
    </div>
    <div role="group" aria-label={`${label} selected recipients`} style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: spacing.xs, maxHeight: expanded ? 140 : undefined, overflowY: expanded ? 'auto' : undefined }}>
      {(expanded ? selected : selected.slice(0, visibleCount)).map(person => <RecipientChip key={person.id} name={person.name} removeLabel={`Remove ${person.name} from ${label}`} onRemove={() => onChange(selectedIds.filter(id => id !== person.id))} />)}
      {!expanded && selected.length > visibleCount && <span style={{ display: 'inline-flex', alignItems: 'center', gap: spacing.xs, whiteSpace: 'nowrap' }}><span style={{ ...typography.bodySmall, color: colors.text }}>…and {selected.length - visibleCount} more</span><Button variant="secondary" size="sm" aria-expanded={false} onClick={() => setExpanded(true)}>See all</Button></span>}
      {expanded && <Button variant="secondary" size="sm" aria-expanded={true} onClick={() => setExpanded(false)}>See fewer</Button>}
    </div>
  </div>

  return <div style={{ display: 'flex', flexDirection: 'column', gap: spacing.sm, minWidth: 0, minHeight: 0, flex: fill ? 1 : undefined }}>
    {inlineControls ? <div className={styles.toolbar} aria-label="Recipient discovery">
      <div className={styles.search}><Input aria-label={`Search ${label}`} placeholder="Search everyone…" value={query} onChange={event => onQueryChange(event.target.value)} /></div>
      {controls && <div className={styles.controls}>{controls}</div>}
    </div> : <>
      <div style={{ flexShrink: 0 }}><Input aria-label={`Search ${label}`} placeholder="Search everyone…" value={query} onChange={event => onQueryChange(event.target.value)} /></div>
      {controls}
    </>}
    {selectedPlacement === 'above' && selectedBlock}
    <div style={{ flex: fill ? 1 : undefined, minHeight: fill ? 0 : undefined, maxHeight: fill ? undefined : 320, overflow: 'auto' }}>
      <ResponsiveDataTable rows={people} getRowKey={person => person.rowKey || person.id} ariaLabel={`${label} search results`} minDesktopWidth={compactColumns ? 0 : 480} mobileBreakpoint={0} loading={loading} emptyContent="No matching contacts available."
        groupedRows={groupedRows}
        getRowStyle={groupedRows ? (person, index) => ({ background: selectedIds.includes(selectionKey(person)) ? colors.surfaceSelected : index % 2 === 0 ? colors.surface : colors.background }) : undefined}
        getDetailRows={person => (person.children || []).map(child => {
          const option = child.detail === undefined ? null : { ...child, detail: child.detail }
          return { key: child.id, cells: [groupedRows ? <TablePersonName key={child.id} detail>{child.name}</TablePersonName> : <span key={child.id} style={{ paddingLeft: spacing.lg }}>{child.name}</span>, child.detail],
            selection: option ? { checked: selectedIds.includes(selectionKey(option)), disabled: option.disabled, label: rowLabel(option), onChange: () => toggle(option) } : undefined }
        })}
        columns={[
          { id: 'name', header: 'Name', width: compactColumns ? 'minmax(0, 1.3fr)' : 'minmax(140px, 1fr)', render: person => groupedRows ? <TablePersonName>{person.name}</TablePersonName> : <PersonName>{person.name}</PersonName> },
          { id: 'detail', header: detailLabel, width: compactColumns ? 'minmax(0, 1fr)' : 'minmax(220px, 1.5fr)', render: person => <span style={{ overflowWrap: 'anywhere' }}>{person.detail}</span> },
        ]}
        selection={{ selectedKeys: new Set(people.filter(person => selectedIds.includes(selectionKey(person))).map(person => person.rowKey || person.id)), isSelectable: person => !person.disabled, selectAllDisabled: eligible.length === 0, allSelected, selectAllLabel: allSelected ? 'Deselect all' : 'Select all', getRowLabel: rowLabel,
          onToggle: toggle,
          onToggleAll: () => onChange(allSelected ? selectedIds.filter(id => !eligible.some(person => selectionKey(person) === id)) : [...new Set([...selectedIds, ...eligible.map(selectionKey)])]),
        }} />
    </div>
    {selectedPlacement === 'below' && selectedBlock}
  </div>
}