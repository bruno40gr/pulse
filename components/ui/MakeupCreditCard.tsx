import type { ReactNode } from 'react'
import { DenseSectionPanel } from './DenseSectionPanel'
import { LessonStatus } from './LessonStatus'
import { spacing } from '@/lib/tokens'

/** The Beta makeup card, shared by the live and simulated family experiences. */
export function MakeupCreditCard({ title, actions, status, compact = true, children }: { title: ReactNode; actions?: ReactNode; status?: string; compact?: boolean; children: ReactNode }) {
  return <DenseSectionPanel title={title} actions={actions} style={compact ? { padding: spacing.lg, gap: spacing.sm } : undefined} contentStyle={compact ? { display: 'flex', flexDirection: 'column', gap: spacing.sm } : undefined}>
    {children}{status && <LessonStatus status={status} />}
  </DenseSectionPanel>
}
