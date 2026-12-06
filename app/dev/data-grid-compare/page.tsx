'use client'

// TEMPORARY: a side-by-side of the two DataGridTable copies, for the ODE-69 decision.
// Delete this route once the copies converge.

import { useState } from 'react'
import { ResponsiveDataTable as BetaTable } from '@/beta-source/components/ui/DataGridTable'
import { ResponsiveDataTable as MainTable } from '@/components/ui/DataGridTable'
import { colors, spacing, typography } from '@/lib/tokens'

type Row = { id: string; service: string; lengths: string[]; formats: string[]; scheduling: string[]; ages: string; levels: string[]; price: string }

const rows: Row[] = [
  { id: 'alto', service: 'Alto Saxophone', lengths: ['30 min', '60 min'], formats: ['Private', 'Semi-private'], scheduling: ['Ongoing weekly lessons', 'Fixed-date courses', 'One-off lessons'], ages: 'All ages', levels: ['Level 1', 'Level 2', 'Level 3'], price: '—' },
  { id: 'baritone', service: 'Baritone', lengths: ['30 min', '60 min'], formats: ['Private'], scheduling: ['Ongoing weekly lessons', 'One-off lessons'], ages: 'All ages', levels: ['Level 1', 'Level 2'], price: '$40 / $80 per lesson, billed monthly' },
  { id: 'tiny', service: 'Tiny Keys', lengths: ['45 min'], formats: ['Group'], scheduling: ['Fixed-date courses'], ages: '4–7', levels: ['Level 1'], price: '$35 per lesson' },
]

const stack = (values: string[]) => <div style={{ display: 'grid', gap: 2 }}>{values.map(value => <span key={value}>{value}</span>)}</div>

const columns = [
  { id: 'service', header: 'Service', width: 'minmax(140px, 1.2fr)', render: (row: Row) => <strong>{row.service}</strong> },
  { id: 'lengths', header: 'Lengths', width: 'minmax(90px, .8fr)', render: (row: Row) => stack(row.lengths) },
  { id: 'formats', header: 'Formats', width: 'minmax(110px, 1fr)', render: (row: Row) => stack(row.formats) },
  { id: 'scheduling', header: 'Scheduling', width: 'minmax(160px, 1.4fr)', render: (row: Row) => stack(row.scheduling) },
  { id: 'ages', header: 'Ages', width: '80px', render: (row: Row) => row.ages },
  { id: 'levels', header: 'Levels', width: 'minmax(110px, 1fr)', render: (row: Row) => stack(row.levels) },
  { id: 'price', header: 'Prices', width: 'minmax(180px, 1.6fr)', render: (row: Row) => row.price },
]

const panel = (title: string, note: string, table: React.ReactNode) => <section style={{ display: 'grid', gap: spacing.md, minWidth: 0 }}>
  <div><h2 style={{ margin: 0, fontSize: typography.sizeLg, fontWeight: 700, color: colors.text, fontFamily: typography.fontSans }}>{title}</h2>
  <p style={{ margin: 0, fontSize: typography.sizeSm, color: colors.textMuted, fontFamily: typography.fontSans }}>{note}</p></div>
  {table}
</section>

export default function DataGridCompare() {
  const [betaSelected, setBetaSelected] = useState<Set<string>>(new Set(['alto']))
  const [mainSelected, setMainSelected] = useState<Set<string>>(new Set(['alto']))
  const toggle = (set: (next: Set<string>) => void, current: Set<string>, id: string) => {
    const next = new Set(current)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    set(next)
  }

  return <main style={{ display: 'grid', gap: spacing['3xl'], padding: spacing.xl, background: colors.surfaceMuted, minHeight: '100vh', fontFamily: typography.fontSans }}>
    <div style={{ display: 'grid', gap: spacing['3xl'], gridTemplateColumns: 'repeat(auto-fit, minmax(560px, 1fr))' }}>
      {panel('Prototype copy  ·  beta-source', 'rows top-aligned, native checkboxes, bespoke hover class',
        <BetaTable ariaLabel="Prototype copy" rows={rows} getRowKey={row => row.id} minDesktopWidth={880} columns={columns} emptyContent={<p>No rows</p>}
          selection={{
            selectedKeys: betaSelected,
            isSelectable: () => true,
            onToggle: row => toggle(setBetaSelected, betaSelected, row.id),
            onToggleAll: () => setBetaSelected(betaSelected.size === rows.length ? new Set() : new Set(rows.map(row => row.id))),
            allSelected: rows.every(row => betaSelected.has(row.id)),
            someSelected: betaSelected.size > 0 && betaSelected.size < rows.length,
            selectAllLabel: 'Select all services',
            getRowLabel: row => row.service,
          }} />)}
      {panel('Main copy  ·  components/ui', 'cells centred, CheckboxInput, token hover',
        <MainTable ariaLabel="Main copy" rows={rows} getRowKey={row => row.id} minDesktopWidth={880} columns={columns} emptyContent={<p>No rows</p>}
          selection={{
            selectedKeys: mainSelected,
            isSelectable: () => true,
            onToggle: row => toggle(setMainSelected, mainSelected, row.id),
            onToggleAll: () => setMainSelected(mainSelected.size === rows.length ? new Set() : new Set(rows.map(row => row.id))),
            allSelected: rows.every(row => mainSelected.has(row.id)),
            someSelected: mainSelected.size > 0 && mainSelected.size < rows.length,
            selectAllLabel: 'Select all services',
            getRowLabel: row => row.service,
          }} />)}
    </div>
  </main>
}
