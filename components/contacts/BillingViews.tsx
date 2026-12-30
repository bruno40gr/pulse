'use client'

import { FileText } from 'lucide-react'
import { useState, type CSSProperties, type ReactNode } from 'react'
import { Badge, Button, Input, DenseSectionPanel, Select, DetailField } from '@/components/ui'
import { ButtonBase } from '@/components/ui/ButtonBase'
import { ResponsiveDataTable } from '@/components/ui/DataGridTable'
import { paymentMethodLabel, invoiceCaption, invoiceRecipient, invoiceStudents, billingPayers, remaining, billingFigures, isReceipt, isRecordedPayment, invoiceDisplayStatus as state, matchesInvoiceStatus, transactionStatus, recentBillingActivity, type BillingAccount, type Charge, type InvoiceDetail } from '@/lib/contact-billing'
import { useMediaQuery } from '@/lib/useMediaQuery'
import { COMMUNICATION_TIME_ZONE } from '@/lib/communication-time'
import { Modal, ModalHeader, ModalBody, ModalFooter } from '@/components/ui/Modal'
import { OverflowMenu } from '@/components/ui/OverflowMenu'
import { Notice } from '@/components/ui/Notice'
import { cents, invoiceAmount } from '@/lib/contact-billing'
import { InvoiceFieldStep, InvoiceTools } from './InvoiceTools'
import type { ManagePayer } from './BillingPayers'
import { colors, spacing } from '@/lib/tokens'
import tableStyles from '@/components/ui/DataGridTable.module.css'
import s from './Billing.module.css'

const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })
export const money = (value: number | null) => value === null ? 'Unavailable' : Number.isFinite(value) ? usd.format(value / 100) : '—'
const date = (value: string) => value ? new Date(value.length === 10 ? value + 'T12:00:00Z' : value)
  .toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: value.length === 10 ? 'UTC' : COMMUNICATION_TIME_ZONE }) : '—'
const reference = (id: string) => id.split('-')[0].toUpperCase()
type Receipt = NonNullable<BillingAccount['transactions']>[number]

function methodName(entry: Receipt) {
  if (entry.cashHistory) return entry.cashHistory.kind === 'reversal' ? 'Cash reversal' : 'Cash payment'
  return paymentMethodLabel(entry.method || (entry.source === 'opus1' ? 'Unavailable' : 'Cash'))
}

function TransactionStatus({ entry }: { entry: Receipt }) {
  const label = transactionStatus(entry)
  const variant = label === 'Failed' ? 'error' : label === 'Successful' ? 'success' : label === 'Processing' ? 'warning' : 'neutral'
  return <span><Badge size="sm" variant={variant} style={{ whiteSpace: 'normal' }}>{label}</Badge>
    {label === 'Failed' && entry.failureReason && <small>{entry.failureReason}</small>}
  </span>
}

function Status({ label, unpaid }: { label: string; unpaid: boolean }) {
  if (unpaid) return <Badge size="sm" variant="error">{label === 'Open' ? 'Outstanding' : label}</Badge>
  const ink = label === 'Paid' ? colors.greenDark : label === 'Overdue' ? colors.warning : label === 'Draft' ? colors.textSecondary : colors.tealInk
  return <Badge size="sm" variant="neutral" style={{ color: ink, whiteSpace: 'nowrap' }}>{label}</Badge>
}

export function InvoiceDocument({ tools, school, detail, due, credit, total, student, billTo, invoice, payments, today, actions }: {
  tools?: ReactNode; school?: Pick<BillingAccount, 'schoolName' | 'schoolLogo'>; detail: InvoiceDetail; due: string; credit: number; total: number; student?: string; billTo: ReactNode
  invoice?: Charge; payments?: Receipt[]; today: string; actions?: ReactNode
}) {
  const voided = invoice?.sourceStatus === 'Voided'
  const paid = invoice?.paid ?? 0
  const draft = !invoice || invoice.draft
  return <article id={invoice ? `invoice-${invoice.id}` : undefined} className={s.paper} aria-label="Invoice document">
    <div className={s.between}>
    {school?.schoolLogo ? <img src={school.schoolLogo} alt={school.schoolName || 'School logo'} referrerPolicy="no-referrer" style={{ maxWidth: '50%', height: spacing['4xl'], objectFit: 'contain', objectPosition: 'left' }} /> : school?.schoolName && <strong>{school.schoolName}</strong>}
    {tools}</div>
    <div className={s.between}>
      <div><h2>Invoice</h2>{invoice && <small title={invoice.id}>{invoice.source && invoice.reference ? invoiceCaption(invoice) : invoice.reference || '#' + reference(invoice.id)}</small>}</div>
      <Status unpaid={!!invoice && (remaining(invoice) ?? 0) > 0} label={invoice ? state(invoice, today) : 'Draft'} />
    </div>
    <div className={s.facts}>
      <div><small>Bill to</small>{billTo}</div>
      <div><small>Due date</small>{date(due)}</div>
      {student && <div><small>Student</small>{student}</div>}
      {detail.fields.map((f,i) => <div key={i}><small>{f.label}</small>{f.value}</div>)}
    </div>
    {invoice?.source === 'opus1' && !invoice.detail ? <div>Line items<small>Unavailable</small></div> : <table className={s.lines} aria-label="Invoice line items">
      <thead><tr><th>Description</th><th>Qty</th><th>Rate</th><th>Amount</th></tr></thead>
      <tbody>{detail.lines.map((l,i) => <tr key={i}>
        <td>{l.description || '—'}</td><td>{Number.isFinite(l.quantity) ? l.quantity : '—'}</td>
        <td>{money(l.rate)}</td><td>{money(l.rate * l.quantity)}</td>
      </tr>)}</tbody>
    </table>}
    <div className={s.totals}>
      {!!invoice?.discount && <div className={s.between}>Discount<span>−{money(invoice.discount)}</span></div>}
      {credit > 0 && <div className={s.between}>Credit<span>−{money(credit)}</span></div>}
      {paid > 0 && <><div className={s.between}>Invoice total<span>{money(invoice?.totalUnavailable ? null : total - credit - (invoice?.discount ?? 0))}</span></div>
        <div className={s.between}>Paid<span>−{money(paid)}</span></div></>}
      {voided ? <strong className={s.between}>Voided invoice total<span>{money(invoice.totalUnavailable ? null : total)}</span></strong> : <strong className={s.between}>{draft ? 'Invoice total' : 'Balance due'}<span>{money(invoice && !draft ? remaining(invoice) : invoice?.totalUnavailable ? null : total - credit - (invoice?.discount ?? 0) - paid)}</span></strong>}
    </div>
    {detail.message && <p>{detail.message}</p>}
    {!!payments?.length && <div><h3>Payment history</h3>{payments.map(p => <div className={s.item} key={p.id}>
      <span>{p.cashHistory?.kind === 'reversal' ? 'Cash payment reversed' : <>{methodName(p)} <TransactionStatus entry={p} /></>}
        <small>{[date(p.date), p.payer, p.reference].filter(Boolean).join(' · ')}</small>
      </span><span>{money(p.cents)}</span>
    </div>)}</div>}
    {actions}
  </article>
}

export type BillingHistory = {
  invoice?: string; status?: string; transaction?: string; transactionInvoice?: string; transactionStatus?: string; from?: string; to?: string
}
const receiptKey = (receipt: Receipt) => JSON.stringify([receipt.id, receipt.charge])

type Props = {
  refunds?: {
    available: (invoice: string, originalId: string) => number
    submit: (event: { id: string; invoice: string; originalId: string; cents: number }) => void
  }
  manage: ManagePayer; history: BillingHistory; remember: (patch: BillingHistory) => void
  openInvoice: (id: string) => void; data: BillingAccount; charges: Charge[]
  documentId: string; closeDocument: () => void; theme: CSSProperties; narrow: boolean
  payment: ReactNode; notice: string; error: string
  currentDay?: string; tab: string; filter: string; studentName: (id: string | null) => string; today: string; busy: boolean
  create: () => void; issue: (id: string, payerId?: string) => void; pay: ReactNode; record: (invoice?: string) => void
}

export function UpcomingTuition({ data, filter, studentName, day, compact = false }: {
  data: BillingAccount; filter: string; studentName: (id: string) => string; day: string; compact?: boolean
}) {
  const invoice = data.charges?.filter(c => !data.unavailable && c.draft === false && !c.source && c.kind !== 'charge' &&
    c.due >= day && (!filter || c.student === filter) && (remaining(c) ?? 0) > 0)
    .sort((a, b) => a.due.localeCompare(b.due))[0]
  if (invoice) return <DetailField label="Next invoice due" value={money(remaining(invoice)) + ' · ' + date(invoice.due)} />
  const rows = data.outlook?.filter(row => !filter || row.student === filter)
  if (!rows?.length) return null
  const estimates = rows.filter(row => row.estimate !== undefined)
  const month = estimates[0]?.month
  const complete = month && estimates.length === rows.length && estimates.every(row => row.month === month)
  const period = month && new Date(month + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'long', timeZone: 'UTC' })
  const total = complete ? money(estimates.reduce((sum, row) => sum + (row.estimate ?? 0), 0)) : null
  const label = complete ? period + ' tuition estimate' : estimates.length ? 'Tuition estimates' : 'Subscription rates'
  return <DetailField label={label}>
    <div style={{ display: 'grid', gap: spacing.xs }}>
      {total && <strong>{total}</strong>}
      {(!compact || !total) && rows.map(row => {
        const identity = [!filter && studentName(row.student), row.title].filter(Boolean).join(' · ')
        const rate = row.rate === undefined ? 'Review pricing' : money(row.rate) + ' / ' + row.unit
        const amount = row.verifiedTotal !== undefined && row.issue ? money(row.verifiedTotal) + ' · Invoice date ' + date(row.issue)
          : row.estimate !== undefined ? [!complete && period, row.lessons + (row.lessons === 1 ? ' lesson' : ' lessons') +
            ' × ' + money(row.rate ?? null), rows.length > 1 && money(row.estimate)].filter(Boolean).join(' · ') : rate
        return <div key={row.enrollment}>
          {identity} · {amount}
          {row.reference !== undefined && <div><small>Opus reference {money(row.reference)} · Check rate difference</small></div>}
        </div>
      })}
      {rows.some(row => row.provisional) ? <small>School rates before discounts · Confirm the plan</small>
        : estimates.length > 0 && <small>Before discounts</small>}
      {compact && total && rows.some(row => row.reference !== undefined) && <small>Rate differs from Opus</small>}
    </div>
  </DetailField>
}

export function BillingViews({ manage, refunds, history, remember, documentId, closeDocument, theme, narrow, payment, notice, error,
  openInvoice, data, charges, tab, filter, studentName, today, currentDay = today, busy, create, issue, pay, record }: Props) {
  const compactTransactions = useMediaQuery('(max-width: 560px)')
  const [fields, setFields] = useState<number>()
  const [selection, setSelection] = useState<{ invoice: string; payer: string }>()
  const [refund, setRefund] = useState<{ key: string; id: string; value: string; error?: string }>()
  const { status = '', transactionInvoice = '', transactionStatus: outcome = '', from = '', to = '' } = history
  const { outstanding, overdue, first, second } = billingFigures(data, charges, today)
  const canOpenPayment = data.canOpenBillingForms || (data.canWrite && data.manualPayments)
  const paymentLabel = data.canOpenBillingForms || (data.canEditArrangements && data.payerContacts) ? 'Take payment' : 'Record payment'
  const unpaid = charges.filter(c => (remaining(c) ?? 0) > 0)
  const byId = new Map(charges.map(c => [c.id, c]))
  const transactions = data.transactions?.filter(p => byId.has(p.charge))
  const transactionInvoices = new Set(transactions?.map(p => p.charge))
  const filtering = from || to || transactionInvoice || outcome
  const filtered = transactions?.filter(p => {
    if (outcome && transactionStatus(p) !== outcome) return false
    if (transactionInvoice && p.charge !== transactionInvoice) return false
    if (!from && !to) return true
    const day = p.date.length === 10 ? p.date : new Intl.DateTimeFormat('sv-SE', { timeZone: COMMUNICATION_TIME_ZONE }).format(new Date(p.date))
    return (!from || day >= from) && (!to || day <= to)
  })
  const missing = <p role="status">Invoice and payment records aren’t connected yet.</p>
  const latest = (c: Charge) => transactions?.find(t => t.charge === c.id && (isReceipt(t) || isRecordedPayment(t)))
  function invoiceRow(c: Charge, selected?: boolean) {
    const last = latest(c)
    const label = state(c, today)
    const subtitle = label === 'Voided' || label === 'Closed' ? null : c.draft ? '#' + reference(c.id)
      : remaining(c) === null ? 'Unavailable' : remaining(c) ? 'Due ' + date(c.due)
      : last ? `${methodName(last)} · ${date(last.date)}` : 'Paid'
    return <ButtonBase key={c.id} type="button" aria-label={`View invoice ${c.reference || reference(c.id)}`} className={`${s.invoice} ${tableStyles.row}`} aria-pressed={selected}
      onClick={() => openInvoice(c.id)}>
      <span><strong>{invoiceCaption(c)}{(c.detail?.lines.length ?? 0) > 1 && ' + ' + ((c.detail?.lines.length ?? 1) - 1)}</strong>
        <small>{[invoiceStudents(data, c) || studentName(c.student), subtitle].filter(Boolean).join(' · ')}</small></span>
      <Status unpaid={(remaining(c) ?? 0) > 0} label={label} />
      <span className={s.amount}>{money(invoiceAmount(c))}{c.paid > 0 && (remaining(c) ?? 0) > 0 && <small>{money(remaining(c))} due</small>}</span>
    </ButtonBase>
  }
  function renderDocument(current: Charge, inModal = false) {
    const choose = current.draft && data.canWrite && data.canBillTo && !current.payerId &&
      !current.detail?.serviceRecipient && !!data.receiptPayers?.length
    const selected = choose && selection?.invoice === current.id ? selection.payer : ''
    const recipient = choose ? <Select aria-label="Bill to" disabled={busy} value={selected}
      onChange={event => setSelection({ invoice: current.id, payer: event.target.value })}>
      <option value="">Choose payer</option>
      {data.receiptPayers?.map(person => <option key={person.id} value={person.id}>{person.name}</option>)}
    </Select> : invoiceRecipient(data, current)
    return <div className={s.document} key={current.id}>
          <InvoiceDocument tools={!current.draft && <InvoiceTools addField={inModal ? () => setFields(current.detail?.fields.length) : undefined} invoice={current} data={data} busy={busy} manage={manage} status={state(current,today)} />} school={data} invoice={current} today={today} student={invoiceStudents(data, current)}
            detail={current.detail ?? {lines:[{description:current.description,quantity:1,rate:current.cents}],fields:[],message:''}}
            total={current.cents} credit={current.credit} due={current.due} billTo={recipient}
            payments={transactions?.filter(t => t.charge === current.id).map(t => ({ ...t, payer: t.payer || billingPayers(data).find(holder => holder.id === t.payerId)?.name }))}
            actions={canOpenPayment && (remaining(current) ?? 0) > 0
              ? <div className={s.between}><Button disabled={busy} onClick={() => record(current.id)}>{paymentLabel}</Button></div>
              : current.draft && data.canWrite && <Button disabled={busy || (!!choose && !data.receiptPayers?.some(person => person.id === selected))} onClick={() => issue(current.id, selected || undefined)}>Issue invoice</Button>} />
    </div>
  }
  const linked = byId.get(documentId)
  const title = linked ? `Invoice ${linked.reference || reference(linked.id)}` : ''
  const dismiss = () => {
    if (busy) return
    if (fields !== undefined) setFields(undefined)
    else closeDocument()
  }
  const invoiceModal = linked && <Modal isOpen layout={narrow ? 'fullscreen' : 'fixed'} size="lg" onClose={dismiss}
    ariaLabel={payment ? 'Take payment' : fields !== undefined ? 'Add custom field' : title}>
    {payment || (fields !== undefined
      ? <InvoiceFieldStep embedded invoice={linked} fields={fields} busy={busy} manage={manage} done={() => setFields(undefined)} />
      : <>
        <ModalHeader title={title} onClose={dismiss} />
        <ModalBody style={theme}>
          {notice && <Notice variant="success">{notice}</Notice>}
          {error && <div role="alert">{error}</div>}
          <div className={s.modalDocument}>{renderDocument(linked, true)}</div>
        </ModalBody>
      </>)}
  </Modal>
  if (tab === 'overview') {
    const activity = recentBillingActivity(charges, transactions)
    const scheduled = data.arrangements?.filter(a => !filter || a.student === filter)
      .flatMap(a => a.nextPayment && a.nextPayment.date >= currentDay ? [{ ...a.nextPayment, plan: a }] : [])
      .sort((a, b) => a.date.localeCompare(b.date))[0]
    const payer = scheduled && billingPayers(data).find(p => p.id === scheduled.plan.payerId)
    const method = scheduled && payer && data.paymentMethods?.find(m => m.id === scheduled.plan.methodId && m.payerId === payer.id)
    return <div className={s.overview}>
      {invoiceModal}
      <DenseSectionPanel title="Account balance" headingLevel="h2" actions={pay} headerAlignment="center">
        {data.unavailable ? missing : <>
          <div className={s.figures}>
            <div><small style={outstanding ? { color: colors.error } : undefined}>{first}</small><strong>{money(outstanding)}</strong></div>
            <div><small style={overdue ? { color: colors.error } : undefined}>{second}</small><strong>{money(overdue)}</strong></div>
          </div>
        </>}
        {scheduled ? <DetailField label="Next scheduled payment">
            <div>
              <strong>{money(scheduled.cents)} · {date(scheduled.date)}</strong>
              <small>{[!filter && studentName(scheduled.plan.student), scheduled.plan.title, payer?.name, method?.label].filter(Boolean).join(' · ')}</small>
            </div>
          </DetailField> : <UpcomingTuition data={data} filter={filter} studentName={studentName} day={currentDay} />}
      </DenseSectionPanel>
      <DenseSectionPanel title="Recent activity" headingLevel="h2">
        {data.unavailable ? missing : !activity.length ? <p>{transactions ? 'No recent activity' : 'Activity unavailable'}</p> :
          <ol className={s.activity} aria-label="Recent activity">{activity.map(event => {
            const content = <><span>
              <strong style={event.kind === 'Payment failed' ? { color: colors.error } : undefined}>{event.kind}</strong>
              <small>{[event.description, date(event.date)].filter(Boolean).join(' · ')}</small>
            </span><span>{money(event.cents)}</span></>
            return 'invoiceId' in event && event.kind !== 'Charge'
              ? <li key={event.id}><ButtonBase type="button" className={`${s.item} ${tableStyles.row}`} onClick={() => openInvoice(event.invoiceId)}>{content}</ButtonBase></li>
              : <li className={s.item} key={event.id}>{content}</li>
          })}</ol>}
      </DenseSectionPanel>
    </div>
  }
  if (data.unavailable) return <DenseSectionPanel>{missing}</DenseSectionPanel>
  const original = refund && filtered?.find(p => receiptKey(p) === refund.key)
  const limit = original && refunds ? refunds.available(original.charge, original.id) : 0
  const amount = cents(refund?.value ?? '')
  const valid = amount > 0 && amount <= limit
  const closeRefund = () => setRefund(undefined)
  if (tab === 'transactions') return <div className={s.stack}>
    {invoiceModal}
    {refund && refunds && original && limit > 0 && <Modal isOpen layout="fixed" size="sm" ariaLabel="Refund payment" onClose={closeRefund}>
      <ModalHeader title="Refund payment" onClose={closeRefund} />
      <ModalBody style={theme}><div className={s.stack}>
        <DetailField label="Payment" value={`${methodName(original)} · ${date(original.date)} · ${money(original.cents)}`} />
        <Input label="Refund amount ($)" inputMode="decimal" value={refund.value}
          error={refund.error || (refund.value && !valid ? `Enter up to ${money(limit)}` : undefined)}
          onChange={e => setRefund({ ...refund, value: e.target.value, error: undefined })} />
      </div></ModalBody>
      <ModalFooter><Button variant="ghost" onClick={closeRefund}>Cancel</Button>
        <Button disabled={busy || !valid} onClick={() => {
          try {
            refunds.submit({ id: refund.id, invoice: original.charge, originalId: original.id, cents: amount })
            closeRefund()
          } catch { setRefund({ ...refund, error: 'Check the remaining refundable amount.' }) }
        }}>Refund</Button>
      </ModalFooter>
    </Modal>}
    <div className={s.between} style={{flexWrap:'wrap',alignItems:'flex-end'}}>
    <div style={{display:'flex',alignItems:'end',flexWrap:'wrap',gap:spacing.sm,minWidth:0,maxWidth:'100%'}}>
    <Select controlSize="toolbar" label="Invoice" aria-label="Filter payments by invoice" fullWidth={false} wrapperStyle={{width:'fit-content'}}
      value={transactionInvoice} onChange={e => remember({ transactionInvoice: e.target.value })}>
      <option value="">All invoices</option>
      {charges.filter(c => transactionInvoices.has(c.id) || c.paid > 0).map(c => <option key={c.id} value={c.id}>{c.description === c.reference ? c.reference : `${c.description} · ${c.reference || reference(c.id)}`}</option>)}
    </Select>
    <Select controlSize="toolbar" label="Status" fullWidth={false} wrapperStyle={{width:'fit-content'}}
      value={outcome} onChange={e => remember({ transactionStatus: e.target.value })}>
      <option value="">All statuses</option>
      {Array.from(new Set(transactions?.map(transactionStatus))).sort().map(label => <option key={label}>{label}</option>)}
    </Select>
    <div style={{display:'grid',gridTemplateColumns:'repeat(2,minmax(0,1fr))',gap:spacing.sm,minWidth:0}}>
      <Input type="date" label="From" value={from} max={to || undefined} onChange={e => remember({ from: e.target.value })} />
      <Input type="date" label="To" value={to} min={from || undefined} onChange={e => remember({ to: e.target.value })} />
    </div>
    {filtering && <Button variant="secondary" size="toolbar" onClick={() => { remember({ from: '', to: '', transactionInvoice: '', transactionStatus: '' }) }}>Clear filters</Button>}
    </div>
    {canOpenPayment && outstanding !== null && (transactionInvoice
      ? unpaid.some(c => c.id === transactionInvoice)
      : outstanding !== null && outstanding > 0) && <Button disabled={busy} onClick={() => record(transactionInvoice)}>{paymentLabel}</Button>}
    </div>
    {from && to && from > to && <div role="alert">Choose an end date on or after the start date.</div>}
    <ResponsiveDataTable rows={filtered ?? []}
      getRowKey={receiptKey} activeRowKey={history.transaction}
      onRowClick={p => remember({ transaction: receiptKey(p) })} ariaLabel="Transactions" minDesktopWidth={compactTransactions ? '100%' : undefined} stickyHeader={false}
      emptyContent={!transactions ? 'Payment history unavailable' : filtering ? 'No matching transactions' : 'No transactions yet'} columns={[
        ...compactTransactions ? [] : [{id:'date',header:'Date',width:'1fr',render:(p: Receipt) => date(p.date)}],
        {id:'invoice',header:'Invoice',width:compactTransactions ? '1.15fr' : '1.4fr',render:p => {
          const invoice = byId.get(p.charge)
          const names = invoiceStudents(data, invoice)
          const number = invoice?.reference || reference(p.charge)
          return <span><Button size="sm" variant="secondary" aria-label={`View invoice ${number}`} onClick={() => { remember({ transaction: receiptKey(p) }); openInvoice(p.charge) }}>
            <FileText size={16} aria-hidden="true" />{number}
          </Button>{invoice?.source && invoice.description !== number && <small>{invoice.description}</small>}
          {compactTransactions && <small>{date(p.date)}{names && ` · ${names}`}</small>}</span>
        }},
        ...compactTransactions ? [] : [{id:'student',header:'Student',width:'1fr',render:(p: Receipt) => {
          return invoiceStudents(data, byId.get(p.charge)) || '—'
        }}],
        {id:'method',header:compactTransactions ? 'Payment' : 'Method',width:'1.5fr',render:p => <span>{methodName(p)}
          {compactTransactions && <span style={{ display: 'block' }}><TransactionStatus entry={p} /></span>}
          <small>{[p.payer || billingPayers(data).find(holder => holder.id === p.payerId)?.name, p.reference].filter(Boolean).join(' · ')}</small>
        </span>},
        ...compactTransactions ? [] : [
          {id:'status',header:'Status',width:'1.4fr',render:(p: Receipt) => <TransactionStatus entry={p} />},
          {id:'receipt',header:'Transaction ID',width:'1fr',render:(p: Receipt) => <span title={p.id}>#{reference(p.id)}</span>},
        ],
        {id:'amount',header:'Amount',align:'right',width:compactTransactions ? '5rem' : '7rem',render:p => money(p.cents)},
        ...refunds ? [{id:'actions',header:'',width:spacing['3xl'],render:(p: Receipt) => {
          const available = refunds.available(p.charge, p.id)
          return available > 0 ? <OverflowMenu label={`Payment actions for ${reference(p.id)}`} items={[{
            label: 'Refund', disabled: busy, onSelect: () => setRefund({ key: receiptKey(p), id: crypto.randomUUID(), value: (available / 100).toFixed(2) }),
          }]} /> : null
        }}] : [],
      ]} />
  </div>
  const visible = charges.filter(c => matchesInvoiceStatus(c, status, today))
  const current = visible.find(c => c.id === history.invoice) ?? visible[0]
  return <div className={s.stack}>
    {invoiceModal}
    <div className={s.between} style={{ alignItems: 'flex-end' }}>
      <Select controlSize="toolbar" label="Status" aria-label="Invoice status" fullWidth={false} value={status} onChange={e => { remember({ status: e.target.value }) }}>
        <option value="">All statuses</option>
        {[...new Set(['Open','Overdue','Partial','Paid','Draft', ...charges.map(c => state(c, today))])].map(v => <option key={v} value={v}>{v === 'Open' ? 'Outstanding' : v}</option>)}
      </Select>
      {(data.canWrite || data.canOpenBillingForms) && <Button disabled={busy} onClick={create}>Create invoice</Button>}
    </div>
    {!current ? <DenseSectionPanel>{status ? 'No matching invoices' : 'No invoices yet'}</DenseSectionPanel> :
      <div className={s.split}>
      <div className={s.list}><DenseSectionPanel style={{padding:0}}>
        <div className={s.listHead}><span>Invoice</span><span>Status</span><span className={s.amount}>Amount</span></div>
        {visible.map(c => invoiceRow(c, current.id === c.id))}
      </DenseSectionPanel></div>
      {!narrow && <div className={s.reader} key={current.id}>{renderDocument(current)}</div>}</div>}
  </div>
}
