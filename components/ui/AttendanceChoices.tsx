'use client'

import { ControlButton } from './ControlButton'
import { spacing } from '@/lib/tokens'

/** Shared teacher-day and event attendance outcomes. An empty value is unmarked. */
export function AttendanceChoices({ label, value, onChange, disabled = false }: {
  label: string; value: string; onChange: (outcome: 'Present' | 'No-show') => void; disabled?: boolean
}) {
  return <div role="group" aria-label={label} style={{ display: 'flex', gap: spacing.xs, flexWrap: 'wrap' }}>
    {(['Present', 'No-show'] as const).map(outcome => <ControlButton key={outcome} type="button" kind="tab"
      disabled={disabled} selected={value === outcome} aria-pressed={value === outcome} onClick={() => onChange(outcome)}>{outcome}</ControlButton>)}
  </div>
}