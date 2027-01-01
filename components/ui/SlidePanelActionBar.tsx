'use client'

import type { ReactNode } from 'react'
import { colors, spacing } from '@/lib/tokens'

export const CONTACT_TOOLBAR_HEIGHT = 64

/** Shared communication toolbar; callers retain routing and availability rules. */
export function SlidePanelActionBar({ children, isMobile, minHeight, wrap = true }: { children: ReactNode; isMobile: boolean; minHeight?: number; wrap?: boolean }) {
  return <div style={{
    display: 'flex',
    alignItems: isMobile ? 'stretch' : 'center',
    flexDirection: isMobile ? 'column' : 'row',
    gap: spacing.sm,
    flexWrap: wrap ? 'wrap' : 'nowrap',
    padding: isMobile ? '12px 16px' : `${spacing.md} ${spacing.lg}`,
    flexShrink: 0,
    minWidth: 0,
    ...(!isMobile && minHeight && { minHeight, boxSizing: 'border-box' }),
    borderBottom: `1px solid ${colors.borderLight}`,
    background: colors.surface,
  }}>{children}</div>
}