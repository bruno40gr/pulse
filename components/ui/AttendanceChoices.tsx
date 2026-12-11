'use client'

import { ControlButton } from './ControlButton'
import { radius, spacing } from '@/lib/tokens'

/** Shared teacher-day and event attendance outcomes. An empty value is unmarked. */
export function AttendanceChoices({ label, value, onChange, disabled = false, joined = false }: {
  label: string; value: string; onChange: (outcome: 'Present' | 'No-show') => void; disabled?: boolean; joined?: boolean
}) {
  return <div role="group" aria-label={label} style={{ display: 'flex', gap: joined ? 0 : spacing.xs, flexWrap: joined ? 'nowrap' : 'wrap' }}>
    {(['Present', 'No-show'] as const).map(outcome => <ControlButton key={outcome} type="button" kind="tab"
      style={joined ? { borderRadius: outcome === 'Present' ? `${radius.sm} 0 0 ${radius.sm}` : `0 ${radius.sm} ${radius.sm} 0`, marginLeft: outcome === 'No-show' ? -1 : 0 } : undefined}
      disabled={disabled} selected={value === outcome} aria-pressed={value === outcome} onClick={() => onChange(outcome)}>{outcome}</ControlButton>)}
  </div>
}