'use client'

import { LoadingSkeleton } from '@/components/ui/LoadingSkeleton'
import { useEffect, useRef, useState } from 'react'
import { Button, DenseSectionPanel, DetailField, FieldGrid, Input, Select } from '@/components/ui'
import type { Contact } from '@/app/dashboard/contacts/page'
import { ResponsiveDataTable } from '@/components/ui/DataGridTable'
import { SubscriptionCard } from '@/components/academy/content-studio-prototype/students/SubscriptionCard'
import { Tabs } from '@/components/ui/Tabs'
import { cents, remaining, totals, validCharge, validDetail, type InvoiceDetail, type BillingAccount, type Charge } from '@/lib/contact-billing'
import { COMMUNICATION_TIME_ZONE } from '@/lib/communication-time'
import { colors, spacing } from '@/lib/tokens'
import { LessonSummary } from '@/components/ui/LessonSummary'
import { ContactProfileLink } from '@/components/ui/ContactProfileLink'

const today = () => new Intl.DateTimeFormat('sv-SE', { timeZone: COMMUNICATION_TIME_ZONE }).format(new Date())
const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 0 })
const money = (amount: number) => usd.format(amount / 100)
const stack = { display: 'grid', minWidth: 0, gap: spacing.lg }
const row = { display: 'flex', alignItems: 'center', flexWrap: 'wrap' as const, gap: spacing.md }
const columns = { display: 'grid', gridAutoFlow: 'column', gridAutoColumns: 'minmax(0,1fr)', gap: spacing.sm }

const tabs = [
  { key: 'overview', label: 'Overview' },
  { key: 'subscriptions', label: 'Subscriptions' },
  { key: 'invoices', label: 'Invoices' },
  { key: 'transactions', label: 'Transactions' },
  { key: 'arrangements', label: 'Billing arrangements' },
]

type Props = { people?: Contact[]; tenant: string; account: string; student?: string; expand?: () => void; recent?: boolean; onOpenPerson?: (id: string) => void }

export function ContactBilling(props: Props) {
  return <AccountBilling key={[props.tenant, props.account, props.student].join('/')} {...props} />
}

function AccountBilling({ tenant, account, student, expand, recent, people = [], onOpenPerson }: Props) {
  const url = '/api/contacts/billing?' + new URLSearchParams({ tenant, account })
  const [data, setData] = useState<BillingAccount>()
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [retry, setRetry] = useState(0)
  const [mode, setMode] = useState<'summary' | 'add' | 'pay'>('summary')
  const [filter, setFilter] = useState(student || '')
  const [tab, setTab] = useState('overview')
  const [showEnded, setShowEnded] = useState(false)
  const pending = useRef(false)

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
  const pay = data.canWrite && outstanding > 0 && <Button disabled={busy} onClick={() => change('pay')}>Pay now</Button>
  const manage = <Button variant="secondary" size="sm" onClick={expand}>Manage billing</Button>
  const missing = <div role="status">Invoice and payment records aren’t connected yet.</div>
  const messages = <>{notice && <div role="status">{notice}</div>}
    {error && <div role="alert" style={{ color: colors.error }}>{error}</div>}</>
  if (mode === 'add') return <div style={stack}>{messages}
    <ChargeForm data={data} student={filter || student} busy={busy} cancel={() => change('summary')}
      submit={charge => save({ ...charge, kind: 'create' }, charge.draft ? 'Draft saved.' : 'Invoice issued for ' + money(remaining(charge)) + '.')} />
  </div>
  if (mode === 'pay') return <DenseSectionPanel title="Pay now" contentStyle={stack}>{messages}
    <Payment amount={outstanding} busy={busy} name={filter ? studentName(filter) : data.name}
      record={(id, payment) => save({ id, kind: 'cash', student: filter || null, cents: payment, expected: outstanding }, money(payment) + ' cash payment recorded.')} cancel={() => change('summary')} />
  </DenseSectionPanel>
  const overview = !!expand || tab === 'overview'
  const transactions = data.transactions?.filter(t => charges.some(c => c.id === t.charge))
  return <div style={stack}>
    {messages}
    {!expand && <>
      <div style={{ ...row, justifyContent: 'space-between' }}>
        {students.length > 1 ? <Select label="Student" wrapperStyle={{ width: 'fit-content', maxWidth: '100%' }} value={filter} onChange={event => { setFilter(event.target.value); change('summary') }}>
          <option value="">All students</option>
          {students.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
        </Select> : <span>{students[0]?.name || data.name}</span>}
        {data.canWrite && <div style={row}>{pay}<Button disabled={busy} variant={outstanding ? 'secondary' : 'primary'} onClick={() => change('add')}>Create invoice</Button></div>}
      </div>
      <Tabs scrollable ariaLabel="Billing sections" items={tabs} activeKey={tab} onChange={next => { setTab(next); change('summary') }} />
    </>}
    {overview && <DenseSectionPanel title="Account balance" actions={expand && manage} contentStyle={stack}>
      {data.unavailable ? <>{missing}
        {!expand && students.filter(s => !filter || filter === s.id).map(s =>
          <DetailField key={s.id} label={s.name} value={subscriptions.filter(sub => sub.studentId === s.id).map(sub => sub.label).join(', ') || 'No subscriptions shown'} />)}
      </> : <>
        <div style={columns}>
          <DetailField label="Outstanding" value={money(outstanding)} />
          <DetailField label="Overdue" value={money(overdue)} />
          <DetailField label="Unpaid invoices" value={String(charges.filter(c => remaining(c) > 0).length)} />
        </div>
        {expand && pay}
        {!expand && !filter && students.length > 1 && students.map(s => <div key={s.id} style={{ ...row, justifyContent: 'space-between' }}>
          <span>{s.name}</span>{money(totals(charges.filter(c => c.student === s.id), today()).outstanding)}
        </div>)}
        {!expand && !filter && charges.some(c => !c.student || !students.some(s => s.id === c.student)) &&
          <div>Other account charges · {money(totals(charges.filter(c => !students.some(s => s.id === c.student)), today()).outstanding)}</div>}
      </>}
    </DenseSectionPanel>}
    {((overview && (!expand || recent) && !data.unavailable) || tab === 'invoices') &&
      <DenseSectionPanel contentStyle={stack} title={overview ? 'Recent invoices' : 'Invoices'}>
        {data.unavailable ? missing : !charges.length && <div>No invoices yet.</div>}
        {(overview ? charges.slice(0, 3) : charges).map(c => {
          const last = transactions?.find(t => t.charge === c.id)
          return <div key={c.id} style={stack}>
            <div style={{ ...row, justifyContent: 'space-between', overflowWrap: 'anywhere' }}>
              <DetailField label={studentName(c.student)} value={c.description + ((c.detail?.lines.length ?? 0) > 1 ? ' + ' + ((c.detail?.lines.length ?? 1) - 1) + ' more' : '')} />
              <DetailField label={c.draft ? 'Draft' : remaining(c) ? 'Due ' + c.due : 'Paid'} value={money(c.cents - c.credit)} />
              {c.paid > 0 && <DetailField label={last ? 'Last cash payment · ' + new Date(last.date).toLocaleDateString('en-US', { timeZone: COMMUNICATION_TIME_ZONE }) : 'Paid in cash'} value={money(last?.cents ?? c.paid)} />}
              {c.paid > 0 && remaining(c) > 0 && <DetailField label="Remaining" value={money(remaining(c))} />}
              {!expand && c.draft && data.canWrite && <Button disabled={busy} variant="secondary" onClick={() => save({ kind: 'issue', id: c.id }, 'Invoice issued.')}>Issue invoice</Button>}
            </div>
            {c.detail && <details><summary>Invoice details</summary><InvoicePreview detail={c.detail} total={c.cents} credit={c.credit} /></details>}
          </div>
        })}
      </DenseSectionPanel>}
    {!expand && tab === 'subscriptions' && <>
      {!!endedSubscriptions.length && <div style={row}><Button size="sm" variant="secondary" aria-expanded={showEnded} onClick={() => setShowEnded(current => !current)}>{showEnded ? 'Hide ended' : 'Show ended'}</Button></div>}
      {!subscriptions.length && <DenseSectionPanel title="Subscriptions">No current subscriptions in this contact view.</DenseSectionPanel>}
      {[...subscriptions, ...(showEnded ? endedSubscriptions : [])].map(s => <SubscriptionCard key={s.id}
        title={<LessonSummary part="identity" instrument={s.label} level={s.level} plan={s.plan_name || s.session_name} />}
        status={s.status === 'active' ? { key: 'active', label: 'Active' } : s.status === 'ended' ? { key: 'ended', label: 'Ended' } : undefined}
        detail={<div>
          <div>{s.name}</div>
          <LessonSummary part="details" format={s.service_type} duration={s.duration} plan={s.plan_name || s.session_name} />
          <div>{[s.lesson_day, s.lesson_time].filter(Boolean).join(' at ')}</div>
          {s.instructor && (s.instructor_person_id && onOpenPerson ? <ContactProfileLink name={s.instructor} onClick={() => { if (s.instructor_person_id) onOpenPerson(s.instructor_person_id) }} /> : <div>{s.instructor}</div>)}
        </div>} />)}
    </>}
    {!expand && tab === 'arrangements' && <DenseSectionPanel title="Billing arrangements">
      <ResponsiveDataTable rows={subscriptions} getRowKey={s => s.id} ariaLabel="Billing arrangements" minDesktopWidth={300}
        stickyHeader={false} emptyContent="No current subscriptions" columns={[
          { id: 'plan', header: 'Subscription', width: '1fr', render: s => s.label },
          { id: 'student', header: 'Student', width: '1fr', render: s => s.name },
          { id: 'name', header: 'Plan', width: '1fr', render: s => s.plan_name || '—' },
        ]} />
      <div style={{ color: colors.textSecondary }}>Payers and payment methods aren’t connected yet.</div>
    </DenseSectionPanel>}
    {!expand && tab === 'transactions' && <DenseSectionPanel title="Transactions" contentStyle={stack}>
      {data.unavailable ? missing : !transactions ? 'Payment history is unavailable.' : !transactions.length && 'No payments yet.'}
      {transactions?.map(t => <div key={t.id + t.charge} style={{ ...row, justifyContent: 'space-between' }}>
        <DetailField label={new Date(t.date).toLocaleDateString('en-US', { timeZone: COMMUNICATION_TIME_ZONE })} value={charges.find(c => c.id === t.charge)?.description || 'Invoice'} />
        <DetailField label="Cash applied" value={money(t.cents)} />
      </div>)}
    </DenseSectionPanel>}
  </div>
}

function InvoicePreview({ detail, total, credit }: { detail: InvoiceDetail; total: number; credit: number }) {
  return <div style={{ ...stack, overflowWrap: 'anywhere' }}>
    {detail.fields.map((f, i) => <DetailField key={i} label={f.label} value={f.value} />)}
    {detail.lines.map((l, i) => <div key={i} style={{ ...row, justifyContent: 'space-between' }}>
      <span>{l.description}</span><span>{Number.isFinite(l.rate) && Number.isFinite(l.quantity) ? l.quantity + ' × ' + money(l.rate) : '—'}</span>
    </div>)}
    {credit > 0 && <DetailField label="Credit" value={money(credit)} />}
    <DetailField label="Invoice total" value={Number.isFinite(total - credit) ? money(total - credit) : '—'} />
    {detail.message}
  </div>
}

function ChargeForm({ data, student, busy, cancel, submit }: {
  data: BillingAccount; student?: string; busy: boolean; cancel: () => void; submit: (charge: Charge) => void
}) {
  const [id] = useState(() => crypto.randomUUID())
  const [learner, setLearner] = useState(data.students.find(s => s.id === student)?.id || '')
  const blank = { description: '', quantity: '1', rate: '' }
  const [lines, setLines] = useState([blank])
  const [fields, setFields] = useState<InvoiceDetail['fields']>([])
  const [message, setMessage] = useState('')
  const [credit, setCredit] = useState('')
  const [due, setDue] = useState(today)
  const detail = { fields, message, lines: lines.map(l => ({ description: l.description.trim(), quantity: /^\d+$/.test(l.quantity) ? Number(l.quantity) : NaN, rate: cents(l.rate) })) }
  const total = detail.lines.reduce((sum, l) => sum + l.rate * l.quantity, 0)
  const charge = { id, student: learner || null, description: detail.lines[0].description, cents: total, credit: cents(credit || '0'), paid: 0, due, draft: false,
    ...(data.detailed ? { detail } : {}) }
  const valid = validCharge(charge) && validDetail(detail, total)
  const duplicate = valid && data.charges.some(c => c.student === charge.student && c.description.toLowerCase() === charge.description.toLowerCase() && c.cents === total)
  return <div style={stack}>
    <div style={{ ...stack, gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 390px), 1fr))', alignItems: 'start' }}>
      <DenseSectionPanel title="Invoice preview" contentStyle={stack}>
        <DetailField label="Bill to" value={data.name} />
        {learner && <DetailField label="Student" value={data.students.find(s => s.id === learner)?.name || ''} />}
        <DetailField label="Due date" value={due} />
        <InvoicePreview detail={detail} total={total} credit={charge.credit} />
      </DenseSectionPanel>
      <DenseSectionPanel title="Create invoice" contentStyle={stack}>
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
          <Input label="Message on invoice" disabled={busy} maxLength={1000} value={message} onChange={e => setMessage(e.target.value)} />
        </>}
        {duplicate && <div role="alert">A similar invoice exists. Only continue for a separate purchase.</div>}
      </DenseSectionPanel>
    </div>
    <div style={{ ...row, justifyContent: 'flex-end' }}>
      <Button variant="ghost" disabled={busy} onClick={cancel}>Cancel</Button>
      <Button variant="secondary" disabled={busy || !valid} onClick={() => submit({ ...charge, draft: true })}>Save draft</Button>
      <Button disabled={busy || !valid} onClick={() => submit(charge)}>Issue invoice</Button>
    </div>
  </div>
}

function Payment({ amount, name, busy, record, cancel }: {
  amount: number; name: string; busy: boolean; record: (id: string, payment: number) => void; cancel: () => void
}) {
  const [id] = useState(() => crypto.randomUUID())
  const [value, setValue] = useState((amount / 100).toFixed(2))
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
