'use client'

import { useState } from 'react'
import { Button, Select } from '@/components/ui'
import { Checkbox } from '@/components/ui/Checkbox'
import { EnrollmentCardPreview } from '@/components/enrollment/EnrollmentCardPreview'
import { spacing } from '@/lib/tokens'

type Card = { payerId: string; preset: 'visa' | 'mastercard'; cardholderName: string }
export function SampleCardForm({ payers, initialPayer, name, onSave, locked, busy, alternate, formId }: {
  payers: { id: string; name: string }[]; initialPayer: string; name: string; busy?: boolean; alternate?: boolean; formId?: string
  locked?: boolean
  onSave: (details: Card) => boolean | Promise<boolean>
}) {
  const visa = alternate ? '4111111111111111' : '4242424242424242'
  const mastercard = alternate ? '5555555555552222' : '5555555555554444'
  const [number, setNumber] = useState(visa)
  const [payerId, setPayerId] = useState(initialPayer)
  const [cardholderName, setCardholderName] = useState(name)
  const [authorized, setAuthorized] = useState(false)
  const [error, setError] = useState('')
  return <form id={formId} autoComplete="off" style={{ display: 'grid', gap: spacing.lg }} onSubmit={async event => {
    event.preventDefault()
    const form = event.currentTarget
    if (locked || busy || error || !authorized || !cardholderName.trim() || /\d/.test(cardholderName)) return
    if (number !== visa && number !== mastercard) { setError('Choose a valid test card number.'); return }
    // Only the fixture identifier crosses the form boundary. No raw payment or address fields.
    if (await onSave({ payerId, preset: number === visa ? 'visa' : 'mastercard', cardholderName: cardholderName.trim() })) {
      form.reset(); setAuthorized(false); setNumber(visa)
    }
  }}>
    {payers.length > 1 && <Select label="Save card for" value={payerId} disabled={busy} onChange={event => {
      setPayerId(event.target.value); setAuthorized(false)
    }}>{payers.map(payer => <option key={payer.id} value={payer.id}>{payer.name}</option>)}</Select>}
    <EnrollmentCardPreview cardholder={cardholderName} entry={{ number: locked ? '' : number, locked, disabled: busy,
      onName: value => { setCardholderName(value); setAuthorized(false) },
      onNumber: value => {
        setAuthorized(false)
        if (visa.startsWith(value) || mastercard.startsWith(value)) { setNumber(value); setError('') }
        else { setNumber(''); setError('Use a test card number only.') }
      },
    }} />
    {error && <p role="alert">{error}</p>}
    <Checkbox label="I am authorized to use this card" required checked={authorized} disabled={busy} onChange={event => setAuthorized(event.target.checked)} />
    {!formId && <div><Button type="submit" disabled={busy || !authorized || !!error || !cardholderName.trim()}>Add card</Button></div>}
  </form>
}
