'use client'

import { Select } from '@/components/ui'
import { SearchSelect } from '@/components/ui/SearchSelect'

type BillingContact = { id: string; name: string }
export type BillingDirectory = { tenant: string; accounts: (BillingContact & { email?: string; payers?: BillingContact[] })[] }
export type BillingSelection = { account: string; payer?: string }

export function BookingAccountSelect({ accounts, value, onChange, disabled }: {
  accounts: BillingDirectory['accounts']
  value: BillingSelection
  onChange: (selection: BillingSelection) => void
  disabled?: boolean
}) {
  const payers = accounts.find(a => a.id === value.account)?.payers ?? []
  return <>
    <SearchSelect fieldLabel="Bill to" label="Search accounts" defaultOpen={false}
      value={value.account} disabled={disabled} onSelect={account => {
        const options = accounts.find(a => a.id === account)?.payers ?? []
        onChange({ account, payer: options.length === 1 ? options[0].id : options.length ? '' : undefined })
      }}
      options={accounts.map(a => ({ value: a.id, label: [a.name, a.email].filter(Boolean).join(' · ') }))} />
    {payers.length === 1 && <div>Payer · {payers[0].name}</div>}
    {payers.length > 1 && <Select label="Payer" value={value.payer ?? ''} disabled={disabled}
      onChange={event => onChange({ account: value.account, payer: event.target.value })}>
      <option value="">Choose a payer</option>
      {payers.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
    </Select>}
  </>
}
