'use client'

import { useId, type ComponentPropsWithRef, type InputHTMLAttributes, type ReactNode } from 'react'
import { interaction, colors, spacing, typography } from '@/lib/tokens'

type CheckboxProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> & {
  label: ReactNode
  indeterminate?: boolean
  description?: string
  /** Denser label and a 16px box, for filter rows where the options are a secondary concern. */
  compact?: boolean
}

/** Unlabelled primitive for table cells; callers must supply an accessible name. */
export function CheckboxInput({ style, ...props }: Omit<ComponentPropsWithRef<'input'>, 'type'>) {
  return <input {...props} type="checkbox" style={{ width: 18, height: 18, margin: 0, flexShrink: 0, ...style, accentColor: interaction.selected }} />
}

/** Shared native checkbox with consistent option typography and descriptive text. */
export function Checkbox({ label, description, compact, indeterminate, id, style, 'aria-describedby': describedBy, ...props }: CheckboxProps) {
  const generatedId = useId()
  const controlId = id || generatedId
  return <label htmlFor={controlId} style={{ display: 'flex', flexDirection: 'row', alignItems: description ? 'flex-start' : 'center', gap: spacing.sm, minHeight: compact ? 24 : 32, fontFamily: typography.fontSans, fontSize: compact ? typography.sizeSm : typography.sizeBase, fontWeight: typography.weightNormal, lineHeight: 1.5, color: colors.text, cursor: props.disabled ? 'default' : 'pointer' }}>
    <CheckboxInput {...props} id={controlId}
      ref={indeterminate === undefined ? undefined : node => { if (node) node.indeterminate = indeterminate }}
      aria-describedby={[describedBy, description ? `${controlId}-description` : undefined].filter(Boolean).join(' ') || undefined} style={{ margin: description ? '2px 0 0' : 0, ...(compact ? { width: 16, height: 16 } : {}), ...style }} />
    <span>{label}{description && <span id={`${controlId}-description`} style={{ display: 'block', marginTop: spacing.xs, fontSize: typography.sizeSm, color: colors.textSecondary }}>{description}</span>}</span>
  </label>
}
