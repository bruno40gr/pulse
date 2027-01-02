'use client'
import { useState } from 'react'
import { Button, DenseSectionPanel, Modal, ModalHeader, ModalBody, ModalFooter } from '@/components/academy/ui'
import { ConfirmActionButton } from './ConfirmActionButton'
import { formatScheduleDate, formatScheduleTime } from '@/lib/academy/academy-enrollment-schedule'
import { colors, spacing, typography } from '@/lib/tokens'

type Item = { id: string; student: { firstName: string }; program: string; date: string; time: string; teacher: string }
export function LessonCancellationDialog({ items, count, onClose, onConfirm, policy }: {
  items: Item[]; count: number; onClose: () => void; onConfirm: () => string | null | Promise<string | null>; policy: (item: Item) => string
}) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  return <Modal isOpen onClose={() => { if (!busy) onClose() }} size="md" layout="content" ariaLabel={count > 1 ? 'Cancel selected lessons' : 'Cancel selected lesson'}>
    <ModalHeader title={count > 1 ? `Cancel ${count} lessons?` : 'Cancel this lesson?'} onClose={() => { if (!busy) onClose() }} />
    <ModalBody><div style={{ display: 'grid', gap: spacing.md }}>
      <p style={{ ...typography.bodySmall, margin: 0 }}>Only these lesson occurrences will be cancelled. Recurring subscriptions stay unchanged.</p>
      {items.map(item => <DenseSectionPanel key={item.id} title={item.student.firstName + ' · ' + item.program}><strong style={typography.bodySmall}>{formatScheduleDate(item.date)} · {formatScheduleTime(item.time)}</strong><p style={{ ...typography.bodySmall, color: colors.textSecondary }}>{item.teacher}</p><p style={typography.bodySmall}>{policy(item)}</p></DenseSectionPanel>)}
      {error && <p role="alert">{error}</p>}
    </div></ModalBody>
    <ModalFooter><Button variant="secondary" disabled={busy} onClick={onClose}>Keep lessons</Button><ConfirmActionButton variant="destructive" disabled={busy || !count || items.length !== count} loadingLabel="Cancelling lessons" onClick={async () => {
      setBusy(true); try { const message = await onConfirm(); if (message) setError(message); else onClose() } catch { setError('Could not cancel the selected lessons.') } finally { setBusy(false) }
    }}>Cancel</ConfirmActionButton></ModalFooter>
  </Modal>
}
