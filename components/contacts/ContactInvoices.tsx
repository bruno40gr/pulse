'use client'

import { useState } from 'react'
import { Badge, Button, DetailField, FieldGrid, Select, SurfacePanel } from '@/components/ui'
import { ButtonBase } from '@/components/ui/ButtonBase'
import { ResponsiveDataTable } from '@/components/ui/DataGridTable'
import { colors, shadows, spacing, typography } from '@/lib/tokens'
import { remaining, invoiceAmount, isReceipt, type BillingAccount, type Charge } from '@/lib/contact-billing'
import styles from './ContactInvoices.module.css'
import documentStyles from '@/components/academy/content-studio-prototype/students/InvoicePreview.module.css'

const currency = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })
const money = (value: number | null) => value === null ? 'Unavailable' : currency.format(value / 100)
const date = (value: string) => new Date(value.slice(0, 10) + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
export function invoiceStatus(charge: Charge, today: string) {
  const balance = remaining(charge)
  return charge.draft ? 'Draft' : balance === null ? charge.sourceStatus || 'Unavailable' : balance <= 0 ? 'Paid' : charge.due < today ? 'Overdue' : 'Open'
}
function State({ charge, today }: { charge: Charge; today: string }) {
  const status = invoiceStatus(charge, today)
  return <Badge size="sm" variant={status === 'Paid' ? 'success' : status === 'Overdue' ? 'warning' : 'neutral'}>{status}</Badge>
}

/** Shared invoice list/detail composition; supplied records retain operational ownership. */
export function ContactInvoices({ data, charges, today, busy, onCreate, onIssue, paymentAction }: {
  data: BillingAccount; charges: Charge[]; today: string; busy: boolean; onCreate: () => void; onIssue: (id: string) => void; paymentAction?: React.ReactNode
}) {
  const [status, setStatus] = useState('all')
  const [selectedId, setSelectedId] = useState<string>()
  const visible = charges.filter(charge => status === 'all' || invoiceStatus(charge, today) === status)
  const selected = visible.find(charge => charge.id === selectedId) ?? visible[0]
  const student = (charge: Charge) => data.students.find(item => item.id === charge.student)?.name || data.name
  const payments = (charge: Charge) => (data.transactions ?? []).filter(item => item.charge === charge.id && isReceipt(item)).sort((a, b) => b.date.localeCompare(a.date))
  const summary = (charge: Charge) => {
    const receipts = payments(charge)
    return [student(charge), charge.draft ? charge.reference : remaining(charge) === null ? 'Unavailable' : (remaining(charge) ?? 0) > 0 ? `Due ${date(charge.due)}`
      : receipts.length > 1 ? `${receipts.length} payments` : receipts[0] ? `${receipts[0].method || (receipts[0].source === 'opus1' ? 'Unavailable' : 'Cash')} · ${date(receipts[0].date)}` : 'Paid'].filter(Boolean).join(' · ')
  }
  return <section style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: spacing.xl, minWidth: 0 }} aria-label="Invoices">
    <div style={{ display: 'flex', justifyContent: 'space-between', gap: spacing.md, flexWrap: 'wrap' }}>
      <Select aria-label="Invoice status" value={status} wrapperStyle={{ width: 'fit-content' }} onChange={event => setStatus(event.target.value)}>
        <option value="all">All statuses</option>{[...new Set(['Draft', 'Open', 'Overdue', 'Paid', ...charges.map(charge => invoiceStatus(charge, today))])].map(value => <option key={value}>{value}</option>)}
      </Select>
      <div style={{ display: 'flex', gap: spacing.md, flexWrap: 'wrap' }}>{paymentAction}{data.canWrite && <Button disabled={busy} onClick={onCreate}>Create invoice</Button>}</div>
    </div>
    {data.unavailable ? <SurfacePanel appearance="flat">Invoice and payment records aren’t connected yet.</SurfacePanel> : <div className={styles.workspace}>
      <ResponsiveDataTable rows={visible} getRowKey={charge => charge.id} ariaLabel="Invoices" stickyHeader={false} minDesktopWidth={480} activeRowKey={selected?.id} emptyContent="No invoices"
        onRowClick={charge => setSelectedId(charge.id)}
        columns={[
          { id: 'invoice', header: 'Invoice', width: 'minmax(0, 3fr)', render: charge => <ButtonBase className={styles.invoiceButton} aria-pressed={selected?.id === charge.id} aria-label={`View invoice ${charge.reference || charge.description}`} onClick={() => setSelectedId(charge.id)}>
            <strong>{charge.description}</strong><span style={{ color: colors.textSecondary, ...typography.bodySmall }}>{summary(charge)}</span>
          </ButtonBase> },
          { id: 'status', header: 'Status', width: 'minmax(80px, 1fr)', render: charge => <State charge={charge} today={today} /> },
          { id: 'amount', header: 'Amount', width: 'minmax(85px, 1fr)', align: 'right', render: charge => <div style={{ textAlign: 'right' }}><strong>{money(invoiceAmount(charge))}</strong>{charge.paid > 0 && (remaining(charge) ?? 0) > 0 && <div style={{ color: colors.textSecondary, ...typography.bodySmall }}>{money(remaining(charge))} due</div>}</div> },
        ]} />
      {selected && <div className={styles.previewCanvas} style={{ background: colors.surfaceMuted, padding: spacing.xl }}>
        <article aria-label="Selected invoice" className={styles.document} style={{ background: colors.surface, border: `1px solid ${colors.border}`, boxShadow: shadows.sm, padding: spacing['2xl'], gap: spacing.xl, fontFamily: typography.fontSans, fontSize: typography.sizeBase, lineHeight: 1.5 }}>
          <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: spacing.md }}>
            <div>{data.schoolName && <div style={{ ...typography.bodySmall, color: colors.textSecondary, marginBottom: spacing.sm }}>{data.schoolName}</div>}<h2 style={{ ...typography.h2, margin: 0 }}>Invoice</h2><div style={{ color: colors.textSecondary, marginTop: spacing.xs }}>{selected.reference || selected.id}</div></div>
            <State charge={selected} today={today} />
          </header>
          <FieldGrid><DetailField label="Bill to" value={data.holders?.find(holder => holder.id === selected.payerId)?.name || (selected.source === 'opus1' ? 'Unavailable' : data.name)} /><DetailField label="Due date" value={date(selected.due)} /><DetailField label="Student" value={student(selected)} /></FieldGrid>
          {selected.source === 'opus1' && !selected.detail ? <DetailField label="Line items" value="Unavailable" /> : <div className={documentStyles.tableWrap}><table className={documentStyles.table} aria-label="Invoice line items">
            <thead><tr>{['Description', 'Qty', 'Rate', 'Amount'].map(label => <th scope="col" key={label}>{label}</th>)}</tr></thead>
            <tbody>{(selected.detail?.lines ?? [{ description: selected.description, quantity: 1, rate: selected.cents }]).map((line, index) => <tr key={index}><td>{line.description}</td><td>{line.quantity}</td><td>{money(line.rate)}</td><td>{money(line.quantity * line.rate)}</td></tr>)}</tbody>
          </table></div>}
          <dl className={styles.totals}>
            <dt>Invoice total</dt><dd>{money(selected.totalUnavailable ? null : selected.cents)}</dd>
            {selected.credit > 0 && <><dt>Credit</dt><dd>−{money(selected.credit)}</dd></>}
            <dt>Paid</dt><dd>−{money(selected.paid)}</dd>
            <dt><strong>{selected.draft ? 'Draft balance' : 'Balance due'}</strong></dt><dd><strong>{money(selected.draft && !selected.balance && !selected.source ? selected.cents - selected.credit - selected.paid : remaining(selected))}</strong></dd>
          </dl>
          {!!payments(selected).length && <section aria-label="Invoice payments"><h3 style={{ ...typography.cardTitle, marginTop: 0 }}>Payments</h3>{payments(selected).map(payment => <div key={payment.id + payment.charge} className={styles.payment}>
            <div>{payment.method || (payment.source === 'opus1' ? 'Unavailable' : 'Cash')} · {date(payment.date)}{payment.payerId && <div style={{ color: colors.textSecondary, ...typography.bodySmall }}>{data.holders?.find(holder => holder.id === payment.payerId)?.name || 'Payer unavailable'}</div>}</div><span>{money(payment.cents)}</span>
          </div>)}</section>}
          {selected.detail?.fields.map((field, index) => <DetailField key={index} label={field.label} value={field.value} />)}
          {selected.detail?.message && <div style={{ whiteSpace: 'pre-wrap' }}>{selected.detail.message}</div>}
          {selected.draft && data.canWrite && <Button disabled={busy} onClick={() => onIssue(selected.id)}>Issue invoice</Button>}
        </article>
      </div>}
    </div>}
  </section>
}