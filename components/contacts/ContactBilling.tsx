'use client'

import { LoadingSkeleton } from '@/components/ui/LoadingSkeleton'
import { useEffect, useRef, useState } from 'react'
import { Button, DenseSectionPanel, DetailField, FieldGrid, Input, Select, Textarea } from '@/components/ui'
import { Disclosure } from '@/components/ui/Disclosure'
import type { Contact } from '@/app/dashboard/contacts/page'
import { ResponsiveDataTable } from '@/components/ui/DataGridTable'
import { SubscriptionCard } from '@/components/academy/content-studio-prototype/students/SubscriptionCard'
import { Tabs } from '@/components/ui/Tabs'
import { cents, remaining, totals, validCharge, validDetail, type InvoiceDetail, type BillingAccount, type Charge } from '@/lib/contact-billing'
import { COMMUNICATION_TIME_ZONE } from '@/lib/communication-time'
import { colors, spacing, typography } from '@/lib/tokens'
import { LessonSummary } from '@/components/ui/LessonSummary'
import { ContactProfileLink } from '@/components/ui/ContactProfileLink'
import styles from './ContactBilling.module.css'
import { ContactInvoices } from './ContactInvoices'

const today = () => new Intl.DateTimeFormat('sv-SE', { timeZone: COMMUNICATION_TIME_ZONE }).format(new Date())
const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })
const money = (amount: number) => usd.format(amount / 100)
const stack = { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', minWidth: 0, gap: spacing.lg }
const row = { display: 'flex', alignItems: 'center', flexWrap: 'wrap' as const, gap: spacing.md }
const columns = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 140px), 1fr))', gap: spacing.md }
const layoutVariables = { '--billing-gap': spacing.xl, '--billing-small-gap': spacing.xs, '--billing-border': colors.border } as React.CSSProperties
const dateLabel = (date: string) => new Date(date.slice(0, 10) + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })

const tabs = [
  { key: 'overview', label: 'Overview' },
  { key: 'subscriptions', label: 'Subscriptions' },
  { key: 'invoices', label: 'Invoices' },
  { key: 'transactions', label: 'Transactions' },
  { key: 'arrangements', label: 'Billing arrangements' },
]

export type BillingDrafts = { invoice?: InvoiceDraft; payment?: { id: string; value: string }; scopes?: Record<string, BillingDrafts> }
type InvoiceDraft = { id: string; learner: string; payer: string; lines: { description: string; quantity: string; rate: string }[]; fields: InvoiceDetail['fields']; message: string; credit: string; due: string }
type Props = { people?: Contact[]; tenant: string; account: string; student?: string; expand?: () => void; recent?: boolean; onOpenPerson?: (id: string) => void; drafts?: BillingDrafts; funding?: React.ReactNode; onOpenFunding?: () => void; initialTab?: 'overview' | 'funding' }

export function ContactBilling(props: Props) {
  return <AccountBilling key={[props.tenant, props.account, props.student].join('/')} {...props} />
}

function AccountBilling({ tenant, account, student, expand, recent, people = [], onOpenPerson, drafts, funding, onOpenFunding, initialTab = 'overview' }: Props) {
  const url = '/api/contacts/billing?' + new URLSearchParams({ tenant, account })
  const [data, setData] = useState<BillingAccount>()
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [retry, setRetry] = useState(0)
  const [mode, setMode] = useState<'summary' | 'add' | 'pay'>('summary')
  const [filter, setFilter] = useState(student || '')
  const [tab, setTab] = useState<string>(initialTab)
  const [showEnded, setShowEnded] = useState(false)
  const [editingArrangement, setEditingArrangement] = useState<string>()
  const [arrangementPayer, setArrangementPayer] = useState('')
  const [arrangementMethod, setArrangementMethod] = useState('')
  const pending = useRef(false)
  const scope = filter || 'account'
  if (drafts && !drafts.scopes) drafts.scopes = {}
  if (drafts?.scopes && !drafts.scopes[scope]) drafts.scopes[scope] = {}
  const formDrafts = drafts?.scopes?.[scope]

  useEffect(() => {
    if (initialTab === 'funding') onOpenFunding?.()
  }, [initialTab, onOpenFunding])

  useEffect(() => {
    const cancel = new AbortController()
    fetch(url, { cache: 'no-store', signal: cancel.signal }).then(async response => {
      const result = await response.json()
      if (cancel.signal.aborted) return
      if (response.ok) setData(result)
      else setError(response.status === 403 ? 'Billing access required.' : 'Could not load billing.')
    }).catch(() => { if (!cancel.signal.aborted) setError('Could not load billing.') })
    return () => cancel.abort()
  }, [url, retry])

  async function save(action: object, message: string) {
    if (pending.current) return
    pending.current = true
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(action) })
      const result = await response.json()
      if (!response.ok) return setError(result.error || 'Check your changes.')
      setData(result)
      setEditingArrangement(undefined)
      if (formDrafts && mode === 'add') delete formDrafts.invoice
      if (formDrafts && mode === 'pay') delete formDrafts.payment
      setMode('summary')
      setNotice(message)
    } catch {
      setError('Save could not be confirmed. Retry here or check billing before entering it again.')
    } finally {
      pending.current = false
      setBusy(false)
    }
  }

  if (!data && !error) return <LoadingSkeleton label="Loading billing" />
  if (!data && expand && !recent && error === 'Billing access required.') return null
  if (!data) return <DenseSectionPanel title="Billing"><div role="alert">{error}</div>
    {error !== 'Billing access required.' && <Button variant="secondary" onClick={() => { setError(''); setRetry(retry + 1) }}>Retry</Button>}
  </DenseSectionPanel>

  const students = data.unavailable ? people.map(p => ({ id: p.student_id ?? '', name: [p.first_name, p.last_name].join(' ').trim() })) : data.students
  const charges = (data.charges ?? []).filter(c => !filter || c.student === filter)
  const { outstanding, overdue } = totals(charges, today())
  const change = (next: typeof mode) => { setError(''); setNotice(''); setMode(next) }
  const studentName = (id: string | null) => students.find(s => s.id === id)?.name || (id ? 'Former student' : data.name)
  const subscriptionRows = (history: boolean) => students.filter(s => !filter || filter === s.id).flatMap(s =>
    (history ? people.find(p => p.student_id === s.id)?.profile_ended_enrollments ?? [] : people.find(p => p.student_id === s.id)?.profile_enrollments ?? []).map(e => ({
      ...e, studentId: s.id, name: s.name, label: e.instrument || e.session_name || e.plan_name || 'Subscription',
    })))
  const subscriptions = subscriptionRows(false)
  const endedSubscriptions = subscriptionRows(true)
  const pay = data.canWrite && outstanding > 0 && <Button disabled={busy} variant="secondary" onClick={() => change('pay')}>Pay now</Button>
  const manage = <Button variant="secondary" size="sm" onClick={expand}>Manage billing</Button>
  const missing = <div role="status">Invoice and payment records aren’t connected yet.</div>
  const messages = <>{notice && <div role="status">{notice}</div>}
    {error && <div role="alert" style={{ color: colors.error }}>{error}</div>}</>
  if (mode === 'add') return <div style={stack}>{messages}
    <ChargeForm data={data} drafts={formDrafts} student={filter || student} busy={busy} cancel={() => change('summary')}
      submit={charge => save({ ...charge, kind: 'create' }, charge.draft ? 'Draft saved.' : 'Invoice issued for ' + money(remaining(charge)) + '.')} />
  </div>
  if (mode === 'pay') return <DenseSectionPanel title="Pay now" contentStyle={stack}>{messages}
    <Payment amount={outstanding} drafts={formDrafts} busy={busy} name={filter ? studentName(filter) : data.name}
      record={(id, payment) => save({ id, kind: 'cash', student: filter || null, cents: payment, expected: outstanding }, money(payment) + ' cash payment recorded.')} cancel={() => change('summary')} />
  </DenseSectionPanel>
  const overview = !!expand || tab === 'overview'
  const transactions = data.transactions?.filter(t => charges.some(c => c.id === t.charge))
  const payerName = (id?: string) => data.holders?.find(holder => holder.id === id)?.name
  const methodName = (id?: string) => data.paymentMethods?.find(method => method.id === id)?.label
  const arrangements = data.arrangements?.filter(item => !filter || item.student === filter)
  const nextInvoice = arrangements?.flatMap(item => item.nextInvoice ? [item.nextInvoice] : []).sort((a, b) => a.date.localeCompare(b.date))[0]
  const subscriptionCards = <>
    {!!endedSubscriptions.length && <div style={row}><Button size="sm" variant="secondary" aria-expanded={showEnded} onClick={() => setShowEnded(current => !current)}>{showEnded ? 'Hide ended' : 'Show ended'}</Button></div>}
    {!subscriptions.length && <div>No current subscriptions in this contact view.</div>}
    {[...subscriptions, ...(showEnded ? endedSubscriptions : [])].map(s => {
      const arrangement = arrangements?.find(item => item.subscriptionId === s.id)
      const payer = payerName(arrangement?.payerId)
      const method = methodName(arrangement?.methodId)
      return <SubscriptionCard key={s.id}
        title={<LessonSummary part="identity" instrument={s.label} level={s.level} plan={s.plan_name || s.session_name} />}
        status={s.status === 'active' ? { key: 'active', label: 'Active' } : s.status === 'ended' ? { key: 'ended', label: 'Ended' } : undefined}
        detail={<div style={{ display: 'grid', gap: spacing.sm }}>
          <div>{s.name}</div>
          <LessonSummary part="details" format={s.service_type} duration={s.duration} plan={s.plan_name || s.session_name} />
          <div>{[s.lesson_day, s.lesson_time].filter(Boolean).join(' at ')}</div>
          {s.instructor && (s.instructor_person_id && onOpenPerson ? <ContactProfileLink name={s.instructor} onClick={() => { if (s.instructor_person_id) onOpenPerson(s.instructor_person_id) }} /> : <div>{s.instructor}</div>)}
        </div>}
        payment={arrangement && <div style={typography.bodySmall}>{payer ? `Paid by ${payer}` : 'Payer unavailable'} · {method || 'Payment method unavailable'}</div>} />
    })}
  </>
  const invoiceList = (recentOnly: boolean) => <DenseSectionPanel contentStyle={stack} title={recentOnly ? 'Recent invoices' : 'Invoices'}
    actions={recentOnly && !expand ? <Button variant="secondary" size="sm" onClick={() => setTab('invoices')}>View all</Button> : undefined}>
    {data.unavailable ? missing : !charges.length && <div>No invoices yet.</div>}
    {(recentOnly ? charges.slice(0, 3) : charges).map(c => {
      const payments = transactions?.filter(t => t.charge === c.id) ?? []
      const last = payments[0]
      const paymentSummary = payments.length > 1 ? `${payments.length} payments` : last
        ? [payerName(last.payerId), last.method || 'Cash'].filter(Boolean).join(' · ')
        : [studentName(c.student), arrangements?.find(item => item.subscriptionId === c.subscriptionId)?.title].filter(Boolean).join(' · ')
      return <Disclosure key={c.id} summary={<span className={styles.invoiceSummary} style={layoutVariables}>
        <span><strong>{c.description}</strong><span style={{ display: 'block', color: colors.textSecondary, marginTop: spacing.xs }}>{paymentSummary}</span></span>
        <span className={styles.invoiceAmount}><strong>{money(c.cents - c.credit)}</strong>
          <span style={{ display: 'block', marginTop: spacing.xs, color: !c.draft && !remaining(c) ? colors.success : colors.textSecondary }}>
            {c.draft ? 'Draft' : remaining(c) ? 'Due ' + dateLabel(c.due) : last ? 'Paid ' + dateLabel(last.date) : 'Paid'}
          </span>
        </span>
      </span>}>
        <div style={{ ...stack, paddingTop: spacing.md }}>
          {c.reference && <DetailField label="Invoice" value={c.reference} />}
          <DetailField label="Bill to" value={payerName(c.payerId) || data.name} />
          {c.detail && <InvoicePreview detail={c.detail} total={c.cents} credit={c.credit} />}
          {payments.map(t => <div key={t.id + t.charge} style={{ ...row, justifyContent: 'space-between' }}>
            <span>{[dateLabel(t.date), payerName(t.payerId), t.method || 'Cash'].filter(Boolean).join(' · ')}</span><strong>{money(t.cents)}</strong>
          </div>)}
          {c.paid > 0 && remaining(c) > 0 && <DetailField label="Remaining" value={money(remaining(c))} />}
          {c.draft && data.canWrite && <Button disabled={busy} variant="secondary" onClick={() => save({ kind: 'issue', id: c.id }, 'Invoice issued.')}>Issue invoice</Button>}
        </div>
      </Disclosure>
    })}
  </DenseSectionPanel>
  return <div style={{ ...stack, ...layoutVariables }}>
    {messages}
    {!expand && <>
      <div style={{ ...row, justifyContent: 'space-between', alignItems: 'center' }}>
        <div style={{ flex: '1 1 540px', minWidth: 0, maxWidth: '100%' }}><Tabs scrollable ariaLabel="Billing sections" items={funding ? [...tabs, { key: 'funding', label: 'Funding' }] : tabs} activeKey={tab} onChange={next => { setTab(next); change('summary'); if (next === 'funding') onOpenFunding?.() }} /></div>
        {tab === 'funding' ? null : students.length > 1 ? <Select aria-label="Student" wrapperStyle={{ width: 'fit-content', maxWidth: '100%' }} value={filter} onChange={event => { setFilter(event.target.value); change('summary') }}>
          <option value="">All students</option>
          {students.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
        </Select> : <span>{students[0]?.name || data.name}</span>}
      </div>
    </>}
    {!expand && tab === 'funding' && funding}
    {overview && <div className={!expand ? styles.overview : undefined} style={layoutVariables}><div style={stack}><DenseSectionPanel title="Account balance" actions={expand && manage} contentStyle={stack}>
      {data.unavailable ? <>{missing}
        {!expand && students.filter(s => !filter || filter === s.id).map(s =>
          <DetailField key={s.id} label={s.name} value={subscriptions.filter(sub => sub.studentId === s.id).map(sub => sub.label).join(', ') || 'No subscriptions shown'} />)}
      </> : <>
        <div style={columns}>
          <DetailField label="Outstanding" value={money(outstanding)} />
          <DetailField label="Overdue" value={money(overdue)} />
          <DetailField label="Unpaid invoices" value={String(charges.filter(c => remaining(c) > 0).length)} />
          {!expand && <DetailField label="Next invoice" value={nextInvoice ? `${money(nextInvoice.cents)} · ${dateLabel(nextInvoice.date)}` : 'Unavailable'} />}
        </div>
        {pay}
        {!expand && !filter && students.length > 1 && students.map(s => <div key={s.id} style={{ ...row, justifyContent: 'space-between' }}>
          <span>{s.name}</span>{money(totals(charges.filter(c => c.student === s.id), today()).outstanding)}
        </div>)}
        {!expand && !filter && charges.some(c => !c.student || !students.some(s => s.id === c.student)) &&
          <div>Other account charges · {money(totals(charges.filter(c => !students.some(s => s.id === c.student)), today()).outstanding)}</div>}
      </>}
    </DenseSectionPanel>
      {(!expand || recent) && !data.unavailable && invoiceList(true)}
    </div>{!expand && <DenseSectionPanel title={filter ? studentName(filter) : 'Subscriptions'} contentStyle={stack}>{subscriptionCards}</DenseSectionPanel>}</div>}
    {!expand && tab === 'invoices' && <ContactInvoices key={filter} data={data} charges={charges} today={today()} busy={busy} onCreate={() => change('add')} onIssue={id => { void save({ kind: 'issue', id }, 'Invoice issued.') }} />}
    {!expand && tab === 'subscriptions' && <div style={stack}>{subscriptionCards}</div>}
    {!expand && tab === 'arrangements' && <DenseSectionPanel title="Billing arrangements">
      <ResponsiveDataTable rows={arrangements ?? subscriptions.map(s => ({ id: s.id, subscriptionId: s.id, title: s.label, student: s.studentId, description: '', payerId: undefined, methodId: undefined, frequency: undefined, nextInvoice: undefined }))} getRowKey={s => s.id} ariaLabel="Billing arrangements" minDesktopWidth={800}
        stickyHeader={false} emptyContent="No current subscriptions" columns={[
          { id: 'plan', header: 'Subscription', width: '1fr', render: s => <DetailField label={s.title} value={s.description || ''} /> },
          { id: 'student', header: 'Student', width: '1fr', render: s => studentName(s.student) },
          { id: 'payer', header: 'Payer', width: '1fr', render: s => payerName(s.payerId) || 'Unavailable' },
          { id: 'method', header: 'Payment method', width: '1fr', render: s => methodName(s.methodId) || 'Unavailable' },
          { id: 'frequency', header: 'Frequency', width: '1fr', render: s => s.frequency || 'Unavailable' },
          { id: 'next', header: 'Next invoice', width: '1fr', render: s => s.nextInvoice ? `${money(s.nextInvoice.cents)} · ${dateLabel(s.nextInvoice.date)}` : 'Unavailable' },
          { id: 'edit', header: '', width: 'auto', render: s => data.canWrite && data.canEditArrangements && <Button variant="secondary" size="sm" onClick={() => { setEditingArrangement(s.id); setArrangementPayer(s.payerId || ''); setArrangementMethod(s.methodId || '') }}>Edit</Button> },
        ]} />
      {!data.arrangements && <div style={{ color: colors.textSecondary }}>Payers and payment methods aren’t connected yet.</div>}
      {editingArrangement && <div style={stack}>
        <FieldGrid><Select label="Payer" value={arrangementPayer} onChange={event => { setArrangementPayer(event.target.value); setArrangementMethod('') }}>
          <option value="">Choose payer</option>{data.holders?.map(holder => <option key={holder.id} value={holder.id}>{holder.name}</option>)}
        </Select><Select label="Payment method" value={arrangementMethod} onChange={event => setArrangementMethod(event.target.value)}>
          <option value="">Choose payment method</option>{data.paymentMethods?.filter(method => method.payerId === arrangementPayer).map(method => <option key={method.id} value={method.id}>{method.label}</option>)}
        </Select></FieldGrid>
        <div style={row}><Button variant="secondary" onClick={() => setEditingArrangement(undefined)}>Cancel</Button><Button disabled={busy || !arrangementPayer || !arrangementMethod} onClick={async () => { await save({ kind: 'arrangement', id: editingArrangement, payerId: arrangementPayer, methodId: arrangementMethod }, 'Billing arrangement saved.') }}>Save changes</Button></div>
      </div>}
    </DenseSectionPanel>}
    {!expand && tab === 'transactions' && <DenseSectionPanel title="Transactions" contentStyle={stack}>
      {data.unavailable ? missing : !transactions ? 'Payment history is unavailable.' : !transactions.length && 'No payments yet.'}
      {transactions?.map(t => <div key={t.id + t.charge} style={{ ...row, justifyContent: 'space-between' }}>
        <div><div>{payerName(t.payerId) || (t.payerId ? 'Payer unavailable' : 'Cash payment')}</div><div style={{ color: colors.textSecondary }}>{[dateLabel(t.date), t.method || 'Cash', charges.find(c => c.id === t.charge)?.reference || charges.find(c => c.id === t.charge)?.description].filter(Boolean).join(' · ')}</div></div>
        <strong>{money(t.cents)}</strong>
      </div>)}
    </DenseSectionPanel>}
  </div>
}

function InvoicePreview({ detail, total, credit }: { detail: InvoiceDetail; total: number; credit: number }) {
  return <div style={{ ...stack, overflowWrap: 'anywhere' }}>
    {detail.fields.map((f, i) => <DetailField key={i} label={f.label} value={f.value} />)}
    <ResponsiveDataTable rows={detail.lines.map((line, index) => ({ ...line, index }))} getRowKey={line => String(line.index)} ariaLabel="Invoice line items" stickyHeader={false} minDesktopWidth={400} emptyContent="No line items" columns={[
      { id: 'description', header: 'Description', width: '2fr', render: line => line.description || '—' },
      { id: 'quantity', header: 'Qty', width: '1fr', render: line => Number.isFinite(line.quantity) ? String(line.quantity) : '—' },
      { id: 'rate', header: 'Rate', width: '1fr', render: line => Number.isFinite(line.rate) ? money(line.rate) : '—' },
      { id: 'amount', header: 'Amount', width: '1fr', align: 'right', render: line => Number.isFinite(line.rate * line.quantity) ? money(line.rate * line.quantity) : '—' },
    ]} />
    {credit > 0 && <DetailField label="Credit" value={money(credit)} />}
    <div style={{ ...row, justifyContent: 'space-between' }}><span>Total due</span><strong>{Number.isFinite(total - credit) ? money(total - credit) : '—'}</strong></div>
    {detail.message}
  </div>
}

function ChargeForm({ data, student, busy, cancel, submit, drafts }: {
  data: BillingAccount; student?: string; busy: boolean; cancel: () => void; submit: (charge: Charge) => void; drafts?: BillingDrafts
}) {
  const [id] = useState(() => drafts?.invoice?.id || crypto.randomUUID())
  const [learner, setLearner] = useState(drafts?.invoice?.learner ?? (data.students.find(s => s.id === student)?.id || ''))
  const blank = { description: '', quantity: '1', rate: '' }
  const [lines, setLines] = useState(drafts?.invoice?.lines ?? [blank])
  const [fields, setFields] = useState<InvoiceDetail['fields']>(drafts?.invoice?.fields ?? [])
  const [message, setMessage] = useState(drafts?.invoice?.message ?? '')
  const [payer, setPayer] = useState(drafts?.invoice?.payer ?? (data.canSelectPayer ? data.holders?.[0]?.id || '' : ''))
  const [credit, setCredit] = useState(drafts?.invoice?.credit ?? '')
  const [due, setDue] = useState(drafts?.invoice?.due ?? today)
  useEffect(() => {
    if (drafts) drafts.invoice = { id, learner, payer, lines, fields, message, credit, due }
  }, [drafts, id, learner, payer, lines, fields, message, credit, due])
  const detail = { fields, message, lines: lines.map(l => ({ description: l.description.trim(), quantity: /^\d+$/.test(l.quantity) ? Number(l.quantity) : NaN, rate: cents(l.rate) })) }
  const total = detail.lines.reduce((sum, l) => sum + l.rate * l.quantity, 0)
  const charge = { id, student: learner || null, description: detail.lines[0].description, cents: total, credit: cents(credit || '0'), paid: 0, due, draft: false,
    ...(payer ? { payerId: payer } : {}),
    ...(data.detailed ? { detail } : {}) }
  const valid = validCharge(charge) && validDetail(detail, total)
  const duplicate = valid && data.charges.some(c => c.student === charge.student && c.description.toLowerCase() === charge.description.toLowerCase() && c.cents === total)
  return <div style={stack}>
    <div style={{ ...row, justifyContent: 'space-between' }}><strong>Create invoice</strong><Button variant="ghost" disabled={busy} onClick={cancel}>Cancel</Button></div>
    <div className={styles.editor} style={layoutVariables}>
      <DenseSectionPanel title="Invoice" contentStyle={stack} actions={<span>Draft</span>}>
        {data.schoolName && <strong>{data.schoolName}</strong>}
        <FieldGrid><DetailField label="Bill to" value={data.holders?.find(holder => holder.id === payer)?.name || data.name} />
        {learner && <DetailField label="Student" value={data.students.find(s => s.id === learner)?.name || ''} />}
        <DetailField label="Invoice date" value={dateLabel(today())} /><DetailField label="Due date" value={dateLabel(due)} /></FieldGrid>
        <InvoicePreview detail={detail} total={total} credit={charge.credit} />
      </DenseSectionPanel>
      <DenseSectionPanel title="Invoice details" contentStyle={stack}>
        {data.canSelectPayer && !!data.holders?.length && <Select label="Bill to" disabled={busy} value={payer} onChange={event => setPayer(event.target.value)}>{data.holders.map(holder => <option key={holder.id} value={holder.id}>{holder.name}</option>)}</Select>}
        {data.students.length > 0 && <Select label="Student" disabled={busy} value={learner} onChange={e => setLearner(e.target.value)}>
          <option value="">Entire account</option>{data.students.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
        </Select>}
        <Input label="Due date" type="date" disabled={busy} value={due} onChange={e => setDue(e.target.value)} />
        {lines.map((l, i) => {
          const edit = (patch: Partial<typeof blank>) => setLines(lines.map((v, j) => i === j ? { ...v, ...patch } : v))
          return <div key={i} style={stack}>
            <Input label="Description" disabled={busy} maxLength={120} value={l.description} onChange={e => edit({ description: e.target.value })} />
            <FieldGrid>
              {data.detailed && <Input label="Quantity" inputMode="numeric" disabled={busy} value={l.quantity} onChange={e => edit({ quantity: e.target.value })} />}
              <Input label="Rate ($)" inputMode="decimal" disabled={busy} value={l.rate} onChange={e => edit({ rate: e.target.value })} />
            </FieldGrid>
            {lines.length > 1 && <Button variant="ghost" disabled={busy} onClick={() => setLines(lines.filter((_, j) => i !== j))}>Remove line</Button>}
          </div>
        })}
        {data.detailed && lines.length < 30 && <Button variant="secondary" disabled={busy} onClick={() => setLines([...lines, blank])}>Add line item</Button>}
        <Input label="Credit ($)" inputMode="decimal" disabled={busy} value={credit} onChange={e => setCredit(e.target.value)} />
        {data.detailed && <>
          {fields.map((f, i) => <div key={i} style={stack}>
            <FieldGrid>{(['label', 'value'] as const).map(k => <Input key={k} label={k === 'label' ? 'Label' : 'Value'} disabled={busy} maxLength={k === 'label' ? 60 : 200}
              value={f[k]} onChange={e => setFields(fields.map((v, j) => i === j ? { ...v, [k]: e.target.value } : v))} />)}</FieldGrid>
            <Button variant="ghost" disabled={busy} onClick={() => setFields(fields.filter((_, j) => i !== j))}>Remove field</Button>
          </div>)}
          {fields.length < 10 && <Button variant="secondary" disabled={busy} onClick={() => setFields([...fields, { label: '', value: '' }])}>Add custom field</Button>}
          <Textarea label="Message on invoice" rows={4} disabled={busy} maxLength={1000} value={message} onChange={e => setMessage(e.target.value)} />
        </>}
        {duplicate && <div role="alert">A similar invoice exists. Only continue for a separate purchase.</div>}
      </DenseSectionPanel>
    </div>
    <div style={{ ...row, justifyContent: 'flex-end' }}>
      <Button variant="secondary" disabled={busy || !valid} onClick={() => submit({ ...charge, draft: true })}>Save draft</Button>
      <Button disabled={busy || !valid} onClick={() => submit(charge)}>Issue invoice</Button>
    </div>
  </div>
}

function Payment({ amount, name, busy, record, cancel, drafts }: {
  amount: number; name: string; busy: boolean; record: (id: string, payment: number) => void; cancel: () => void; drafts?: BillingDrafts
}) {
  const [id] = useState(() => drafts?.payment?.id || crypto.randomUUID())
  const [value, setValue] = useState(drafts?.payment?.value ?? (amount / 100).toFixed(2))
  useEffect(() => { if (drafts) drafts.payment = { id, value } }, [drafts, id, value])
  const payment = cents(value)
  const valid = payment > 0 && payment <= amount
  return <>
    <DetailField label={name} value={money(amount) + ' outstanding'} />
    <Input label="Cash received ($)" inputMode="decimal" disabled={busy} value={value} onChange={e => setValue(e.target.value)}
      error={valid ? undefined : 'Enter an amount up to ' + money(amount)} />
    <DetailField label="Remaining balance" value={valid ? money(amount - payment) : '—'} />
    <div>Record only cash already received. The earliest due invoice is paid first.</div>
    <div style={row}>
      <Button variant="secondary" disabled={busy} onClick={cancel}>Cancel</Button>
      <Button disabled={!valid || busy} onClick={() => record(id, payment)}>Record cash payment</Button>
    </div>
  </>
}
