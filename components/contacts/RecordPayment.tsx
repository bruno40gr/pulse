'use client'

import { useState } from 'react'
import { Modal, ModalHeader, ModalBody, ModalFooter } from '@/components/ui/Modal'
import { Button, Input, Select } from '@/components/ui'
import { ButtonBase } from '@/components/ui/ButtonBase'
import { colors, radius, spacing, typography, interaction } from '@/lib/tokens'
import { cents, remaining, paymentMethods, paymentPreview, type ManualPayment, type Charge } from '@/lib/contact-billing'
import { money } from './BillingViews'
import { COMMUNICATION_TIME_ZONE } from '@/lib/communication-time'

const today = () => new Intl.DateTimeFormat('sv-SE', { timeZone: COMMUNICATION_TIME_ZONE }).format(new Date())
const pair = { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: spacing.md }
const small = { color: colors.textSecondary, fontSize: typography.sizeSm }
const line = '1px solid ' + colors.border

type Props = {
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

export function RecordPayment({ selected, charges, student, payers, studentName, close, submit, busy, error }: Props) {
  const [id] = useState(() => crypto.randomUUID())
  const [target, setTarget] = useState(selected)
  const [value, setValue] = useState(() => (paymentPreview(charges, selected, 0).expected / 100).toFixed(2))
  const [method, choose] = useState<ManualPayment['method']>('Cash')
  const [payer, setPayer] = useState(payers[0] || '')
  const [other, setOther] = useState('')
  const [date, setDate] = useState(today)
  const [reference, setReference] = useState('')
  const amount = cents(value)
  const all = paymentPreview(charges, null, 0)
  const { due, allocations, expected } = paymentPreview(charges, target, amount)
  const valid = amount > 0 && amount <= expected
  const receivedFrom = (payer || other).trim()
  const confirm = () => submit({
    kind: 'record', id, student, invoice: target || null, cents: amount, expected, method, date,
    payer: receivedFrom, reference, allocations: allocations.filter(a => a.cents > 0),
  }, money(amount) + ' recorded · ' + method + ' · ' + receivedFrom)

  return <Modal isOpen onClose={() => { if (!busy) close() }} size="md" layout="content" ariaLabel="Record payment" style={{ maxWidth: 510 }}>
    <ModalHeader title="Record payment" onClose={() => { if (!busy) close() }} />
    <ModalBody style={{ display: 'grid', gap: spacing.lg, fontVariantNumeric: 'tabular-nums' }}>
      <Select label="Apply to" disabled={busy} value={target} onChange={event => {
        const invoice = event.target.value
        setTarget(invoice)
        setValue((paymentPreview(charges, invoice, 0).expected / 100).toFixed(2))
      }}>
        <option value="">{student ? studentName(student) : 'Outstanding balance'} · {money(all.expected)}</option>
        {all.due.map(c => <option key={c.id} value={c.id}>#{c.id.split('-')[0]} · {studentName(c.student)} · {money(remaining(c))}</option>)}
      </Select>
      <div>
        <div style={{ ...typography.label, marginBottom: spacing.xs }}>Payment method</div>
        <div role="group" aria-label="Payment method" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1.55fr',
          padding: 3, gap: 2, border: line, borderRadius: radius.lg, background: colors.surfaceMuted }}>
          {paymentMethods.map(m => <ButtonBase key={m} type="button" disabled={busy} aria-pressed={m === method}
            onClick={() => { choose(m); setReference('') }} style={{ cursor: 'pointer', fontSize: typography.sizeBase,
              fontWeight: typography.weightMedium, borderRadius: radius.md, minHeight: 36,
              color: m === method ? interaction.selectedText : colors.textSecondary,
              background: m === method ? colors.surface : 'transparent', border: m === method ? line : '1px solid transparent' }}>{m}</ButtonBase>)}
        </div>
      </div>
      <div style={{ display: 'grid', gap: spacing.md, gridTemplateColumns: 'minmax(0,1fr) minmax(0,1.15fr)' }}>
        <Input label="Amount received ($)" disabled={busy} inputMode="decimal" value={value} onFocus={e => e.target.select()}
          onChange={e => setValue(e.target.value)} error={value && !valid ? 'Enter up to ' + money(expected) : undefined} />
        <Input label="Date received" disabled={busy} type="date" min="2000-01-01" max={today()} value={date} onChange={e => setDate(e.target.value)} />
      </div>
      {!!payers.length && <Select label="Received from" disabled={busy} value={payer} onChange={e => setPayer(e.target.value)}>
        {payers.map(name => <option key={name}>{name}</option>)}<option value="">Someone else</option>
      </Select>}
      {!payer && <Input label="Payer name" disabled={busy} value={other} onChange={e => setOther(e.target.value)} maxLength={120} />}
      {method !== 'Cash' && <Input label={method === 'Cheque' ? 'Cheque number (optional)' : 'Transfer reference (optional)'}
        disabled={busy} value={reference} onChange={e => setReference(e.target.value)} maxLength={100} />}
      <div style={{ background: colors.surfaceMuted, borderRadius: radius.lg, padding: spacing.lg, fontSize: typography.sizeBase }}>
        <div style={{ ...pair, ...small, marginBottom: spacing.sm }}><span>{target ? 'Invoice' : 'Oldest due first'}</span><span>Applied</span></div>
        {due.map((c,i) => <div key={c.id} style={{ ...pair, marginBottom: spacing.md }}>
          <div style={{ overflowWrap: 'anywhere' }}>{c.description}<div style={small}>#{c.id.split('-')[0]} · {studentName(c.student)}</div></div>
          <span>{money(valid ? allocations[i].cents : 0)}</span>
        </div>)}
        <div aria-live="polite" style={{ ...pair, borderTop: line, paddingTop: spacing.md, fontWeight: typography.weightSemibold }}>
          {target ? 'Invoice balance after payment' : 'Balance after payment'}<span>{valid ? money(expected - amount) : '—'}</span>
        </div>
      </div>
      <div style={small}>Only record money you’ve already received.</div>
      {error && <div role="alert" style={{ color: colors.error }}>{error}</div>}
    </ModalBody>
    <ModalFooter>
      <Button variant="ghost" disabled={busy} onClick={close}>Cancel</Button>
      <Button disabled={busy || !valid || !receivedFrom || !date || date < '2000-01-01' || date > today()} onClick={confirm}>
        {busy ? 'Recording…' : 'Record payment'}
      </Button>
    </ModalFooter>
  </Modal>
}
