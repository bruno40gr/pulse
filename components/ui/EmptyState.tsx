import { cloneElement, isValidElement, type CSSProperties, type ReactNode } from 'react'
import { colors, typography, spacing, radius } from '@/lib/tokens'

/**
 * Empty-state convention (see docs/empty-states.md):
 * - A region whose whole content is a collection uses this component. Tables pass a
 *   plain-text title to `emptyContent` and the table renders it here.
 * - Titles are sentence case with no trailing full stop. An empty collection reads
 *   "No <things> yet"; a filtered or searched result reads "No matching <things>".
 * - Descriptions are one plain sentence ending in a full stop, saying what will appear
 *   or what to do next. Actions are the next step that actually exists.
 * - One icon names the missing record. It is decorative (`aria-hidden`), muted, and sized
 *   here: 28px on a page, 24px inside a compact panel. A filtered result uses the search
 *   icon; the title-only table empty, inline notes and add slots have none.
 * - A small sub-section inside an otherwise populated panel uses `emptyTextStyle`
 *   instead: one muted line, no box.
 * - Never render an empty state before its request settles, and never use one to
 *   report a failure.
 */
export const emptyTextStyle: CSSProperties = { ...typography.bodySmall, color: colors.textMuted, margin: 0 }

interface EmptyStateProps {
  title: string
  description?: string
  action?: ReactNode
  /** One Lucide icon. Its size and colour belong to this component, not the caller. */
  icon?: ReactNode
  /** `panel` draws its own border, `embedded` sits inside one. */
  variant?: 'plain' | 'panel' | 'embedded'
  density?: 'default' | 'compact'
}

export function EmptyState({ title, description, action, icon, variant = 'plain', density = 'default' }: EmptyStateProps) {
  const iconSize = density === 'compact' ? 24 : 28
  const glyph = isValidElement<{ size?: number }>(icon) ? cloneElement(icon, { size: iconSize }) : icon
  return (
    <div style={{
      display: 'flex', flexDirection: 'column', alignItems: 'center',
      justifyContent: 'center', padding: density === 'compact' ? `${spacing.xl} ${spacing.md}` : spacing['4xl'], gap: density === 'compact' ? spacing.sm : spacing.md, textAlign: 'center',
      minWidth: 0, width: '100%', boxSizing: 'border-box',
      ...(variant === 'panel' ? { border: `1px solid ${colors.border}`, borderRadius: radius.xl, background: colors.surface } : {}),
    }}>
      {glyph && <div aria-hidden="true" style={{ display: 'inline-flex', color: colors.textMuted, marginBottom: density === 'compact' ? spacing.xs : spacing.sm }}>{glyph}</div>}
      <div style={{ fontSize: density === 'compact' ? typography.sizeBase : typography.sizeLg, fontWeight: typography.weightSemibold, color: colors.text, fontFamily: typography.fontSans }}>{title}</div>
      {description && <div style={{ fontSize: typography.sizeBase, color: colors.textMuted, fontFamily: typography.fontSans, maxWidth: '320px', lineHeight: 1.6 }}>{description}</div>}
      {action && <div style={{ marginTop: spacing.sm }}>{action}</div>}
    </div>
  )
}
