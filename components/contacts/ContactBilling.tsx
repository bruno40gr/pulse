'use client'

import { LoadingSkeleton } from '@/components/ui/LoadingSkeleton'
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { Button, DenseSectionPanel, DetailField, FieldGrid, Input, Select, SlidePanelHeader } from '@/components/ui'
import type { Contact } from '@/app/dashboard/contacts/page'
import { RecordPayment } from './RecordPayment'
import { BillingViews, InvoiceDocument, money } from './BillingViews'
import s from './Billing.module.css'
import { Tabs } from '@/components/ui/Tabs'
import { cents, remaining, totals, validCharge, validDetail, type InvoiceDetail, type BillingAccount, type Charge } from '@/lib/contact-billing'
import { COMMUNICATION_TIME_ZONE } from '@/lib/communication-time'
import { colors, spacing, interaction, typography } from '@/lib/tokens'

const today = () => new Intl.DateTimeFormat('sv-SE', { timeZone: COMMUNICATION_TIME_ZONE }).format(new Date())
const theme = {
  '--sheet': colors.surface, '--line': colors.border, '--quiet': colors.textSecondary, '--ground': colors.surfaceMuted,
  '--hover': colors.tableRowHover, '--picked': interaction.selectedSurface, '--accent': interaction.selectedText,
  '--gap': spacing.xl, '--base': typography.sizeBase, '--small': typography.sizeSm,
} as CSSProperties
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

type Props = { contactName?: string; back?: () => void; people?: Contact[]; tenant: string; account: string; student?: string; expand?: () => void; recent?: boolean }

export function ContactBilling(props: Props) {
  return <AccountBilling key={[props.tenant, props.account, props.student].join('/')} {...props} />
}

function AccountBilling({ tenant, account, student, expand, recent, contactName, back, people = [] }: Props) {
  const url = '/api/contacts/billing?' + new URLSearchParams({ tenant, account })
  const [data, setData] = useState<BillingAccount>()
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [retry, setRetry] = useState(0)
  const [mode, setMode] = useState<'summary' | 'add' | 'pay'>('summary')
  const [filter, setFilter] = useState('')
  const [tab, setTab] = useState('overview')
  const scroll = useRef<HTMLDivElement>(null)
  const [paymentTarget, setPaymentTarget] = useState<string | null>(null)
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
      setPaymentTarget(null)
      setMode('summary')
      setNotice(message)
    } catch {
      setError('Save could not be confirmed. Retry here or check billing before entering it again.')
    } finally {
      pending.current = false
      setBusy(false)
    }
  }

  const header = !expand && back && <SlidePanelHeader compact title={mode === 'add' ? 'Create invoice' : 'Billing'} subtitle={contactName}
    headingLevel="h1" onBack={mode === 'summary' ? back : () => { if (!busy) setMode('summary') }}
    backLabel={mode === 'summary' ? contactName : 'Billing'} onClose={back} />
  if (!data && !error) return <>{header}<LoadingSkeleton label="Loading billing" /></>
  if (!data && expand && !recent && error === 'Billing access required.') return null
  if (!data) return <>{header}<DenseSectionPanel title="Billing"><div role="alert">{error}</div>
    {error !== 'Billing access required.' && <Button variant="secondary" onClick={() => { setError(''); setRetry(retry + 1) }}>Retry</Button>}
  </DenseSectionPanel></>

  const students = data.unavailable ? people.map(p => ({ id: p.student_id ?? '', name: [p.first_name, p.last_name].join(' ').trim() })) : data.students
  const charges = (data.charges ?? []).filter(c => !filter || c.student === filter)
  const { outstanding, overdue } = totals(charges, today())
  const change = (next: typeof mode) => { setError(''); setNotice(''); setMode(next) }
  const studentName = (id: string | null) => students.find(s => s.id === id)?.name || (id ? 'Former student' : data.name)
  const subscriptions = students.filter(s => !filter || filter === s.id).flatMap(s =>
    (people.find(p => p.student_id === s.id)?.profile_enrollments ?? []).map(e => ({
      ...e, studentId: s.id, name: s.name, label: e.instrument || e.session_name || e.plan_name || 'Subscription',
    })))
  const record = (invoice = '') => {
    setError('')
    setNotice('')
    if (data.manualPayments) setPaymentTarget(invoice)
    else if (!invoice) change('pay')
  }
  const pay = data.canWrite && outstanding > 0 && <Button size="sm" variant="secondary" disabled={busy} onClick={() => record()}>Record payment</Button>
  const payerNames = [...new Set(people.flatMap(p => (p.account_holders ?? []).flatMap(h =>
    (!h.account_id || h.account_id === account) && h.name?.trim() ? [h.name.trim()] : [])))]
  const manage = <Button variant="secondary" size="sm" onClick={expand}>Manage billing</Button>
  const missing = <div role="status">Invoice and payment records aren’t connected yet.</div>
  const messages = <>
    {paymentTarget !== null && <RecordPayment selected={paymentTarget} student={filter || null} payers={payerNames}
      charges={charges} studentName={studentName} busy={busy} error={error} submit={save}
      close={() => { setPaymentTarget(null); setError('') }} />}
    {notice && <div role="status">{notice}</div>}
    {error && paymentTarget === null && <div role="alert" style={{ color: colors.error }}>{error}</div>}</>
  if (mode === 'add') return <>{header}<div className={s.scroll} style={theme}><div className={s.body}>{messages}
    <ChargeForm data={data} student={filter || student} busy={busy} cancel={() => change('summary')}
      submit={charge => save({ ...charge, kind: 'create' }, charge.draft ? 'Draft saved.' : 'Invoice issued for ' + money(remaining(charge)) + '.')} />
  </div></div></>
  if (mode === 'pay') return <>{header}<div style={{overflowY:'auto', padding: expand ? 0 : spacing.xl}}><DenseSectionPanel title="Record payment" style={{maxWidth:540,margin:'auto'}} contentStyle={stack}>{messages}
    <Payment amount={outstanding} busy={busy} name={filter ? studentName(filter) : data.name}
      record={(id, payment) => save({ id, kind: 'cash', student: filter || null, cents: payment, expected: outstanding }, money(payment) + ' cash payment recorded.')} cancel={() => change('summary')} />
  </DenseSectionPanel></div></>
  if (expand) return <div style={stack}>
    {messages}
    <DenseSectionPanel title="Account balance" actions={<div style={row}>{pay}{manage}</div>} headerAlignment="center" contentStyle={stack}>
      {data.unavailable ? missing : <>
        <div style={columns}>
          <DetailField label="Outstanding" value={money(outstanding)} />
          <DetailField label="Overdue" value={money(overdue)} />
          <DetailField label="Unpaid invoices" value={String(charges.filter(c => remaining(c) > 0).length)} />
        </div>
      </>}
    </DenseSectionPanel>
    {recent && !data.unavailable && <DenseSectionPanel title="Recent invoices" contentStyle={stack}>
      {!charges.length && 'No invoices yet'}
      {charges.slice(0,3).map(c => <div key={c.id} style={{...row,justifyContent:'space-between'}}>
        <DetailField label={studentName(c.student)} value={c.description} />
        <DetailField label={c.draft ? 'Draft' : remaining(c) ? 'Due ' + c.due : 'Paid'} value={money(c.cents-c.credit)} />
        {c.paid > 0 && <DetailField label="Paid" value={money(c.paid)} />}
        {c.paid > 0 && remaining(c) > 0 && <DetailField label="Remaining" value={money(remaining(c))} />}
      </div>)}
    </DenseSectionPanel>}
  </div>
  const go = (next: string) => {
    if (tab !== next) scroll.current?.scrollTo(0, 0)
    setTab(next)
    change('summary')
  }
  return <>{header}<div style={theme} className={s.root}>
    <div className={s.bar}>
      <Tabs scrollable ariaLabel="Billing sections" items={tabs} activeKey={tab} onChange={go}
        style={{ flex: 1, borderBottom: 'none', alignSelf: 'stretch' }} />
      {students.length > 1 && <Select aria-label="Student" controlSize="compact" fullWidth={false} value={filter}
        onChange={event => { setFilter(event.target.value); change('summary') }}>
        <option value="">All students</option>
        {students.map(st => <option key={st.id} value={st.id}>{st.name}</option>)}
      </Select>}
    </div>
    <div className={s.scroll} key={filter} ref={scroll}><div className={s.body}>
      {messages}
      <BillingViews data={data} charges={charges} students={students} subscriptions={subscriptions}
        filter={filter} tab={tab} today={today()} studentName={studentName} busy={busy} pay={pay} record={record}
        go={go} create={() => change('add')} issue={id => save({kind:'issue', id}, 'Invoice issued.')} />
    </div></div>
  </div></>
}

function ChargeForm({ data, student, busy, cancel, submit }: {
  data: BillingAccount; student?: string; busy: boolean; cancel: () => void; submit: (charge: Charge) => void
}) {
  const [id] = useState(() => crypto.randomUUID())
  const [preview, setPreview] = useState(false)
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
  return <div className={s.stack}>
    <div className={s.back}><Button variant="secondary" onClick={() => setPreview(!preview)}>{preview ? 'Edit invoice' : 'Preview invoice'}</Button></div>
    <div className={s.split} data-detail={preview}>
      <div className={s.reader}>
        <InvoiceDocument detail={detail} total={total} credit={charge.credit} due={due} billTo={data.name}
          student={data.students.find(st => st.id === learner)?.name} today={today()} />
      </div>
      <div className={s.list}><DenseSectionPanel title="Invoice details" contentStyle={stack}>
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
      </DenseSectionPanel></div>
    </div>
    <div className={s.footer}>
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
