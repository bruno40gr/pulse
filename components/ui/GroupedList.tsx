import type { CSSProperties, ReactNode } from 'react'
import { colors, radius, spacing, typography } from '@/lib/tokens'

/** A shared list surface with a contextual header and consistently inset rows. */
export function GroupedList({ header, children, label, flushHeader = false }: { header: ReactNode; children: ReactNode; label: string; flushHeader?: boolean }) {
  return <section aria-label={label} style={{ border: `1px solid ${colors.border}`, borderRadius: radius.xl, background: colors.surface, overflow: 'hidden', minWidth: 0, fontFamily: typography.fontSans }}>
    <header style={{ display: flushHeader ? 'block' : 'flex', alignItems: 'center', flexWrap: 'wrap', gap: spacing.md, padding: flushHeader ? 0 : `${spacing.lg} ${spacing.xl}`, background: colors.surfaceMuted, borderBottom: `1px solid ${colors.border}`, ...typography.bodySmall, color: colors.textSecondary }}>{header}</header>
    {children}
  </section>
}

export function GroupedListRow({ children, className, style }: { children: ReactNode; className?: string; style?: CSSProperties }) {
  return <div className={className} style={{ display: className ? undefined : 'flex', alignItems: 'center', justifyContent: 'space-between', gap: spacing.lg, flexWrap: 'wrap', padding: `${spacing.lg} ${spacing.xl}`, borderBottom: `1px solid ${colors.borderLight}`, minWidth: 0, ...style }}>{children}</div>
}