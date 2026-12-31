'use client'

import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { FieldValue } from '@/components/ui/FieldValue'
import { FieldRow } from '@/components/ui/FieldRow'
import { DetailField } from '@/components/ui/DetailField'
import { Modal, ModalBody, ModalHeader } from '@/components/ui/Modal'
import { Notice } from '@/components/ui/Notice'
import { colors, radius, spacing, typography } from '@/lib/tokens'
import type { SchedulingConsequencePreview } from '@/lib/scheduling-financial-consequences'

function formatCentsUsd(cents: number): string {
  const abs = Math.abs(cents)
  const formatted = `$${(abs / 100).toFixed(2)}`
  return cents < 0 ? `-${formatted}` : formatted
}

export type ConsequenceModalState = {
  title: string
  arrangementSummary: string
  move?: { from: string; to: string; originalTeacher?: string; newTeacher?: string }
  preview: SchedulingConsequencePreview & { proposalId?: string }
}

export function SchedulingConsequenceModal({
  state,
  busy,
  error,
  onConfirm,
  onCancel,
}: {
  state: ConsequenceModalState | null
  busy: boolean
  error: string
  onConfirm: () => void
  onCancel: () => void
}) {
  if (!state) return null
  const { preview, move } = state
  return (
    <Modal isOpen onClose={busy ? () => {} : onCancel} ariaLabel={state.title}>
      <ModalHeader title={state.title} onClose={busy ? () => {} : onCancel} />
      <ModalBody>
        <div style={{ display: 'grid', gap: spacing.md }}>
          <p style={{ margin: 0, fontSize: typography.sizeBase, color: colors.textSecondary }}>
            {state.arrangementSummary}
          </p>

          {move ? (
            <div>
              <FieldRow label="From" value={move.from}>
                {move.originalTeacher && <FieldValue>{move.from}<br />{move.originalTeacher}</FieldValue>}
              </FieldRow>
              <FieldRow label="To" value={move.to}>
                {move.newTeacher && <FieldValue>{move.to}<br />{move.newTeacher}</FieldValue>}
              </FieldRow>
              <FieldRow label="Invoice impact" value="No change" />
            </div>
          ) : <ConsequenceDetails preview={preview} />}
          {error && <Notice variant="error">{error}</Notice>}

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: spacing.sm, flexWrap: 'wrap' }}>
            <Button type="button" variant="secondary" disabled={busy} onClick={onCancel}>
              Cancel
            </Button>
            <Button type="button" variant="primary" disabled={busy || !preview.canConfirm} onClick={onConfirm}>
              {busy ? 'Saving…' : move ? 'Reschedule lesson' : 'Confirm change'}
            </Button>
          </div>
        </div>
      </ModalBody>
    </Modal>
  )
}

function ConsequenceDetails({ preview }: { preview: SchedulingConsequencePreview }) {
  const { financial, makeup } = preview

  const balanceLabel = preview.kind === 'reschedule_one_time' && financial.balanceDeltaCents === 0
    ? 'No change'
    : financial.balanceDeltaCents === 0
      ? `${formatCentsUsd(financial.outstandingBeforeCents)} (no change)`
      : `${formatCentsUsd(financial.outstandingBeforeCents)} → ${formatCentsUsd(financial.outstandingAfterCents)}`

  const creditLabel = makeup.delta === 0
    ? `${makeup.availableBefore} available`
    : `${makeup.availableBefore} → ${makeup.availableAfter} available`

  return (
    <>
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
          gap: spacing.md,
          padding: spacing.md,
          borderRadius: radius.md,
          background: colors.backgroundSecondary,
          border: `1px solid ${colors.border}`,
        }}
      >
        <DetailField label="Invoice impact" value={balanceLabel} />
        <DetailField label="Makeup credits" value={creditLabel} />
        {financial.accountCreditCents > 0 && (
          <DetailField label="Account credit" value={formatCentsUsd(financial.accountCreditCents)} />
        )}
        {financial.refundReviewCents > 0 && (
          <DetailField label="External refund review" value={formatCentsUsd(financial.refundReviewCents)} />
        )}
      </div>

      <div style={{ display: 'grid', gap: spacing.xs }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: spacing.xs, flexWrap: 'wrap' }}>
          <Badge variant={financial.balanceDeltaCents === 0 ? 'neutral' : financial.balanceDeltaCents > 0 ? 'warning' : 'info'} size="sm">
            Billing
          </Badge>
          <span style={{ fontSize: typography.sizeSm, color: colors.text }}>{financial.summary}</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: spacing.xs, flexWrap: 'wrap' }}>
          <Badge variant={makeup.delta > 0 ? 'success' : makeup.action === 'forfeit' ? 'error' : 'neutral'} size="sm">
            Makeups
          </Badge>
          <span style={{ fontSize: typography.sizeSm, color: colors.text }}>{makeup.summary}</span>
        </div>
      </div>

      {preview.requiresReview && preview.reviewReasons.length > 0 && (
        <Notice variant="warning">
          {preview.reviewReasons.join(' ')}
        </Notice>
      )}

    </>
  )
}
