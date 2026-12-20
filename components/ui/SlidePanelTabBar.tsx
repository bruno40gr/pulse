'use client'

import type { CSSProperties, ReactNode } from 'react'
import { colors, spacing } from '@/lib/tokens'

/** Shared tab row directly below a slide-panel header. */
export const SLIDE_PANEL_TAB_BAR_HEIGHT = 54

export function SlidePanelTabBar({ children, isMobile = false, style }: {
  children: ReactNode
  isMobile?: boolean
  style?: CSSProperties
}) {
  return <div data-slide-panel-tab-bar style={{
    display: 'flex',
    alignItems: 'stretch',
    flex: 'none',
    height: SLIDE_PANEL_TAB_BAR_HEIGHT,
    minHeight: SLIDE_PANEL_TAB_BAR_HEIGHT,
    boxSizing: 'border-box',
    width: '100%',
    minWidth: 0,
    padding: isMobile ? `0 ${spacing.lg}` : `0 ${spacing.xl}`,
    overflowX: 'auto',
    overflowY: 'hidden',
    borderBottom: `1px solid ${colors.border}`,
    background: colors.surface,
    ...style,
  }}>{children}</div>
}
