import { useContext, useState, type ReactNode } from 'react'
import { Button, DenseSectionPanel, DetailField, FieldGrid, FieldValue, Select } from '@/components/academy/ui'
import { spacing, typography } from '@/lib/academy/tokens'
import { InlineWorkspaceContext } from './InlineWorkspaceContext'
import { ConfirmActionButton } from './ConfirmActionButton'
import styles from './StudentWorkspace.module.css'

export type SubscriptionDetails = {
  program: string; level?: number; duration?: number; teacher?: string; regularTime?: string
  frequency?: string; status?: string; lifecycle?: 'frozen' | 'cancelled'
}
const unavailable = 'Unavailable'

export function SubscriptionEditor({ student, enrollment, payer, paymentFormId, disablePayer, error,
  extended, onRecurringSchedule, onUpdate, onState, migration }: {
  migration?: ReactNode
  student: string; enrollment: SubscriptionDetails; payer: ReactNode; paymentFormId: string
  disablePayer?: boolean; error?: string; extended?: boolean; onRecurringSchedule?: () => void
  onUpdate?: (level: 1 | 2 | 3, duration: number) => void
  onState?: (state: 'active' | 'frozen' | 'cancelled') => void
}) {
  const inline = useContext(InlineWorkspaceContext)
  const [level, setLevel] = useState('')
  const [duration, setDuration] = useState('')
  const [confirmCancel, setConfirmCancel] = useState(false)
  return <div className={`${styles.subscriptionManagement} ${inline ? styles.subscriptionManagementInline : ''}`}>
    <DenseSectionPanel title={enrollment.duration ? `${enrollment.program} • ${enrollment.duration} min` : enrollment.program} actions={onRecurringSchedule && <Button variant="secondary" disabled={enrollment.frequency !== 'Weekly' || Boolean(enrollment.lifecycle) || enrollment.status !== 'active'} onClick={() => onRecurringSchedule?.()}>Change recurring schedule</Button>}>
      <FieldGrid><DetailField label="Student" value={student} /><DetailField label="Level" value={enrollment.level ? `Level ${enrollment.level}` : unavailable} /><DetailField label="Instructor" value={enrollment.teacher || unavailable} /><DetailField label="Regular time" value={enrollment.regularTime || unavailable} /></FieldGrid>
    </DenseSectionPanel>
    <div className={styles.stack} style={{ gap: spacing.lg }}>
    {migration}
    <DenseSectionPanel title={migration ? 'Manage payment' : 'Payer'} actions={<Button type="submit" form={paymentFormId} disabled={disablePayer}>Save payer</Button>}>{payer}</DenseSectionPanel>
    {extended ? <>
      {error && <p role="alert">{error}</p>}
      {!migration && onUpdate && <DenseSectionPanel title="Update subscription" actions={<Button disabled={enrollment.lifecycle === 'cancelled'} onClick={() => onUpdate(Number(level || enrollment.level) as 1 | 2 | 3, Number(duration || enrollment.duration))}>Save subscription</Button>}>
        <FieldGrid><Select label="Level" value={level || enrollment.level || ''} onChange={event => setLevel(event.target.value)}>{!enrollment.level && <option value="">{unavailable}</option>}{[1, 2, 3].map(value => <option key={value} value={value}>Level {value}</option>)}</Select><Select label="Duration" value={duration || enrollment.duration || ''} onChange={event => setDuration(event.target.value)}>{!enrollment.duration && <option value="">{unavailable}</option>}{[30, 45, 60].map(value => <option key={value} value={value}>{value} minutes</option>)}</Select></FieldGrid>
      </DenseSectionPanel>}
      <DenseSectionPanel title={migration ? 'Manage status' : 'Subscription status'} actions={enrollment.lifecycle !== 'cancelled' ? <div style={{ display: 'flex', gap: spacing.sm, flexWrap: 'wrap' }}><Button variant="secondary" disabled={!onState} onClick={() => onState?.(enrollment.lifecycle === 'frozen' ? 'active' : 'frozen')}>{enrollment.lifecycle === 'frozen' ? 'Resume subscription' : 'Freeze subscription'}</Button><Button variant="destructive" onClick={() => setConfirmCancel(true)}>Cancel subscription</Button></div> : undefined}>
        <FieldValue>{enrollment.lifecycle || enrollment.status || unavailable}</FieldValue>
        {confirmCancel && <div role="alert"><p>Cancel this subscription? {onState && 'Its future lessons will disappear from this preview calendar. Existing invoices are kept.'}</p><ConfirmActionButton variant="destructive" disabled={!onState} onClick={() => onState?.('cancelled')}>Confirm cancellation</ConfirmActionButton><Button variant="secondary" onClick={() => setConfirmCancel(false)}>Keep subscription</Button></div>}
        {onState && <p style={typography.bodySmall}>Local preview only. Freeze hides future lessons until resumed. No refunds, billing changes or live subscription integration. {onRecurringSchedule ? 'Change recurring schedule updates upcoming regular lessons after availability checks and confirmation.' : 'Updates here cover level and duration; recurring teacher/time changes are not available.'}</p>}
      </DenseSectionPanel>
    </> : <p style={typography.bodySmall}>Local preview: payer changes are available here. Recurring schedule changes, pauses and ending a subscription are not available yet.</p>}
    </div>
  </div>
}
