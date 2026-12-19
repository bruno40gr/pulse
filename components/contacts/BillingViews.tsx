'use client'

import { useState, type ReactNode } from 'react'
import { Badge, Button, DenseSectionPanel, Select } from '@/components/ui'
import { ButtonBase } from '@/components/ui/ButtonBase'
import { ResponsiveDataTable } from '@/components/ui/DataGridTable'
import { SubscriptionCard } from '@/components/academy/content-studio-prototype/students/SubscriptionCard'
import type { Contact } from '@/app/dashboard/contacts/page'
import { remaining, totals, type BillingAccount, type Charge, type InvoiceDetail } from '@/lib/contact-billing'
import { COMMUNICATION_TIME_ZONE } from '@/lib/communication-time'
import { colors } from '@/lib/tokens'
import s from './Billing.module.css'

const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })
export const money = (value: number) => Number.isFinite(value) ? usd.format(value / 100) : '—'
const date = (value: string) => value ? new Date(value.length === 10 ? value + 'T12:00:00Z' : value)
  .toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: COMMUNICATION_TIME_ZONE }) : '—'
const reference = (id: string) => id.split('-')[0].toUpperCase()
const state = (c: Charge, today: string) => c.draft ? 'Draft' : !remaining(c) ? 'Paid' : c.due < today ? 'Overdue' : c.paid ? 'Partial' : 'Open'
type Receipt = NonNullable<BillingAccount['transactions']>[number]

function Status({ label }: { label: string }) {
  const ink = label === 'Paid' ? colors.greenDark : label === 'Overdue' ? colors.warning : label === 'Draft' ? colors.textSecondary : colors.tealInk
  return <Badge size="sm" variant="neutral" style={{ color: ink, whiteSpace: 'nowrap' }}>{label}</Badge>
}

export function InvoiceDocument({ detail, due, credit, total, student, billTo, invoice, payments, today, actions }: {
  detail: InvoiceDetail; due: string; credit: number; total: number; student?: string; billTo: string
  invoice?: Charge; payments?: Receipt[]; today: string; actions?: ReactNode
}) {
  const paid = invoice?.paid ?? 0
  const draft = !invoice || invoice.draft
  return <article className={s.paper} aria-label="Invoice document">
    <div className={s.between}>
      <div><h2>Invoice</h2>{invoice && <small title={invoice.id}>#{reference(invoice.id)}</small>}</div>
      <Status label={invoice ? state(invoice, today) : 'Draft'} />
    </div>
    <div className={s.facts}>
      <div><small>Bill to</small>{billTo}</div>
      <div><small>Due date</small>{date(due)}</div>
      {student && <div><small>Student</small>{student}</div>}
      {detail.fields.map((f,i) => <div key={i}><small>{f.label}</small>{f.value}</div>)}
    </div>
    <table className={s.lines}>
      <thead><tr><th>Description</th><th>Qty</th><th>Rate</th><th>Amount</th></tr></thead>
      <tbody>{detail.lines.map((l,i) => <tr key={i}>
        <td>{l.description || '—'}</td><td>{Number.isFinite(l.quantity) ? l.quantity : '—'}</td>
        <td>{money(l.rate)}</td><td>{money(l.rate * l.quantity)}</td>
      </tr>)}</tbody>
    </table>
    <div className={s.totals}>
      {credit > 0 && <div className={s.between}>Credit<span>−{money(credit)}</span></div>}
      {paid > 0 && <><div className={s.between}>Invoice total<span>{money(total - credit)}</span></div>
        <div className={s.between}>Paid<span>−{money(paid)}</span></div></>}
      <strong className={s.between}>{draft ? 'Invoice total' : 'Balance due'}<span>{money(total - credit - paid)}</span></strong>
    </div>
    {detail.message && <p>{detail.message}</p>}
    {!!payments?.length && <div><h3>Payments</h3>{payments.map(p => <div className={s.item} key={p.id}>
      <span>{p.method || 'Cash'} · {date(p.date)}{p.payer && <small>{p.payer} {p.reference && ' · '+p.reference}</small>}</span><span>{money(p.cents)}</span>
    </div>)}</div>}
    {actions}
  </article>
}

type Subscription = NonNullable<Contact['profile_enrollments']>[number] & { studentId: string; name: string; label: string }
type Props = {
  data: BillingAccount; charges: Charge[]; students: BillingAccount['students']; subscriptions: Subscription[]
  tab: string; filter: string; studentName: (id: string | null) => string; today: string; busy: boolean
  go: (tab: string) => void; create: () => void; issue: (id: string) => void; pay: ReactNode; record: (invoice?: string) => void
}

export function BillingViews({ data, charges, students, subscriptions, tab, filter, studentName, today, busy, go, create, issue, pay, record }: Props) {
  const [selection, select] = useState('')
  const [status, setStatus] = useState('')
  const [showDocument, show] = useState(false)
  const [transactionInvoice, setTransactionInvoice] = useState('')
  const { outstanding, overdue } = totals(charges, today)
  const unpaid = charges.filter(c => remaining(c) > 0)
  const byId = new Map(charges.map(c => [c.id, c]))
  const transactions = data.transactions?.filter(p => byId.has(p.charge))
  const missing = <p role="status">Invoice and payment records aren’t connected yet.</p>
  const open = (id: string) => {
    select(id)
    show(true)
    if (tab !== 'invoices') setStatus('')
    go('invoices')
  }
  const view = (to: string) => <Button size="sm" variant="ghost" onClick={() => { show(false); setStatus(''); setTransactionInvoice(''); go(to) }}>View all</Button>
  const latest = (c: Charge) => transactions?.find(p => p.charge === c.id)
  function invoiceRow(c: Charge, selected?: boolean) {
    const last = latest(c)
    return <ButtonBase key={c.id} type="button" className={s.invoice} aria-pressed={selected}
      onClick={() => open(c.id)}>
      <span><strong>{c.description}{(c.detail?.lines.length ?? 0) > 1 && ' + ' + ((c.detail?.lines.length ?? 1) - 1)}</strong>
        <small>{studentName(c.student)} · {last && !remaining(c) ? (last.method || 'Cash')+' · ' + date(last.date) : c.draft ? '#' + reference(c.id) : remaining(c) ? 'Due ' + date(c.due) : 'Paid in cash'}</small></span>
      <Status label={state(c,today)} />
      <span className={s.amount}>{money(c.cents - c.credit)}{c.paid > 0 && remaining(c) > 0 && <small>{money(remaining(c))} due</small>}</span>
    </ButtonBase>
  }
  if (tab === 'overview') {
    const others = charges.filter(c => !students.some(st => st.id === c.student))
    return <div className={s.overview}>
      <div className={s.stack}>
        <DenseSectionPanel title="Account balance" actions={pay} headerAlignment="center">
          {data.unavailable ? missing : <>
            <div className={s.figures}>
              <div><small>Outstanding</small><strong>{money(outstanding)}</strong></div>
              <div><small>Overdue</small><strong>{money(overdue)}</strong></div>
              <div><small>Unpaid invoices</small><strong>{unpaid.length}</strong></div>
            </div>
            {!filter && students.length > 1 && students.map(st => <div className={s.item} key={st.id}>
              {st.name}<span>{money(totals(charges.filter(c => c.student === st.id),today).outstanding)}</span></div>)}
            {!filter && others.length > 0 && <div className={s.item}>Other account charges<span>{money(totals(others,today).outstanding)}</span></div>}
          </>}
        </DenseSectionPanel>
        <DenseSectionPanel title="Subscriptions" actions={subscriptions.length > 0 && view('subscriptions')} headerAlignment="center">
          {!subscriptions.length && <p>No current subscriptions</p>}
          {subscriptions.slice(0,5).map(sub => <div className={s.item} key={sub.id}>
            <span><strong>{sub.label}</strong><small>{[sub.name, sub.instructor].filter(Boolean).join(' · ')}</small></span>
            <span className={s.amount}>{sub.plan_name || sub.service_type}<small>{[sub.lesson_day,sub.lesson_time].filter(Boolean).join(' ')}</small></span>
          </div>)}
        </DenseSectionPanel>
      </div>
      <div className={s.stack}>
        <DenseSectionPanel title="Recent invoices" actions={charges.length > 0 && view('invoices')} headerAlignment="center">
          {data.unavailable ? missing : !charges.length ? <p>No invoices yet</p> : charges.slice(0,5).map(c => invoiceRow(c))}
        </DenseSectionPanel>
        {!data.unavailable && <DenseSectionPanel title="Recent payments" actions={!!transactions?.length && view('transactions')} headerAlignment="center">
          {!transactions ? <p>Payment history is unavailable.</p> : !transactions.length ? <p>No payments yet</p> :
            transactions.slice(0,3).map(p => <div className={s.item} key={p.id+p.charge}>
              <span>{byId.get(p.charge)?.description}<small>{date(p.date)} · {p.method || 'Cash'}</small></span><span>{money(p.cents)}</span>
            </div>)}
        </DenseSectionPanel>}
      </div>
    </div>
  }
  if (tab === 'subscriptions') return <div className={s.stack}>
    {!subscriptions.length && <p>No current subscriptions</p>}
    {students.map(st => {
      const items = subscriptions.filter(sub => sub.studentId === st.id)
      return items.length ? <section key={st.id} className={s.stack}><h2>{st.name}</h2>
        <div className={s.grid}>{items.map(sub => <SubscriptionCard key={sub.id} title={sub.label}
          detail={[sub.plan_name,sub.service_type,sub.duration && sub.duration + ' min'].filter(Boolean).join(' · ')}
          schedule={[sub.lesson_day,sub.lesson_time].filter(Boolean).join(' at ')} instructor={sub.instructor} />)}</div>
      </section> : null
    })}
  </div>
  if (tab === 'arrangements') {
    const rows = subscriptions.map(sub => ({ ...sub, arrangement: data.arrangements?.find(a => a.enrollmentId === sub.id && a.studentId === sub.studentId) }))
    return <div className={s.stack}>
    <ResponsiveDataTable rows={rows} getRowKey={s => s.id} ariaLabel="Billing arrangements" minDesktopWidth={660}
      stickyHeader={false} emptyContent="No current subscriptions" columns={[
        { id: 'plan', header: 'Subscription', width: '1fr', render: s => s.label },
        { id: 'student', header: 'Student', width: '1fr', render: s => s.name },
        { id: 'name', header: 'Plan', width: '1fr', render: s => s.plan_name || '—' },
        { id: 'payer', header: 'Payer', width: '1fr', render: s => s.arrangement?.payer || '—' },
        { id: 'method', header: 'Payment method', width: '1fr', render: s => s.arrangement?.methodLabel || '—' },
        { id: 'frequency', header: 'Frequency', width: '1fr', render: s => s.arrangement?.frequency || '—' },
        { id: 'next', header: 'Next charge', width: '1fr', align: 'right', render: s => s.arrangement?.nextCharge ? money(s.arrangement.nextCharge.cents) + ' · ' + date(s.arrangement.nextCharge.date) : '—' },
      ]} />
    {!data.arrangements && <small>Payment arrangements haven’t been connected to subscriptions yet.</small>}
  </div>
  }
  if (data.unavailable) return <DenseSectionPanel>{missing}</DenseSectionPanel>
  if (tab === 'transactions') return <div className={s.stack}>
    <div className={s.between} style={{flexWrap:'wrap'}}>
    <Select controlSize="compact" aria-label="Filter payments by invoice" fullWidth={false} wrapperStyle={{width:'fit-content'}}
      value={transactionInvoice} onChange={e => setTransactionInvoice(e.target.value)}>
      <option value="">All invoices</option>
      {charges.filter(c => c.paid > 0).map(c => <option key={c.id} value={c.id}>{c.description} · #{reference(c.id)}</option>)}
    </Select>
    {data.canWrite && (transactionInvoice
      ? data.manualPayments && unpaid.some(c => c.id === transactionInvoice)
      : outstanding > 0) && <Button size="sm" disabled={busy} onClick={() => record(transactionInvoice)}>Record payment</Button>}
    </div>
    <ResponsiveDataTable rows={(transactions ?? []).filter(p => !transactionInvoice || p.charge === transactionInvoice)}
      getRowKey={p => p.id+p.charge} ariaLabel="Payment allocations" minDesktopWidth={650} stickyHeader={false}
      emptyContent={transactions ? 'No payments yet' : 'Payment history unavailable'} columns={[
        {id:'date',header:'Date',width:'1fr',render:p => date(p.date)},
        {id:'invoice',header:'Invoice',width:'1.6fr',render:p => <Button size="sm" variant="ghost" onClick={() => open(p.charge)}>{byId.get(p.charge)?.description} · #{reference(p.charge)}</Button>},
        {id:'student',header:'Student',width:'1fr',render:p => studentName(byId.get(p.charge)?.student ?? null)},
        {id:'method',header:'Method',width:'1fr',render:p => <span>{p.method || 'Cash'}<small>{p.payer} {p.reference}</small></span>},
        {id:'receipt',header:'Receipt',width:'1fr',render:p => <span title={p.id}>#{reference(p.id)}</span>},
        {id:'amount',header:'Amount applied',align:'right',width:'1fr',render:p => money(p.cents)},
      ]} />
  </div>
  const visible = charges.filter(c => !status || state(c,today) === status)
  const current = visible.find(c => c.id === selection) ?? visible[0]
  return <div className={s.stack}>
    <div className={s.between}>
      <Select controlSize="compact" aria-label="Invoice status" fullWidth={false} value={status} onChange={e => { setStatus(e.target.value); show(false) }}>
        <option value="">All statuses</option>
        {['Open','Overdue','Partial','Paid','Draft'].map(v => <option key={v}>{v}</option>)}
      </Select>
      {data.canWrite && <Button disabled={busy} onClick={create}>Create invoice</Button>}
    </div>
    {!current ? <DenseSectionPanel>{status ? 'No matching invoices' : 'No invoices yet'}</DenseSectionPanel> :
      <div className={s.split} data-detail={showDocument}>
        <div className={s.list}><DenseSectionPanel style={{padding:0}}>
          <div className={s.listHead}><span>Invoice</span><span>Status</span><span className={s.amount}>Amount</span></div>
          {visible.map(c => invoiceRow(c,current.id === c.id))}
        </DenseSectionPanel></div>
        <div className={s.reader} key={current.id}>
          <div className={s.back}><Button variant="ghost" onClick={() => show(false)}>Back to invoices</Button></div>
          <InvoiceDocument invoice={current} today={today} student={current.student ? studentName(current.student) : undefined}
            detail={current.detail ?? {lines:[{description:current.description,quantity:1,rate:current.cents}],fields:[],message:''}}
            total={current.cents} credit={current.credit} due={current.due} billTo={data.name}
            payments={transactions?.filter(t => t.charge === current.id)}
            actions={data.canWrite && data.manualPayments && remaining(current) > 0
              ? <div className={s.between}><Button variant="secondary" size="sm" disabled={busy} onClick={() => record(current.id)}>Record payment</Button></div>
              : current.draft && data.canWrite && <Button disabled={busy} onClick={() => issue(current.id)}>Issue invoice</Button>} />
        </div>
      </div>}
  </div>
}
