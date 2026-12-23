'use client'

import { Input } from '@/components/ui/Input'
import { FieldGrid } from '@/components/ui/FieldGrid'
import { SectionTitle } from '@/components/ui/SectionTitle'
import { spacing } from '@/lib/tokens'

type Entry = { locked?: boolean; disabled?: boolean; number: string; onName: (name: string) => void; onNumber: (number: string) => void }

/** Enrollment remains read-only. Billing can enter only the review's fixture numbers. */
export function EnrollmentCardPreview({ cardholder, entry }: { cardholder: string; entry?: Entry }) {
  const number = entry?.number ?? '4242424242424242'
  return <div aria-label="Credit card preview" style={{ display: 'grid', gap: spacing.lg }}>
    <FieldGrid>
      <Input label="Cardholder name" autoComplete="off" readOnly={!entry} required={!!entry} disabled={entry?.disabled}
        value={cardholder} maxLength={120} pattern="[^0-9]+" onChange={e => entry?.onName(e.target.value)} />
      <Input label="Card number" readOnly={!entry} required={!!entry} disabled={entry?.locked || entry?.disabled} autoComplete="off" inputMode="numeric"
        value={number.replace(/(\d{4})(?=\d)/g, '$1 ')} maxLength={19} minLength={19}
        onChange={e => entry?.onNumber(e.target.value.replace(/\D/g, ''))} />
      <Input label="Expiration" readOnly={!entry} required={!!entry} disabled={entry?.locked || entry?.disabled} autoComplete="off" inputMode="numeric"
        placeholder="MM/YY" defaultValue={entry?.locked ? '' : entry ? '12/30' : '12 / 30'} maxLength={5} pattern="(0[1-9]|1[0-2])/[0-9]{2}"
        onInput={e => {
          const input = e.currentTarget
          const digits = input.value.replace(/\D/g, '').slice(0, 4)
          input.value = digits.length > 2 ? digits.slice(0, 2) + '/' + digits.slice(2) : digits
          input.setCustomValidity(digits.length === 4 && new Date(2000 + Number(digits.slice(2)), Number(digits.slice(0, 2)), 1) <= new Date() ? 'Enter a future expiration date.' : '')
        }} />
      <Input label={entry ? 'Security code (CVV)' : 'Security code'} type={entry ? 'password' : 'text'} readOnly={!entry} required={!!entry}
        disabled={entry?.locked || entry?.disabled} autoComplete="off" inputMode="numeric" maxLength={3} pattern="[0-9]{3}" defaultValue={entry?.locked ? '' : '123'} />
    </FieldGrid>
    {entry && <>
      <SectionTitle as="h3" variant="card">Billing address</SectionTitle>
      <Input label="Street address" autoComplete="off" required disabled={entry.disabled} pattern=".*\S.*" />
      <Input label="Apartment, suite, etc. (optional)" autoComplete="off" disabled={entry.disabled} />
      <FieldGrid>
        <Input label="City" autoComplete="off" required disabled={entry.disabled} pattern=".*\S.*" />
        <Input label="State / Province" autoComplete="off" disabled={entry.disabled} />
        <Input label="ZIP / Postal code" autoComplete="off" required disabled={entry.disabled} pattern=".*\S.*" />
        <Input label="Country" autoComplete="off" required disabled={entry.disabled} defaultValue="United States" pattern=".*\S.*" />
      </FieldGrid>
    </>}
  </div>
}
