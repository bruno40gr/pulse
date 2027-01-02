'use client'

import { Button } from './Button'
import { DenseSectionPanel } from './DenseSectionPanel'
import { ControlButton } from './ControlButton'
import { formatScheduleDate, formatScheduleTime } from '@/lib/academy/academy-enrollment-schedule'
import { colors, spacing, typography } from '@/lib/tokens'

/** Shared lesson cards for the slide panel and full-page planner. */
export function FamilyRescheduleCards<T extends { id: string; student: { firstName: string }; program: string; date: string; time: string; teacher: string }>({ items, activeId, moves, onFocus, onClear }: {
  items: readonly T[]; activeId: string; moves: Record<string, { date: string; time: string; teacher: string }>; onFocus: (item: T) => void; onClear: (id: string) => void
}) {
  return <div role="group" aria-label="Lessons to reschedule" style={{ display: 'grid', gap: spacing.sm }}>
      {items.map(item => {
        const proposed = moves[item.id]
        const focused = activeId === item.id
        return <DenseSectionPanel key={item.id} style={{ position: 'relative', borderColor: focused ? colors.textSecondary : colors.border, background: focused ? colors.surfaceMuted : colors.surface, boxShadow: focused ? `inset 0 0 0 1px ${colors.textSecondary}` : undefined, padding: spacing.md, gap: spacing.md }} title={<strong style={{ ...typography.bodySmall, color: colors.text, fontWeight: typography.weightSemibold }}>{item.student.firstName} · {item.program}</strong>} actions={proposed && <Button variant="ghost" size="sm" style={{ position: 'relative', zIndex: 2 }} onClick={() => onClear(item.id)} aria-label={`Clear ${item.student.firstName} change`}>Clear</Button>}>
          <ControlButton kind="row" aria-pressed={focused} onClick={() => onFocus(item)} aria-label={`Plan ${item.student.firstName} ${item.program}`} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', padding: 0, zIndex: 1 }} />
          <div style={{ display: 'grid', gap: spacing.md, pointerEvents: 'none' }}>
            <div style={{ display: 'grid', gap: spacing.xs }}>
              <span style={{ ...typography.helper, color: colors.textMuted }}>Original</span>
              <strong style={{ ...typography.bodySmall, fontWeight: typography.weightSemibold, color: colors.text }}>{formatScheduleDate(item.date)} · {formatScheduleTime(item.time)}</strong>
              <span style={{ ...typography.bodySmall, color: colors.textSecondary }}>{item.teacher}</span>
            </div>
            <div style={{ display: 'grid', gap: spacing.xs, borderTop: `1px solid ${colors.border}`, paddingTop: spacing.sm }}>
              <span style={{ ...typography.helper, color: colors.textMuted }}>New time</span>
              {proposed ? <><strong style={{ ...typography.bodySmall, fontWeight: typography.weightSemibold, color: colors.text }}>{formatScheduleDate(proposed.date)} · {formatScheduleTime(proposed.time)}</strong><span style={{ ...typography.bodySmall, color: colors.textSecondary }}>{proposed.teacher}</span></> : <span style={{ ...typography.bodySmall, color: colors.textMuted }}>Unchanged</span>}
            </div>
          </div>
        </DenseSectionPanel>
      })}
    </div>
}
