'use client'

import { Button } from './Button'
import { Input } from './Input'
import { spacing } from '@/lib/tokens'

/** Numeric entry with the same direct-entry and increment controls for ages and capacity. */
export function NumberStepper({ label, value, onChange, minimum = 0, placeholder, defaultValue = minimum, actionLabel = label }: {
  label: string; value: string; onChange: (value: string) => void; minimum?: number; placeholder?: string; defaultValue?: number; actionLabel?: string
}) {
  return <div style={{ display: 'flex', alignItems: 'flex-end', gap: spacing.sm }}>
    <Button variant="secondary" aria-label={`Decrease ${actionLabel}`} disabled={value !== '' && Number(value) <= minimum} onClick={() => onChange(String(Math.max(minimum, value === '' ? defaultValue : Number(value) - 1)))}>−</Button>
    <div style={{ flex: 1, minWidth: 0 }}><Input label={label} inputMode="numeric" pattern="[0-9]*" placeholder={placeholder} value={value} onChange={event => { if (/^\d*$/.test(event.target.value)) onChange(event.target.value) }} /></div>
    <Button variant="secondary" aria-label={`Increase ${actionLabel}`} onClick={() => onChange(String(value === '' ? defaultValue : Number(value) + 1))}>+</Button>
  </div>
}