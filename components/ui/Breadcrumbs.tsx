'use client'
import type { CSSProperties } from 'react'
import { ControlButton } from './ControlButton'
import { colors, spacing, typography } from '@/lib/tokens'

/**
 * One ancestor in a page trail. The current page is never an item: it is the
 * page heading, so it cannot be a link to itself.
 */
export type BreadcrumbItem = { label: string; onClick?: () => void; href?: string }

/** Rules: ancestors only, three at most, and a slash between each step. */
export const BREADCRUMB_MAX_LINKS = 3

/** The page's own heading family, so the trail and the h1 read as one line. */
const headingFont = 'var(--font-baloo-2), sans-serif'

const nameStyle: CSSProperties = {
  fontFamily: headingFont,
  fontSize: typography.sizeMd,
  fontWeight: typography.weightSemibold,
  color: colors.text,
  textDecoration: 'none',
  whiteSpace: 'nowrap',
}

/**
 * Shared trail: Section / Record / Sub-view.
 *
 * Rules (see docs/ui-layout-rules.md):
 * - Ancestors only, three at most; deeper trails keep the section and the
 *   nearest ancestors and mark the gap with an ellipsis.
 * - Every ancestor is reachable: a button (`onClick`) or a real link (`href`).
 * - The current page is never a link. Pass `current` and it renders as the h1;
 *   omit it and the last item becomes the current page.
 */
export function Breadcrumbs({ items, current, maxLinks = BREADCRUMB_MAX_LINKS }: {
  items: readonly BreadcrumbItem[]; current?: string; maxLinks?: number
}) {
  const named = items.map(item => ({ ...item, label: item.label.trim() })).filter(item => item.label)
  const limit = Math.max(1, maxLinks)
  const trail = current === undefined ? named : named
  const shown = trail.length <= limit
    ? trail
    : [trail[0], ...trail.slice(trail.length - (limit - 1))]
  const collapsed = shown.length < trail.length
  return <nav aria-label="Breadcrumb" style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: spacing.sm, minWidth: 0 }}>
    {shown.map((item, index) => {
      const isCurrent = current === undefined && index === shown.length - 1
      return <span key={`${item.label}:${index}`} style={{ display: 'inline-flex', alignItems: 'center', gap: spacing.sm, minWidth: 0 }}>
        {collapsed && index === 1 && <><span aria-hidden="true" title="Earlier pages" style={{ ...nameStyle, color: colors.textMuted }}>…</span><span aria-hidden="true" style={{ color: colors.textMuted }}>/</span></>}
        {isCurrent
          ? <span aria-current="page" style={{ ...nameStyle, overflowWrap: 'anywhere', whiteSpace: 'normal' }}>{item.label}</span>
          : item.href && !item.onClick
            ? <a href={item.href} style={nameStyle}>{item.label}</a>
            : <ControlButton kind="name" onClick={item.onClick} style={item.onClick ? undefined : { ...nameStyle, color: colors.textMuted }}>{item.label}</ControlButton>}
        <span aria-hidden="true" style={{ color: colors.textMuted }}>/</span>
      </span>
    })}
    {current !== undefined && <h1 aria-current="page" style={{ ...typography.h1, fontSize: typography.sizeXl, fontWeight: typography.weightBold, fontFamily: headingFont, color: colors.text, margin: 0, minWidth: 0 }}>{current}</h1>}
  </nav>
}
