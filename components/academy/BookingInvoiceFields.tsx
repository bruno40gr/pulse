'use client'

import { useEffect, useState } from 'react'
import { FieldGrid, Input, Select } from '@/components/ui'
import { BookingAccountSelect, type BillingDirectory, type BillingSelection } from './BookingAccountSelect'
import { Notice } from '@/components/ui/Notice'
import { cents } from '@/lib/contact-billing'
import { bookingRates, type BookingInvoice } from '@/lib/academy/booking-invoice'
import type { CalendarBooking, BookingContext } from '@/lib/academy/academy-calendar-booking'

export function BookingInvoiceFields({ setup, booking, change }: {
  setup: BookingContext['setup']; booking: CalendarBooking; change: (value?: BookingInvoice) => void
}) {
  const [directory, setDirectory] = useState<BillingDirectory>()
  const [failed, setFailed] = useState(false)
  const [option, setOption] = useState('')
  const [selection, setAccount] = useState<BillingSelection>({ account: '' })
  const { account, payer } = selection
  const [amount, setAmount] = useState('')
  const [due, setDue] = useState(booking.date)
  const rates = bookingRates(setup, booking)
  const rate = rates.find(r => r.id === option)

  useEffect(() => {
    const controller = new AbortController()
    fetch('/api/academy/workspace?bookingAccounts=1', { cache: 'no-store', signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw Error()
        const data = await response.json()
        if (data.enabled && !controller.signal.aborted) setDirectory(data)
      }).catch(() => { if (!controller.signal.aborted) setFailed(true) })
    return () => controller.abort()
  }, [])

  useEffect(() => {
    change(option ? { tenant: directory?.tenant ?? '', booking: booking.id, account, payer, option, cents: cents(amount), due } : undefined)
    return () => change(undefined)
  }, [option, directory, booking.id, account, payer, amount, due, change])

  if (failed) return <Notice variant="error">Couldn’t load billing accounts.</Notice>
  if (!directory) return null
  if (!rates.length && booking.kind === 'service') return <Notice>No one-time rate matches this booking.</Notice>
  if (!rates.length) return booking.roomId ? <Notice>No service matches this room and duration. This booking won’t be invoiced.</Notice> : null
  return <>
    <Select label={booking.kind === 'service' ? 'Invoice' : 'Service'} value={option} onChange={e => {
      const next = rates.find(r => r.id === e.target.value)
      setOption(next?.id ?? '')
      setAmount(next?.cents ? (next.cents / 100).toFixed(2) : '')
    }}>
      <option value="">No invoice</option>
      {rates.map(r => <option key={r.id} value={r.id}>{booking.kind === 'service' && rates.length === 1 ? 'Issue invoice' : r.description}</option>)}
    </Select>
    {rate && <>
      <BookingAccountSelect accounts={directory.accounts} value={selection} onChange={setAccount} />
      <FieldGrid>
        <Input label="Rate ($)" inputMode="decimal" value={amount} readOnly={rate.cents !== null} onChange={e => setAmount(e.target.value)} />
        <Input label="Due date" type="date" value={due} onChange={e => setDue(e.target.value)} />
      </FieldGrid>
    </>}
  </>
}
