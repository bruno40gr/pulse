'use client'

import { useState } from 'react'
import { Input } from '@/components/ui/Input'
import { Notice } from '@/components/ui/Notice'
import { dutyCoverage, dutyWindow, formatInterval, type CoverageStaff, type Interval, type Verdict } from '@/lib/admin-duty-coverage'
import { colors, interaction, spacing, typography } from '@/lib/tokens'

export type BoardDuty = { id: string; name: string }

/** The day, by duty. Duties down the side, people with a verdict beside them. One question per
 * screen: who can take this duty today, and if not, why not. */
export default function AdminDutyBoard({ date, onDate, hours, duties, staff }: {
  date: string
  onDate: (value: string) => void
  hours: Interval | null
  duties: readonly BoardDuty[]
  staff: readonly CoverageStaff[]
}) {
  const [activeId, setActiveId] = useState<string>(duties[0]?.id || '')
  const active = duties.find(duty => duty.id === activeId) || duties[0]
  const window = active ? dutyWindow(active.name, hours) : null
  const verdicts: Verdict[] = active && window ? dutyCoverage(active.id, window, staff) : []
  if (!duties.length) return <Notice>No administrative duties are set up yet. Add them in school onboarding under Administrative time.</Notice>
  if (!hours) return <Notice>Set the academy hours for this location before scheduling duties against it.</Notice>
  return <div style={{ display: 'grid', gap: spacing.xl, fontFamily: typography.fontSans, color: colors.text }}>
    <div style={{ display: 'flex', alignItems: 'flex-end', gap: spacing.lg, flexWrap: 'wrap' }}>
      <Input label="Day" type="date" value={date} onChange={event => onDate(event.target.value)} />
      <p style={{ margin: 0, fontSize: typography.sizeSm, color: colors.textSecondary }}>Open {formatInterval(hours)}</p>
    </div>
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(200px, 260px) minmax(0, 1fr)', gap: spacing.xl, alignItems: 'start' }}>
      <nav aria-label="Administrative duties" style={{ display: 'flex', flexDirection: 'column', gap: spacing.sm }}>
        {duties.map(duty => {
          const range = dutyWindow(duty.name, hours)
          const selected = duty.id === active?.id
          return <button key={duty.id} type="button" aria-current={selected ? 'true' : undefined} onClick={() => setActiveId(duty.id)}
            style={{ textAlign: 'left', padding: `${spacing.md} ${spacing.lg}`, borderRadius: 8, border: `1px solid ${selected ? colors.border : colors.border}`,
              background: selected ? colors.surfaceMuted : colors.surface, color: colors.text, cursor: 'pointer', display: 'grid', gap: 2 }}>
            <strong style={{ fontSize: typography.sizeBase }}>{duty.name}</strong>
            <span style={{ fontSize: typography.sizeSm, color: colors.textSecondary }}>{range ? formatInterval(range) : 'Set academy hours'}</span>
          </button>
        })}
      </nav>
      <section aria-label={active ? `${active.name} cover` : 'Cover'}>
        <h2 style={{ margin: `0 0 ${spacing.md}`, fontSize: typography.sizeLg }}>{active?.name} · {window ? formatInterval(window) : '—'}</h2>
        <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: spacing.sm }}>
          {verdicts.map(verdict => <li key={verdict.staffId} style={{ display: 'flex', alignItems: 'center', gap: spacing.lg, padding: `${spacing.md} ${spacing.lg}`, borderRadius: 8,
            border: `1px solid ${colors.border}`, background: verdict.free ? colors.surface : colors.surfaceMuted }}>
            <strong style={{ minWidth: 160 }}>{verdict.name}</strong>
            <span style={{ flex: 1, color: colors.textSecondary, fontSize: typography.sizeSm }}>{verdict.reason}</span>
            {verdict.free && <span aria-hidden="true" style={{ fontSize: typography.sizeSm, color: interaction.selected }}>Can cover</span>}
          </li>)}
        </ul>
      </section>
    </div>
    <p style={{ margin: 0, fontSize: typography.sizeSm, color: colors.textSecondary }}>Assigning comes next: the tables for it are live, the write path is not built yet.</p>
  </div>
}
