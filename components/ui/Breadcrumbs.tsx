'use client'
import type { CSSProperties, ReactNode } from 'react'
import { ControlButton } from './ControlButton'
import { colors, spacing, typography, pageHeaderLayout } from '@/lib/tokens'

/**
 * One ancestor in a page trail. The current page is never an item: it is the
 * page heading, so it cannot be a link to itself.
 */
export type BreadcrumbItem = { label: string; onClick?: () => void; href?: string }
export type BreadcrumbVariant = 'inline' | 'page'

/** Rules: ancestors only, three at most, and a slash between each step. */
export const BREADCRUMB_MAX_LINKS = 3

/** Retained only for explicitly requested legacy inline trails. */
const headingFont = typography.h1.fontFamily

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
export function Breadcrumbs({ items, current, currentContent, maxLinks = BREADCRUMB_MAX_LINKS, variant = 'page' }: {
  items: readonly BreadcrumbItem[]; current?: string; currentContent?: ReactNode; maxLinks?: number; variant?: BreadcrumbVariant
}) {
  const named = items.map(item => ({ ...item, label: item.label.trim() })).filter(item => item.label)
  const limit = Math.max(1, Math.floor(maxLinks))
  if (variant === 'page') {
    const page = current ?? named.at(-1)?.label
    const ancestors = current === undefined ? named.slice(0, -1) : named
    const shown = ancestors.length <= limit ? ancestors : limit === 1 ? ancestors.slice(-1) : [ancestors[0], ...ancestors.slice(-(limit - 1))]
    const collapsed = shown.length < ancestors.length
    const single = ancestors.length === 1
    const destinationStyle: CSSProperties = { ...typography.body, color: colors.text, textDecoration: 'none', whiteSpace: 'normal', overflowWrap: 'anywhere', minHeight: pageHeaderLayout.breadcrumbHeight, display: 'inline-flex', alignItems: 'center' }
    return <div style={{ display: 'grid', gridTemplateRows: `minmax(${pageHeaderLayout.breadcrumbHeight}px, auto) auto`, gap: 0, minWidth: 0 }}>
      {!!ancestors.length && <nav aria-label="Breadcrumb">
        <ol style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', columnGap: spacing.sm, listStyle: 'none', padding: 0, margin: 0, minWidth: 0 }}>
          {shown.map((item, index) => <li key={`${item.label}:${index}`} style={{ display: 'inline-flex', alignItems: 'center', gap: spacing.sm, minWidth: 0 }}>
            {index > 0 && <span aria-hidden="true" style={{ color: colors.textMuted }}>/</span>}
            {collapsed && index === 1 && <><span aria-hidden="true" style={{ color: colors.textMuted }}>…</span><span aria-hidden="true" style={{ color: colors.textMuted }}>/</span></>}
            {item.href && !item.onClick
              ? <a href={item.href} style={destinationStyle}>{single ? 'Back to ' : ''}{item.label}</a>
              : item.onClick
                ? <ControlButton kind="name" onClick={item.onClick} style={destinationStyle}>{single ? 'Back to ' : ''}{item.label}</ControlButton>
                : <span style={destinationStyle}>{item.label}</span>}
          </li>)}
        </ol>
      </nav>}
      {page !== undefined && <h1 aria-current="page" style={{ ...typography.pageTitle, gridRow: 2, color: colors.text, margin: 0, minWidth: 0, overflowWrap: 'anywhere' }}>{currentContent ?? page}</h1>}
    </div>
  }
  const trail = named
  const shown = trail.length <= limit
    ? trail
    : limit === 1 ? trail.slice(-1) : [trail[0], ...trail.slice(trail.length - (limit - 1))]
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
    {current !== undefined && <h1 aria-current="page" style={{ ...typography.h1, fontSize: typography.sizeXl, fontWeight: typography.weightBold, fontFamily: headingFont, color: colors.text, margin: 0, minWidth: 0 }}>{currentContent ?? current}</h1>}
  </nav>
}
