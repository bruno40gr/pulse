'use client'

import { colors, radius, spacing } from '@/lib/tokens'
import type { ReactNode } from 'react'
import styles from './LoadingSkeleton.module.css'

export function SkeletonBlock({ width = '100%', height = 16 }: { width?: string | number; height?: string | number }) {
  return <div aria-hidden="true" className={styles.block} style={{ width, height, maxWidth: '100%' }} />
}

/** Quiet loading geometry with one accessible announcement, not placeholder copy. */
export function LoadingSkeleton({ label = 'Loading', rows = 3, variant = 'content', children }: { label?: string; rows?: number; variant?: 'content' | 'cards'; children?: ReactNode }) {
  return <div role="status" aria-label={label} aria-busy="true" style={{ display: 'grid', gap: spacing.lg, minWidth: 0 }}>
    {children ? <div aria-hidden="true" style={{ minWidth: 0 }}>{children}</div> : Array.from({ length: rows }, (_, index) => <div key={index} aria-hidden="true" style={{ display: 'grid', gap: spacing.md, ...(variant === 'cards' ? { padding: spacing.xl, border: `1px solid ${colors.border}`, borderRadius: radius.xl } : {}) }}>
      <div className={styles.block} style={{ background: colors.borderLight, width: '48%', height: 18 }} />
      <div className={styles.block} style={{ background: colors.borderLight, width: '76%', height: 12 }} />
      {variant === 'cards' && <div style={{ display: 'flex', gap: spacing.xl, paddingTop: spacing.md }}>{[0, 1, 2, 3].map(item => <div key={item} className={styles.block} style={{ background: colors.borderLight, width: 48, height: 32 }} />)}</div>}
    </div>)}
  </div>
}