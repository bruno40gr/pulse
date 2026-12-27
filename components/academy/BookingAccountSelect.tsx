'use client'

import { SearchSelect } from '@/components/ui/SearchSelect'

export type BillingDirectory = { tenant: string; accounts: { id: string; name: string; email?: string }[] }

export function BookingAccountSelect({ accounts, value, onChange, disabled }: {
  accounts: BillingDirectory['accounts']
  value: string
  onChange: (id: string) => void
  disabled?: boolean
}) {
  return <SearchSelect fieldLabel="Bill to" label="Search accounts" defaultOpen={false}
    value={value} disabled={disabled} onSelect={onChange}
    options={accounts.map(a => ({ value: a.id, label: [a.name, a.email].filter(Boolean).join(' · ') }))} />
}
