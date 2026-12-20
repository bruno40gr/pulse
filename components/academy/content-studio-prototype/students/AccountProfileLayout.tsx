import type { ReactNode } from 'react'
import { spacing } from '@/lib/academy/tokens'
import styles from './StudentWorkspace.module.css'

export function AccountProfileLayout({ details, side, sideFirstOnNarrow = false }: { details: ReactNode; side: ReactNode; sideFirstOnNarrow?: boolean }) {
  return <div className={`${styles.quickReferenceLayout} ${sideFirstOnNarrow ? styles.sideFirstOnNarrow : ''}`}>
    <div className={styles.stack} style={{ gap: spacing.lg }}>{details}</div>
    <div className={styles.stack} style={{ gap: spacing.lg }}>{side}</div>
  </div>
}