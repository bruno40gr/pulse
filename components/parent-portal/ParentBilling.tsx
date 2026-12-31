'use client'

import { useEffect, useState } from 'react'
import { Receipt } from 'lucide-react'
import { Button, DenseSectionPanel, EmptyState, FieldGrid, Input, Select } from '@/components/academy/ui'
import { spacing } from '@/lib/academy/tokens'
import { NotificationCard } from '@/components/ui/NotificationCard'
import { ResponsiveDataTable } from '@/components/ui/DataGridTable'
import type { PortalRecords } from '@/lib/academy/parent-portal-records'
import { useIsMobile } from '@/lib/useMediaQuery'
import { SectionHeader, SectionHeading } from './SectionHeader'
import { invoiceOutstanding } from '@/lib/academy/academy-family-preview'
import { previewMoney } from '@/lib/academy/academy-student-preview'
import { formatScheduleDate } from '@/lib/academy/academy-enrollment-schedule'
import { filterInvoiceHistory, type InvoiceHistoryView } from './InvoiceHistoryFilter'
import { InvoiceCard, InvoicePreview } from './InvoicePreview'
import { PortalHeading } from './ParentPortalSections'
import styles from './ParentPortal.module.css'

const states = { awaiting: 'Waiting for payer', pending: 'Sent to school', reviewed: 'Reviewed by school', declined: 'Declined', withdrawn: 'Withdrawn' }
type Activity = {
  payers: string[]
  holders: { id: string; name: string }[]
  transactions: { id: string; invoice: string; date: string; method: string; cents: number }[]
  requests: { id: string; kind: string; summary: string; payer: string; date: string; mine: boolean; status: keyof typeof states }[]
}
const money = (cents: number) => previewMoney(cents, 'USD')
async function exchange(tenant: string, command: Record<string, string>): Promise<Activity> {
  const response = await fetch('/api/academy/parent-portal/billing?' + new URLSearchParams({ tenant }), {
    method: 'POST', cache: 'no-store', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(command),
  })
  if (!response.ok) throw new Error(String(response.status))
  return response.json()
}

export function ParentBilling({ family, tenant }: { family: PortalRecords; tenant?: string }) {
  const { account, children, data: { invoices }, billingComplete } = family
  const compact = useIsMobile(1120)
  const [invoiceLimit, showInvoices] = useState(3)
  const [transactionLimit, showTransactions] = useState(5)
  const [filtersOpen, toggleFilters] = useState(false)
  const [payerOpen, togglePayer] = useState(false)
  const [view, setView] = useState<InvoiceHistoryView>('all')
  const [selected, select] = useState('')
  const [form, edit] = useState('')
  const [activity, setActivity] = useState<Activity>()
  const [retry, reload] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [filter, filterBy] = useState('all')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [notice, setNotice] = useState('')
  useEffect(() => {
    if (!tenant) return
    let current = true
    setActivity(undefined)
    setError('')
    exchange(tenant, { action: 'read' }).then(result => {
      if (current) setActivity(result)
    }).catch(() => {
      if (current) setError('Transactions and billing requests are unavailable.')
    })
    return () => { current = false }
  }, [tenant, retry, family.data])

  async function send(command: Record<string, string>) {
    if (!tenant || busy) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      setActivity(await exchange(tenant, command))
      if (command.action === 'invoice') edit('')
      if (command.action === 'payer') togglePayer(false)
      setNotice(command.action === 'payer' ? 'Waiting for the proposed payer to accept.' :
        command.action === 'invoice' || command.action === 'accept' ? 'Request sent to the school.' :
        command.action === 'withdraw' ? 'Request withdrawn.' : 'Request declined.')
    } catch (e) {
      if (e instanceof Error && e.message === '403') setActivity(undefined)
      setError(e instanceof Error && e.message === '409' ? 'This request already exists.' : 'Could not confirm the change. Refresh requests before retrying.')
    } finally { setBusy(false) }
  }

  const invoice = invoices.find(item => item.id === selected)
  const open = invoices.filter(item => item.status === 'Open').sort((a,b) => a.due.localeCompare(b.due))
  const due = open.reduce((n,i) => n + invoiceOutstanding(i), 0)
  const late = open.filter(i => i.due < family.today)
  const overdue = late.reduce((n,i) => n + invoiceOutstanding(i), 0)
  const plans = children.flatMap(child => child.subscriptions.map(plan => ({ ...plan, name: child.name })))
  const history = filterInvoiceHistory(invoices, view)
  const requests = activity?.requests
  const rows = activity?.transactions.filter(t => (!from || t.date >= from) && (!to || t.date <= to) &&
    (filter === 'all' || (filter === 'payments' ? t.cents > 0 : t.cents < 0)))
  return <>
    {invoice && <InvoicePreview invoice={invoice} onBack={() => select('')} />}
    <div hidden={!!invoice} className={styles.accountSection}>
      <PortalHeading title="Billing" right={activity && children.length > 0 && !form &&
        <Button size="sm" onClick={() => edit('invoice')}>Request custom invoice</Button>} />
      {!tenant ? <p className={styles.muted}>Sign in with your family email code to see transactions and manage billing requests.</p> :
        error ? <div role="alert">{error} <Button variant="secondary" size="sm" onClick={() => reload(n => n + 1)}>Refresh requests</Button></div> :
        !activity ? <div role="status">Loading billing activity…</div> : null}
      {notice && <div role="status">{notice}</div>}
      <div className={styles.accountGrid}>
        <div className={styles.stack}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: spacing.sm }}>
            <NotificationCard fullWidth label="Amount due" value={billingComplete ? money(due) : 'Unavailable'}
              caption={billingComplete ? open.length + ' unpaid' : undefined} />
            <NotificationCard fullWidth label="Overdue" caption={billingComplete ? late.length + ' overdue' : undefined}
              tone={overdue ? 'danger' : 'neutral'} value={billingComplete ? money(overdue) : 'Unavailable'} />
          </div>
          {form === 'invoice' && <DenseSectionPanel title="Custom invoice" headingLevel="h2">
            <form className={styles.stack} onSubmit={event => {
              event.preventDefault()
              const fields = new FormData(event.currentTarget)
              void send({ action: 'invoice', id: crypto.randomUUID(), student: String(fields.get('student')),
                purpose: String(fields.get('purpose')), from: String(fields.get('from')), to: String(fields.get('to')) })
            }}>
              <FieldGrid>
                <Select label="Student" name="student" required>{children.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>
                <Select label="Purpose" name="purpose"><option>Itemized invoice</option><option>Reimbursement</option><option>Tax records</option></Select>
                <Input type="date" label="Service start" name="from" required onChange={e => { const end = e.target.form?.elements.namedItem('to'); if (end instanceof HTMLInputElement) end.min = e.target.value }} />
                <Input type="date" label="Service end" name="to" required />
              </FieldGrid>
              <div><Button type="submit" disabled={busy}>Send request</Button> <Button type="button" variant="secondary" onClick={() => edit('')}>Cancel</Button></div>
            </form>
          </DenseSectionPanel>}
          <SectionHeader compactActions actions={<Select aria-label="Invoice status" controlSize="toolbar" fullWidth={false} value={view}
            onChange={event => { setView(event.target.value as InvoiceHistoryView); showInvoices(3) }}>
            <option value="all">All invoices</option><option value="unpaid">Unpaid</option><option value="past">Past invoices</option>
          </Select>}>
            <SectionHeading>Invoices</SectionHeading>
          </SectionHeader>
          {history.slice(0, invoiceLimit).map(i => <InvoiceCard key={i.id} invoice={i} onView={() => select(i.id)} />)}
          {!history.length && <EmptyState icon={<Receipt />} title="No matching invoices" />}
          {history.length > invoiceLimit && <Button variant="secondary" onClick={() => showInvoices(n => n + 10)}>Show more invoices</Button>}
          {activity && <DenseSectionPanel title="Transactions" headingLevel="h2" contentStyle={{ display: 'grid', gap: 16, gridTemplateColumns: 'minmax(0, 1fr)' }}
            actions={<Button size="sm" variant="secondary" aria-expanded={filtersOpen} onClick={() => {
              toggleFilters(!filtersOpen)
              if (filtersOpen) { setFrom(''); setTo(''); filterBy('all') }
            }}>{filtersOpen ? 'Clear and close' : 'Filter transactions'}</Button>}>
            {filtersOpen && <FieldGrid columns={3}>
              <Select label="Type" value={filter} onChange={e => filterBy(e.target.value)}><option value="all">All transactions</option><option value="payments">Payments</option><option value="returns">Refunds</option></Select>
              <Input type="date" label="From" value={from} onChange={e => setFrom(e.target.value)} />
              <Input type="date" label="To" value={to} onChange={e => setTo(e.target.value)} />
            </FieldGrid>}
            {to && from > to && <div role="alert">Choose an end date on or after the start date.</div>}
            <ResponsiveDataTable ariaLabel="Transactions" minDesktopWidth="100%" stickyHeader={false} rows={rows?.slice(0, transactionLimit) ?? []}
              getRowKey={r => r.id + r.invoice} emptyContent={activity.transactions.length ? 'No matching transactions' : 'No verified payments or refunds for your invoices.'}
              columns={compact ? [
                { id: 'payment', header: 'Activity', width: '1.3fr', render: r => <div>{r.cents < 0 ? 'Refund' : 'Payment'} · {r.method}
                  <div className={styles.muted}>{formatScheduleDate(r.date, { dateStyle: 'medium' })}</div></div> },
                { id: 'amount', header: 'Amount', width: '1fr', render: r => <div>{money(r.cents)}
                  {invoices.some(i => i.id === r.invoice) && <div><Button size="sm" variant="secondary" aria-label={'Open invoice ' + r.invoice}
                    onClick={() => select(r.invoice)}>View invoice</Button></div>}</div> },
              ] : [
                { id: 'date', header: 'Date', width: '1fr', render: r => formatScheduleDate(r.date, { dateStyle: 'medium' }) },
                { id: 'type', header: 'Type', width: '1fr', render: r => r.cents < 0 ? 'Refund' : 'Payment' },
                { id: 'method', header: 'Method', width: '1fr', render: r => r.method },
                { id: 'amount', header: 'Amount', width: '1fr', render: r => money(r.cents) },
                { id: 'invoice', header: 'Invoice', width: '1fr', render: r => invoices.some(i => i.id === r.invoice) &&
                  <Button size="sm" variant="secondary" aria-label={'Open invoice ' + r.invoice} onClick={() => select(r.invoice)}>View invoice</Button> },
              ]} />
            {rows && rows.length > transactionLimit && <Button variant="secondary" onClick={() => showTransactions(n => n + 10)}>Show more transactions</Button>}
          </DenseSectionPanel>}
        </div>
        <aside className={styles.stack} aria-label="Payers and requests">
          <DenseSectionPanel title="Payers" headingLevel="h2" contentStyle={{ display: 'grid', gap: 16 }}
            actions={activity && plans.length > 0 && <Button variant="secondary" size="sm" aria-expanded={payerOpen}
              onClick={() => togglePayer(!payerOpen)}>{payerOpen ? 'Cancel' : 'Change payer'}</Button>}>
            <div><div className={styles.muted}>Billed to</div>{account.holderName}</div>
            {activity && <div><div className={styles.muted}>Verified payers</div>{activity.payers.join(', ') || 'None verified'}</div>}
            {activity && payerOpen && (!activity.holders.length ? 'Contact the school to add another eligible account holder.' :
              <form className={styles.stack} onSubmit={event => {
                event.preventDefault()
                const fields = new FormData(event.currentTarget)
                const plan = plans.find(p => p.id === fields.get('plan'))
                if (plan) void send({ action: 'payer', id: crypto.randomUUID(), student: plan.studentId, plan: plan.id, payer: String(fields.get('payer')) })
              }}>
                <FieldGrid columns={1}>
                  <Select label="Subscription" name="plan" required>{plans.map(p => <option key={p.id} value={p.id}>{p.name} · {p.program} · {money(p.rate)}</option>)}</Select>
                  <Select label="New payer" name="payer" defaultValue="" required><option value="" disabled>Choose account holder</option>
                    {activity.holders.map(h => <option key={h.id} value={h.id}>{h.name}</option>)}</Select>
                </FieldGrid>
                <span className={styles.muted}>The new payer must accept in their portal before the school reviews future billing. Existing invoices stay unchanged.</span>
                <div><Button type="submit" disabled={busy}>Request payer change</Button></div>
              </form>)}
          </DenseSectionPanel>
          {!!requests?.length && <DenseSectionPanel title="Billing requests" headingLevel="h2" contentStyle={{ display: 'grid', gap: 16 }}>
            {requests.map(r => <div key={r.id}>
              <strong>{r.kind === 'payer' ? 'Change payer to ' + r.payer : 'Custom invoice'}</strong> · {r.summary}
              <p className={styles.muted}>{formatScheduleDate(r.date, { dateStyle: 'medium' })} · {states[r.status]}</p>
              {r.mine && ['awaiting','pending'].includes(r.status) && <Button disabled={busy} size="sm" variant="secondary" onClick={() => send({ action: 'withdraw', id: r.id })}>Withdraw request</Button>}
              {!r.mine && r.status === 'awaiting' && <div>
                <p>Agree to be the proposed payer for future invoices? The school will review the request. This does not authorize a charge.</p>
                <Button disabled={busy} size="sm" onClick={() => send({ action: 'accept', id: r.id })}>Accept</Button>{' '}
                <Button disabled={busy} size="sm" variant="secondary" onClick={() => send({ action: 'decline', id: r.id })}>Decline</Button>
              </div>}
            </div>)}
          </DenseSectionPanel>}
          <DenseSectionPanel title="Payment methods" headingLevel="h2">
            <span className={styles.muted}>Adding or replacing a card will be available when online payments are connected.</span>
          </DenseSectionPanel>
        </aside>
      </div>
    </div>
  </>
}
