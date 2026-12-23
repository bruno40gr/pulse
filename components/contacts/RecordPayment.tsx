'use client'

import { useEffect, useState } from 'react'
import { Modal, ModalHeader, ModalBody, ModalFooter } from '@/components/ui/Modal'
import { Button, Input, Select } from '@/components/ui'
import { RadioOptionGroup } from '@/components/ui/RadioOptionGroup'
import { Tabs } from '@/components/ui/Tabs'
import { useIsMobile } from '@/lib/useMediaQuery'
import { Checkbox } from '@/components/ui/Checkbox'
import { AddMethod, type ManagePayer } from './BillingPayers'
import { colors, radius, spacing, typography } from '@/lib/tokens'
import { billingPayers, paymentAssignment, type BillingAccount, cents, remaining, paymentMethodLabel, paymentMethods, paymentPreview, type ManualPayment, type Charge } from '@/lib/contact-billing'
import { money } from './BillingViews'
import { COMMUNICATION_TIME_ZONE } from '@/lib/communication-time'

const today = () => new Intl.DateTimeFormat('sv-SE', { timeZone: COMMUNICATION_TIME_ZONE }).format(new Date())
const pair = { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: spacing.md }
const small = { color: colors.textSecondary, fontSize: typography.sizeSm }
const line = '1px solid ' + colors.border

export type PaymentDraft = { id: string; target: string; value: string; method: ManualPayment['method']; payer: string; other: string; date: string; reference: string }
type Props = {
  chargeCard?: (payment: { id: string; invoice: string; methodId: string; cents: number }) => void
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
  const mobile = useIsMobile(560)
  const resume = drafts?.manual && drafts.manual.target === selected ? drafts.manual : undefined
  const [id] = useState(() => resume?.id || crypto.randomUUID())
  const [target, setTarget] = useState(resume?.target ?? selected)
  const [value, setValue] = useState(() => resume?.value ?? (paymentPreview(charges, selected, 0).expected / 100).toFixed(2))
  const [method, choose] = useState<ManualPayment['method']>(resume?.method ?? 'Cash')
  const [payer, setPayer] = useState(resume?.payer ?? payers[0] ?? '')
  const [other, setOther] = useState(resume?.other ?? '')
  const [date, setDate] = useState(() => resume?.date ?? today())
  const [reference, setReference] = useState(resume?.reference ?? '')
  useEffect(() => { if (drafts) drafts.manual = { id, target, value, method, payer, other, date, reference } }, [drafts, id, target, value, method, payer, other, date, reference])
  const [channel, setChannel] = useState(manage && !guest ? 'Card on file' : 'Other')
  const [choice, setChoice] = useState<{ payerId: string; methodId?: string }>()
  const [adding, setAdding] = useState(false)
  const [delivery, setDelivery] = useState('Email')
  const [destination, setDestination] = useState<string>()
  const [authorized, setAuthorized] = useState(false)
  const manual = channel === 'Other'
  const amount = cents(value)
  const all = paymentPreview(charges, null, 0)
  const { due, allocations, expected } = paymentPreview(charges, target, amount)
  const assignment = paymentAssignment(data, due)
  const people = billingPayers(data)
  const person = people.find(p => p.id === (choice ?? assignment).payerId)
  const cards = data.paymentMethods?.filter(m => m.payerId === person?.id) ?? []
  const selectedCard = cards.find(c => c.id === (choice ?? assignment).methodId)
  const cardAction = channel === 'Card on file' && !guest && manage ? chargeCard : undefined
  const invoice = due.length === 1 ? due[0] : undefined
  const eligible = invoice && selectedCard && !selectedCard.status && selectedCard.payerId === invoice.payerId
  const channelOptions = guest ? ['In person', 'Payment link', 'Other'] : ['Card on file', 'In person', 'Payment link', 'Other']
  const cancel = () => { if (!busy) close() }
  const valid = amount > 0 && amount <= expected && (!guest || amount === expected)
  const receivedFrom = (payer || other).trim()
  const confirm = () => submit({
    kind: 'record', id, student, invoice: target || null, cents: amount, expected, method, date,
    payer: receivedFrom, reference, allocations: allocations.filter(a => a.cents > 0),
  }, money(amount) + ' recorded · ' + paymentMethodLabel(method) + ' · ' + receivedFrom)

  const content = <>
    <ModalHeader title="Take payment" onBack={embedded ? cancel : undefined} backLabel="Invoice" onClose={cancel} />
    <ModalBody style={{ display: 'grid', gridAutoRows: 'max-content', gridTemplateColumns: 'minmax(0, 1fr)', alignContent: 'start', gap: spacing.lg, fontVariantNumeric: 'tabular-nums' }}>
      {manage && <Tabs ariaLabel="Payment channel" compact style={mobile ? { display: 'grid', gridTemplateColumns: `repeat(${guest ? 1 : 2}, minmax(0, 1fr))` } : undefined} variant="prominent" activeKey={channel}
        items={channelOptions.map(key => ({ key, label: key }))} onChange={next => { if (!busy) { setChannel(next); setAuthorized(false) } }} />}
      <Select label="Apply to" disabled={busy || locked} value={target} onChange={event => {
        const invoice = event.target.value
        setChoice(undefined); setAuthorized(false); setDestination(undefined)
        setTarget(invoice)
        setValue((paymentPreview(charges, invoice, 0).expected / 100).toFixed(2))
      }}>
        <option value="">{student ? studentName(student) : 'Outstanding balance'} · {money(all.expected)}</option>
        {all.due.map(c => <option key={c.id} value={c.id}>#{c.reference || c.id.split('-')[0]} · {studentName(c.student)} · {money(remaining(c))}</option>)}
      </Select>
      <Input label={manual ? 'Amount received ($)' : 'Amount ($)'} disabled={busy} inputMode="decimal" value={value} onFocus={e => e.target.select()}
        onChange={e => { setValue(e.target.value); setAuthorized(false) }} error={value && !valid ? (guest ? 'Enter ' : 'Enter up to ') + money(expected) : undefined} />
      {!manual && !guest && <Select label="Payer" value={person?.id ?? ''} onChange={e => {
        setChoice({ payerId: e.target.value }); setAuthorized(false); setDestination(undefined)
      }}>
        <option value="">Choose payer</option>{people.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
      </Select>}
      {channel === 'Card on file' && (assignment.mixed ? <div role="status">Choose one invoice to use its assigned card.</div> : person && <>
        <Select label="Card" value={selectedCard?.id ?? ''} onChange={e => { setChoice({ payerId: person.id, methodId: e.target.value }); setAuthorized(false) }}>
          <option value="">Choose card</option>{cards.map(c => <option key={c.id} value={c.id}>{c.label}{c.id === assignment.methodId ? ' · Assigned' : ''}</option>)}
        </Select>
        <div><Button variant="secondary" size="sm" onClick={() => setAdding(true)}>Add payment method</Button></div>
        {selectedCard && <Checkbox label="Payer authorized this payment" checked={authorized} onChange={e => setAuthorized(e.target.checked)} />}
        {adding && manage && <AddMethod payer={person} manage={manage} busy={busy} close={() => setAdding(false)} saved={methodId => {
          setChoice({ payerId: person.id, methodId }); setAuthorized(false); setAdding(false)
        }} />}
      </>)}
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
      <Input label="Date received" disabled={busy} type="date" min="2000-01-01" max={today()} value={date} onChange={e => setDate(e.target.value)} />
      {!!payers.length && <Select label="Received from" disabled={busy} value={payer} onChange={e => setPayer(e.target.value)}>
        {payers.map(name => <option key={name}>{name}</option>)}<option value="">Someone else</option>
      </Select>}
      {!payer && <Input label="Payer name" disabled={busy} value={other} onChange={e => setOther(e.target.value)} maxLength={120} />}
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
      {cardAction ? !assignment.mixed && (!invoice || (selectedCard && !eligible)) && <div role="status" style={small}>
        {!invoice ? 'Choose one invoice.' : 'Choose a valid card belonging to the invoice payer.'}
      </div> : <div style={small}>{manual ? 'Only record money you’ve already received.' : channel === 'Payment link' ? 'Payment links unavailable' : 'Card collection unavailable'}</div>}
      {error && <div role="alert" style={{ color: colors.error }}>{error}</div>}
    </ModalBody>
    <ModalFooter>
      <Button variant="ghost" disabled={busy} onClick={close}>Cancel</Button>
      {manual ? <Button disabled={busy || !valid || !receivedFrom || !date || date < '2000-01-01' || date > today()} onClick={confirm}>
        {busy ? 'Recording…' : 'Record payment'}
      </Button> : cardAction ? <Button disabled={busy || !authorized || !eligible || !valid} onClick={() => {
        if (!busy && authorized && valid && eligible && invoice && selectedCard) {
          cardAction({ id, invoice: invoice.id, methodId: selectedCard.id, cents: amount })
        }
      }}>Charge {money(amount)}</Button> : <Button disabled>{channel === 'Payment link' ? 'Send payment link' : `${channel === 'In person' ? 'Collect' : 'Charge'} ${money(amount)}`}</Button>}
    </ModalFooter>
  </>
  return embedded ? content : <Modal isOpen onClose={cancel} size="lg" layout="fixed" ariaLabel="Take payment">{content}</Modal>
}
