'use client'

import { useEffect, useState } from 'react'
import { Modal, ModalHeader, ModalBody, ModalFooter } from '@/components/ui/Modal'
import { Button, Input, Select } from '@/components/ui'
import { RadioOptionGroup } from '@/components/ui/RadioOptionGroup'
import { Tabs } from '@/components/ui/Tabs'
import { useIsMobile } from '@/lib/useMediaQuery'
import { FieldGrid } from '@/components/ui'
import { AddMethod, type ManagePayer } from './BillingPayers'
import { colors, radius, spacing, typography } from '@/lib/tokens'
import { billingPayers, paymentAssignment, type BillingAccount, cents, remaining, paymentMethodLabel, paymentMethods, paymentPreview, type ManualPayment, type Charge } from '@/lib/contact-billing'
import { money } from './BillingViews'
import { COMMUNICATION_TIME_ZONE } from '@/lib/communication-time'

const today = () => new Intl.DateTimeFormat('sv-SE', { timeZone: COMMUNICATION_TIME_ZONE }).format(new Date())
const pair = { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: spacing.md }
const small = { color: colors.textSecondary, fontSize: typography.sizeSm }
const line = '1px solid ' + colors.border

export type PaymentDraft = { id: string; target: string; value: string; discount?: string; method: ManualPayment['method']; payer: string; other: string; date: string; reference: string }
type Props = {
  chargeCard?: (payment: { id: string; invoice: string; payerId: string; methodId: string; cents: number; discount?: number; expected: number }) => void
  drafts?: { manual?: PaymentDraft }
  data: BillingAccount
  manage?: ManagePayer
  embedded?: boolean
  locked?: boolean
  guest?: boolean
  selected: string
  charges: Charge[]
  student: string | null
  payers: string[]
  studentName: (id: string | null) => string
  close: () => void
  submit: (payment: ManualPayment, message: string) => void
  busy: boolean
  error: string
}

export function RecordPayment({ selected, charges, student, payers, data, manage, embedded, locked, guest, studentName, close, submit, chargeCard, busy, error, drafts }: Props) {
  const openOnly = data.canOpenBillingForms === true && !data.canWrite
  const discounts = openOnly || !!chargeCard
  const mobile = useIsMobile(560)
  const resume = drafts?.manual && drafts.manual.target === selected ? drafts.manual : undefined
  const [id] = useState(() => resume?.id || crypto.randomUUID())
  const [target, setTarget] = useState(resume?.target ?? selected)
  const [value, setValue] = useState(() => resume?.value ?? (paymentPreview(charges, selected, 0).expected / 100).toFixed(2))
  const [discount, setDiscount] = useState(chargeCard ? resume?.discount ?? '' : '')
  const [method, choose] = useState<ManualPayment['method']>(resume?.method ?? 'Cash')
  const [payer, setPayer] = useState(resume?.payer ?? (data.receiptPayers ? '' : payers[0] ?? ''))
  const [other, setOther] = useState(resume?.other ?? '')
  const [date, setDate] = useState(() => resume?.date ?? today())
  const [reference, setReference] = useState(resume?.reference ?? '')
  useEffect(() => { if (drafts) drafts.manual = { id, target, value, discount, method, payer, other, date, reference } }, [drafts, id, target, value, discount, method, payer, other, date, reference])
  const [channel, setChannel] = useState((manage || openOnly) && !guest ? 'Card on file' : 'Other')
  const [choice, setChoice] = useState<{ payerId: string; methodId?: string }>()
  const [adding, setAdding] = useState(false)
  const [delivery, setDelivery] = useState('Email')
  const [destination, setDestination] = useState<string>()
  const manual = channel === 'Other'
  const amount = cents(value)
  const all = paymentPreview(charges, null, 0)
  const { due, allocations, expected: balance } = paymentPreview(charges, target, amount)
  const invoice = due.length === 1 ? due[0] : undefined
  const deduction = discounts && invoice ? cents(discount || '0') : 0
  const expected = balance - deduction
  const assignment = paymentAssignment(data, due)
  const onCard = channel === 'Card on file'
  const cardAction = onCard && !guest && manage ? chargeCard : undefined
  const people = billingPayers(data)
  const canChooseCardPayer = openOnly || !!cardAction
  const defaultPayer = onCard ? invoice?.payerId ?? assignment.payerId : assignment.payerId
  const payerId = !onCard || canChooseCardPayer ? choice?.payerId ?? defaultPayer : defaultPayer
  const person = people.find(p => p.id === payerId)
  const cards = data.paymentMethods?.filter(m => !m.status && m.payerId === person?.id) ?? []
  const selectedCard = cards.find(c => c.id === (choice ?? assignment).methodId)
  const eligible = invoice && selectedCard && selectedCard.payerId === person?.id
  const channelOptions = guest ? ['In person', 'Payment link', 'Other'] : ['Card on file', 'In person', 'Payment link', 'Other']
  const cancel = () => { if (!busy) close() }
  const valid = amount > 0 && amount <= expected && (!guest || amount === expected)
  const verified = data.receiptPayers?.find(item => item.id === payer)
  const receivedFrom = data.receiptPayers ? verified?.name.trim() ?? '' : (payer || other).trim()
  const confirm = () => data.canWrite && submit({
    kind: 'record', id, student, invoice: deduction ? invoice?.id ?? null : target || null, ...(deduction ? { discount: deduction } : {}), cents: amount, expected, method, date,
    payer: receivedFrom, ...(verified ? { payerId: verified.id } : {}), reference, allocations: allocations.filter(a => a.cents > 0),
  }, money(amount) + ' recorded · ' + paymentMethodLabel(method) + ' · ' + receivedFrom)

  const content = <>
    <ModalHeader title="Take payment" onBack={embedded ? cancel : undefined} backLabel="Invoice" onClose={cancel} />
    <ModalBody style={{ display: 'grid', gridAutoRows: 'max-content', gridTemplateColumns: 'minmax(0, 1fr)', alignContent: 'start', gap: spacing.lg, fontVariantNumeric: 'tabular-nums' }}>
      {(manage || openOnly) && <Tabs ariaLabel="Payment channel" compact style={mobile ? { display: 'grid', gridTemplateColumns: `repeat(${guest ? 1 : 2}, minmax(0, 1fr))` } : undefined} variant="prominent" activeKey={channel}
        items={channelOptions.map(key => ({ key, label: key }))} onChange={next => { if (!busy) { setChannel(next) } }} />}
      <Select label="Apply to" disabled={busy || locked} value={target} onChange={event => {
        const invoice = event.target.value
        setChoice(undefined); setDestination(undefined)
        setDiscount(''); setAdding(false)
        setTarget(invoice)
        setValue((paymentPreview(charges, invoice, 0).expected / 100).toFixed(2))
      }}>
        <option value="">{student ? studentName(student) : 'Outstanding balance'} · {money(all.expected)}</option>
        {all.due.map(c => <option key={c.id} value={c.id}>#{c.reference || c.id.split('-')[0]} · {studentName(c.student)} · {money(remaining(c))}</option>)}
      </Select>
      <Input label={manual ? 'Amount received ($)' : 'Amount ($)'} disabled={busy} inputMode="decimal" value={value} onFocus={e => e.target.select()}
        onChange={e => { setValue(e.target.value) }} error={value && !valid ? (guest ? 'Enter ' : 'Enter up to ') + money(expected) : undefined} />
      {discounts && <Input label="Discount ($)" inputMode="decimal" disabled={busy || !invoice} value={discount}
        error={discount && (!Number.isSafeInteger(deduction) || expected <= 0) ? `Enter less than ${money(balance)}` : undefined}
        onChange={e => {
          const next = cents(e.target.value || '0')
          if (amount === expected || amount === balance || !Number.isFinite(expected) || expected <= 0) {
            setValue(((next < balance ? balance - next : balance) / 100).toFixed(2))
          }
          setDiscount(e.target.value)
        }} />}
      {onCard && (assignment.mixed || (canChooseCardPayer && !invoice)) ? <div role="status">Choose one invoice to use its assigned card.</div> : !manual && !guest && <>
        <Select label="Payer" disabled={busy || !people.length || (onCard && !canChooseCardPayer)} value={person?.id ?? ''} onChange={e => {
          setChoice({ payerId: e.target.value }); setDestination(undefined); setAdding(false)
        }}>
          <option value="">{onCard && !people.length ? 'Unavailable' : 'Choose payer'}</option>
          {people.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
        </Select>
        {onCard && <>
          <Select label="Card" disabled={openOnly || !person || busy} value={selectedCard?.id ?? ''} onChange={e => { if (person) setChoice({ payerId: person.id, methodId: e.target.value }) }}>
            <option value="">Choose card</option>{cards.map(c => <option key={c.id} value={c.id}>{c.label}{c.id === assignment.methodId ? ' · Assigned' : ''}</option>)}
          </Select>
          {person && <div><Button variant="secondary" size="sm" onClick={() => setAdding(true)}>Add payment method</Button></div>}
          {person && adding && (openOnly || manage) && <AddMethod payer={person} manage={manage} busy={busy} close={() => setAdding(false)} saved={methodId => {
            setChoice({ payerId: person.id, methodId }); setAdding(false)
          }} />}
        </>}
      </>}
      {channel === 'In person' && <Select label="Device" disabled><option>No terminal connected</option></Select>}
      {channel === 'Payment link' && <>
        <Select label="Send by" value={delivery} onChange={e => { setDelivery(e.target.value); setDestination(undefined) }}><option>Email</option><option>SMS</option></Select>
        <Input label={delivery === 'Email' ? 'Recipient email' : 'Recipient phone'} value={destination ?? (delivery === 'Email' ? person?.email : person?.phone) ?? ''} onChange={e => setDestination(e.target.value)} />
      </>}
      {manual && <>
      <RadioOptionGroup label="Payment method" layout="stacked" value={method}
        options={paymentMethods.map(id => ({ id, label: paymentMethodLabel(id) }))}
        onChange={next => {
          const selectedMethod = paymentMethods.find(item => item === next)
          if (!busy && selectedMethod && selectedMethod !== method) { choose(selectedMethod); setReference('') }
        }} />
      {discounts && method === 'Bank transfer' && <FieldGrid>
        <Input label="Routing number" readOnly value={openOnly ? '' : '••••• 0000'} />
        <Input label="Account number" readOnly value={openOnly ? '' : '•••••• 0000'} />
      </FieldGrid>}
      <Input label="Date received" disabled={busy} type="date" min="2000-01-01" max={today()} value={date} onChange={e => setDate(e.target.value)} />
      {data.receiptPayers ? <Select label="Received from" disabled={busy} value={verified?.id ?? ''} onChange={e => setPayer(e.target.value)}>
        <option value="">{data.receiptPayers.length ? 'Choose payer' : 'No verified payers'}</option>
        {data.receiptPayers.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
      </Select> : !!payers.length && <Select label="Received from" disabled={busy} value={payer} onChange={e => setPayer(e.target.value)}>
        {payers.map(name => <option key={name}>{name}</option>)}<option value="">Someone else</option>
      </Select>}
      {!data.receiptPayers && !payer && <Input label="Payer name" disabled={busy} value={other} onChange={e => setOther(e.target.value)} maxLength={120} />}
      {method !== 'Cash' && <Input label={method === 'Cheque' ? 'Check number (optional)' : 'Transfer reference (optional)'}
        disabled={busy} value={reference} onChange={e => setReference(e.target.value)} maxLength={100} />}
      </>}
      <div style={{ background: colors.surfaceMuted, borderRadius: radius.lg, padding: spacing.lg, fontSize: typography.sizeBase }}>
        <div style={{ ...pair, ...small, marginBottom: spacing.sm }}><span>{target ? 'Invoice' : 'Oldest due first'}</span><span>Applied</span></div>
        {due.map((c,i) => <div key={c.id} style={{ ...pair, marginBottom: spacing.md }}>
          <div style={{ overflowWrap: 'anywhere' }}>{c.description}<div style={small}>#{c.reference || c.id.split('-')[0]} · {studentName(c.student)}</div></div>
          <span>{money(valid ? allocations[i].cents : 0)}</span>
        </div>)}
        <div aria-live="polite" style={{ ...pair, borderTop: line, paddingTop: spacing.md, fontWeight: typography.weightSemibold }}>
          {target ? 'Invoice balance after payment' : 'Balance after payment'}<span>{valid ? money(expected - amount) : '—'}</span>
        </div>
      </div>
      {manual && <div style={small}>Only record money you’ve already received.</div>}
      {error && <div role="alert" style={{ color: colors.error }}>{error}</div>}
    </ModalBody>
    <ModalFooter>
      <Button variant="ghost" disabled={busy} onClick={close}>Cancel</Button>
      {manual ? <Button disabled={!data.canWrite || busy || !valid || !receivedFrom || !date || date < '2000-01-01' || date > today()} onClick={confirm}>
        {busy ? 'Recording…' : 'Record payment'}
      </Button> : cardAction ? <Button disabled={busy || !eligible || !valid} onClick={() => {
        if (!busy && valid && eligible && invoice && person && selectedCard) {
          cardAction({ id, invoice: invoice.id, payerId: person.id, methodId: selectedCard.id, cents: amount, expected: balance, ...(deduction ? { discount: deduction } : {}) })
        }
      }}>Charge {money(amount)}</Button> : <Button disabled>{channel === 'Payment link' ? 'Send payment link' : `${channel === 'In person' ? 'Collect' : 'Charge'} ${money(amount)}`}</Button>}
    </ModalFooter>
  </>
  return embedded ? content : <Modal isOpen onClose={cancel} size="lg" layout="fixed" ariaLabel="Take payment">{content}</Modal>
}
