import type { CSSProperties, ReactNode } from 'react'
import { DenseSectionPanel } from './DenseSectionPanel'
import { FieldValue } from './FieldValue'
import { StatusBadge } from './StatusBadge'
import { SectionTitle } from './SectionTitle'
import { OverflowMenu } from './OverflowMenu'
import { spacing, typography } from '@/lib/tokens'

export function SubscriptionCard({ title, status, detail, schedule, instructor, payment, actions, style }: {
  title: ReactNode; status?: { key: string; label: string }; detail?: ReactNode; schedule?: ReactNode; instructor?: ReactNode; payment?: ReactNode
  actions?: { label: string; actionLabel?: string; onManage: () => void }; style?: CSSProperties
}) {
  return <DenseSectionPanel style={{ gap: 0, ...style }}
    title={<div style={{ display: 'flex', alignItems: 'baseline', flexWrap: 'wrap', gap: spacing.sm }}>
      <SectionTitle as="h3" variant="card" style={{ marginBottom: 0, fontWeight: typography.weightBold }}>{title}</SectionTitle>
      {status && <StatusBadge status={status.key} label={status.label} />}
    </div>}
    actions={actions && <OverflowMenu label={actions.label} items={[{ label: actions.actionLabel ?? 'Manage subscription', onSelect: actions.onManage }]} />}>
    <FieldValue style={{ display: 'flex', flexDirection: 'column', gap: spacing.md }}>
      {detail && <div>{detail}</div>}
      {schedule && <div>{schedule}</div>}
      {instructor}{payment}
    </FieldValue>
  </DenseSectionPanel>
}