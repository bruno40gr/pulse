'use client'

import {
  Badge,
  Button,
  DetailField,
  FieldGrid,
  Modal,
  ModalBody,
  ModalFooter,
  ModalHeader,
} from '@/components/ui'
import { ContactProfileLink } from '@/components/ui/ContactProfileLink'
import { colors, radius, spacing, typography } from '@/lib/tokens'
import styles from './PaymentsReportView.module.css'

export type ReportingInvoiceLine = {
  id: string
  description: string
  subtitle?: string | null
  amountCents: number | null
}

export type ReportingInvoicePayment = {
  id: string
  date: string | null
  method: string
  status?: string | null
  payer?: string | null
  failureReason?: string | null
  amountCents: number
}

export type ReportingInvoiceModalData = {
  reference: string
  status: string
  statusTone?: 'success' | 'warning' | 'error' | 'neutral' | 'info'
  holderName: string
  contactHref?: string
  studentName?: string | null
  dueDate?: string | null
  issuedDate?: string | null
  lines: ReportingInvoiceLine[]
  totalCents: number | null
  creditCents?: number | null
  paidCents: number | null
  remainingCents: number | null
  payments?: ReportingInvoicePayment[]
}

function formatMoney(cents: number | null | undefined): string {
  if (cents === null || cents === undefined || !Number.isFinite(cents)) return 'Unavailable'
  const sign = cents < 0 ? '-' : ''
  const abs = Math.abs(cents) / 100
  return `${sign}$${abs.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

function formatDateOnly(isoDay: string | null | undefined): string {
  if (!isoDay) return '—'
  const parsed = new Date(`${isoDay.slice(0, 10)}T12:00:00Z`)
  if (Number.isNaN(parsed.getTime())) return isoDay
  return parsed.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
}

function resolveStatusTone(
  status: string,
  explicit?: 'success' | 'warning' | 'error' | 'neutral' | 'info',
): 'success' | 'warning' | 'error' | 'neutral' | 'info' {
  if (explicit) return explicit
  const normalized = status.trim().toLowerCase()
  if (normalized === 'paid' || normalized === 'closed') return 'success'
  if (normalized === 'overdue') return 'warning'
  if (normalized === 'failed') return 'error'
  return 'neutral'
}

export function ReportingInvoiceModal({
  invoice,
  onClose,
}: {
  invoice: ReportingInvoiceModalData | null
  onClose: () => void
}) {
  const tone = invoice ? resolveStatusTone(invoice.status, invoice.statusTone) : 'neutral'

  return (
    <Modal
      isOpen={Boolean(invoice)}
      onClose={onClose}
      size="md"
      ariaLabel={invoice ? `Invoice ${invoice.reference}` : 'Invoice'}
    >
      {invoice && (
        <>
          <ModalHeader
            title={`Invoice ${invoice.reference}`}
            onClose={onClose}
          />
          <ModalBody>
            <div style={{ display: 'grid', gap: spacing.lg }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: spacing.md }}>
                <div>
                  <div style={{ ...typography.metadataLabel, color: colors.textSecondary }}>Status</div>
                  <div style={{ marginTop: spacing.xs }}>
                    <Badge size="sm" variant={tone}>{invoice.status}</Badge>
                  </div>
                </div>
                {invoice.contactHref && (
                  <ContactProfileLink
                    name="Contacts"
                    href={invoice.contactHref}
                    style={{ fontSize: typography.sizeBase, color: colors.link, fontWeight: typography.weightMedium }}
                  />
                )}
              </div>

              <FieldGrid>
                <DetailField label="Bill to" value={invoice.holderName} />
                {invoice.dueDate && <DetailField label="Due date" value={formatDateOnly(invoice.dueDate)} />}
                {invoice.studentName && <DetailField label="Student" value={invoice.studentName} />}
                {invoice.issuedDate && <DetailField label="Issued" value={formatDateOnly(invoice.issuedDate)} />}
              </FieldGrid>

              <div
                style={{
                  border: `1px solid ${colors.border}`,
                  borderRadius: radius.md,
                  overflow: 'hidden',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    gap: spacing.md,
                    padding: `${spacing.sm}px ${spacing.md}px`,
                    background: colors.surfaceMuted,
                    borderBottom: `1px solid ${colors.border}`,
                    fontSize: typography.sizeXs,
                    fontWeight: typography.weightMedium,
                    color: colors.textSecondary,
                  }}
                >
                  <span>Item</span>
                  <span>Amount</span>
                </div>
                {invoice.lines.map((line, index) => (
                  <div
                    key={line.id}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'flex-start',
                      gap: spacing.md,
                      padding: `${spacing.sm}px ${spacing.md}px`,
                      borderTop: index > 0 ? `1px solid ${colors.borderLight}` : undefined,
                    }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: typography.weightMedium, color: colors.text }}>
                        {line.description}
                      </div>
                      {line.subtitle && (
                        <div style={{ fontSize: typography.sizeSm, color: colors.textSecondary }}>
                          {line.subtitle}
                        </div>
                      )}
                    </div>
                    <div className={styles.tabular} style={{ fontWeight: typography.weightSemibold, flexShrink: 0 }}>
                      {formatMoney(line.amountCents)}
                    </div>
                  </div>
                ))}
              </div>

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: '1fr auto',
                  gap: `${spacing.xs}px ${spacing.xl}px`,
                  paddingTop: spacing.xs,
                  borderTop: `1px solid ${colors.borderLight}`,
                }}
              >
                <span style={{ color: colors.textSecondary }}>Invoice total</span>
                <span className={styles.tabular} style={{ textAlign: 'right' }}>{formatMoney(invoice.totalCents)}</span>

                {Boolean(invoice.creditCents && invoice.creditCents > 0) && (
                  <>
                    <span style={{ color: colors.textSecondary }}>Credit</span>
                    <span className={styles.tabular} style={{ textAlign: 'right' }}>−{formatMoney(invoice.creditCents)}</span>
                  </>
                )}

                {invoice.paidCents !== null && (
                  <>
                    <span style={{ color: colors.textSecondary }}>Paid</span>
                    <span className={styles.tabular} style={{ textAlign: 'right' }}>−{formatMoney(invoice.paidCents)}</span>
                  </>
                )}

                <strong style={{ paddingTop: spacing.xs }}>Balance due</strong>
                <strong className={styles.tabular} style={{ textAlign: 'right', paddingTop: spacing.xs }}>
                  {formatMoney(invoice.remainingCents)}
                </strong>
              </div>

              {invoice.payments && invoice.payments.length > 0 && (
                <div style={{ borderTop: `1px solid ${colors.borderLight}`, paddingTop: spacing.md }}>
                  <div style={{ ...typography.metadataLabel, color: colors.textSecondary, marginBottom: spacing.xs }}>
                    Payments
                  </div>
                  {invoice.payments.map(payment => (
                    <div key={payment.id} className={styles.listRow}>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: spacing.xs, flexWrap: 'wrap' }}>
                          <span style={{ fontWeight: typography.weightMedium }}>{payment.method}</span>
                          {payment.status && (
                            <Badge
                              size="sm"
                              variant={
                                payment.status === 'Failed' || payment.status === 'Reversed'
                                  ? 'error'
                                  : payment.status === 'Paid' || payment.status === 'Successful' || payment.status === 'Recorded' || payment.status === 'Deposited to bank'
                                    ? 'success'
                                    : 'neutral'
                              }
                            >
                              {payment.status}
                            </Badge>
                          )}
                        </div>
                        <div style={{ fontSize: typography.sizeSm, color: colors.textSecondary }}>
                          {formatDateOnly(payment.date)}
                          {payment.payer ? ` · ${payment.payer}` : ''}
                          {payment.failureReason ? ` · ${payment.failureReason}` : ''}
                        </div>
                      </div>
                      <div className={styles.tabular} style={{ fontWeight: typography.weightMedium, flexShrink: 0 }}>
                        {formatMoney(payment.amountCents)}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </ModalBody>
          <ModalFooter>
            <Button variant="secondary" onClick={onClose}>Close</Button>
          </ModalFooter>
        </>
      )}
    </Modal>
  )
}
