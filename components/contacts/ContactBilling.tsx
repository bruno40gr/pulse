'use client'

import { LoadingSkeleton } from '@/components/ui/LoadingSkeleton'
import { useEffect, useRef, useState } from 'react'
import { Button, DenseSectionPanel, DetailField, FieldGrid, Input, Select } from '@/components/ui'
import { Maximize2 } from 'lucide-react'
import { cents, remaining, totals, validCharge, type BillingAccount, type Charge } from '@/lib/contact-billing'
import { COMMUNICATION_TIME_ZONE } from '@/lib/communication-time'
import { colors, spacing } from '@/lib/tokens'

const today = () => new Intl.DateTimeFormat('sv-SE', { timeZone: COMMUNICATION_TIME_ZONE }).format(new Date())
const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 0 })
const money = (amount: number) => usd.format(amount / 100)
const stack = { display: 'grid', minWidth: 0, gap: spacing.lg }
const row = { display: 'flex', alignItems: 'center', flexWrap: 'wrap' as const, gap: spacing.md }
const columns = { display: 'grid', gridAutoFlow: 'column', gridAutoColumns: 'minmax(0,1fr)', gap: spacing.sm }

type Props = { tenant: string; account: string; student?: string; expand?: () => void; recent?: boolean }

export function ContactBilling(props: Props) {
  return <AccountBilling key={[props.tenant, props.account, props.student].join('/')} {...props} />
}

function AccountBilling({ tenant, account, student, expand, recent }: Props) {
  const url = '/api/contacts/billing?' + new URLSearchParams({ tenant, account })
  const [data, setData] = useState<BillingAccount>()
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [retry, setRetry] = useState(0)
  const [mode, setMode] = useState<'summary' | 'add' | 'pay'>('summary')
  const [filter, setFilter] = useState('')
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
  if (!data) return <DenseSectionPanel title="Billing"><div role="alert">{error}</div>
    {error !== 'Billing access required.' && <Button variant="secondary" onClick={() => { setError(''); setRetry(retry + 1) }}>Retry</Button>}
  </DenseSectionPanel>

  const charges = data.charges.filter(c => !filter || c.student === filter)
  const { outstanding, overdue } = totals(charges, today())
  const change = (next: typeof mode) => { setError(''); setNotice(''); setMode(next) }
  const studentName = (id: string | null) => data.students.find(s => s.id === id)?.name || (id ? 'Former student' : data.name)
  const actions = expand
    ? <Button variant="secondary" size="sm" onClick={expand}><Maximize2 size={16} aria-hidden="true" />View billing</Button>
    : data.canWrite && <div style={row}>
        {outstanding > 0 && <Button disabled={busy} onClick={() => change('pay')}>Pay now</Button>}
        <Button disabled={busy} variant={outstanding ? 'secondary' : 'primary'} onClick={() => change('add')}>Add charge</Button>
      </div>
  const title = mode === 'add' ? 'Add charge' : mode === 'pay' ? 'Pay now' : 'Billing'
  return <div style={stack}>
    <DenseSectionPanel contentStyle={stack} title={title} actions={mode === 'summary' && actions}>
      {notice && <div role="status">{notice}</div>}
      {error && <div role="alert" style={{ color: colors.error }}>{error}</div>}
      {mode === 'add' ? <ChargeForm data={data} student={filter || student} busy={busy} cancel={() => change('summary')}
        submit={charge => save({ ...charge, kind: 'create' }, charge.draft ? 'Draft saved.' : 'Invoice issued for ' + money(remaining(charge)) + '.')} />
        : mode === 'pay' ? <Payment amount={outstanding} busy={busy} name={filter ? studentName(filter) : data.name}
          record={(id, payment) => save({ id, kind: 'cash', student: filter || null, cents: payment, expected: outstanding }, money(payment) + ' cash payment recorded.')} cancel={() => change('summary')} />
        : <>
          {!expand && data.students.length > 1 && <Select label="Student" wrapperStyle={{ width: 'fit-content', maxWidth: '100%' }} value={filter} onChange={event => { setFilter(event.target.value); setNotice(''); setError('') }}>
            <option value="">All students</option>
            {data.students.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
          </Select>}
          <div style={columns}>
            <DetailField label="Outstanding" value={money(outstanding)} />
            <DetailField label="Overdue" value={money(overdue)} />
            <DetailField label="Next invoice" value="—" />
          </div>
          {expand && data.canWrite && outstanding > 0 &&
            <Button disabled={busy} onClick={() => change('pay')}>Pay now</Button>}
        </>}
    </DenseSectionPanel>
    {(!expand || recent) && mode === 'summary' && <>
      {!expand && !filter && data.students.length > 0 && <DenseSectionPanel contentStyle={stack} title="Balance by student">
        {data.students.map(s => <div key={s.id} style={{ ...row, justifyContent: 'space-between' }}>
          <span>{s.name}</span>
          {money(totals(charges.filter(c => c.student === s.id), today()).outstanding)}
        </div>)}
      </DenseSectionPanel>}
      <DenseSectionPanel contentStyle={stack} title={recent ? 'Recent invoices' : 'Invoices'}>
        {!charges.length && <div>No invoices yet.</div>}
        {(recent ? charges.slice(0, 3) : charges).map(c => <div key={c.id} style={{ ...row, justifyContent: 'space-between', overflowWrap: 'anywhere' }}>
          <DetailField label={studentName(c.student)} value={c.description} />
          <DetailField label={c.draft ? 'Draft' : remaining(c) ? 'Due ' + c.due : 'Paid'} value={money(c.cents - c.credit)} />
          {c.paid > 0 && <DetailField label="Paid in cash" value={money(c.paid)} />}
          {c.paid > 0 && remaining(c) > 0 && <DetailField label="Remaining" value={money(remaining(c))} />}
          {!expand && c.draft && data.canWrite && <Button disabled={busy} variant="secondary" onClick={() => save({ kind: 'issue', id: c.id }, 'Invoice issued.')}>Issue invoice</Button>}
        </div>)}
      </DenseSectionPanel>
    </>}
  </div>
}

function ChargeForm({ data, student, busy, cancel, submit }: {
  data: BillingAccount; student?: string; busy: boolean; cancel: () => void; submit: (charge: Charge) => void
}) {
  const [id] = useState(() => crypto.randomUUID())
  const [learner, setLearner] = useState(data.students.find(s => s.id === student)?.id || '')
  const [description, setDescription] = useState('')
  const [amount, setAmount] = useState('')
  const [credit, setCredit] = useState('')
  const [due, setDue] = useState(today)
  const charge = { id, student: learner || null, description, cents: cents(amount), credit: cents(credit || '0'), paid: 0, due, draft: false }
  const valid = validCharge(charge)
  return <div style={stack}>
    <DetailField label="Bill to" value={data.name} />
    {data.students.length > 0 && <Select label="Student" disabled={busy} value={learner} onChange={e => setLearner(e.target.value)}>
      <option value="">Family account</option>{data.students.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
    </Select>}
    <Input label="Description" disabled={busy} maxLength={120} value={description} onChange={e => setDescription(e.target.value)} />
    <FieldGrid>
      <Input label="Charge ($)" inputMode="decimal" disabled={busy} value={amount} onChange={e => setAmount(e.target.value)} />
      <Input label="Credit ($)" inputMode="decimal" disabled={busy} value={credit} onChange={e => setCredit(e.target.value)} />
    </FieldGrid>
    <Input label="Due date" type="date" disabled={busy} value={due} onChange={e => setDue(e.target.value)} />
    <DetailField label="Invoice total" value={valid ? money(remaining(charge)) : '—'} />
    <div style={row}>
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
