'use client'

import { useEffect, useState } from 'react'
import { Button, Input, Select } from '@/components/ui'
import { BookingAccountSelect, type BillingDirectory, type BillingSelection } from './BookingAccountSelect'
import { Notice } from '@/components/ui/Notice'
import { spacing, colors } from '@/lib/tokens'
import { orderPrice } from '@/lib/academy/service-order'
import type { SetupRecord } from '@/lib/school-setup-content'

const endpoint = '/api/academy/workspace'
const money = (amount: number) => (amount / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD' })
async function submit(command: Record<string, unknown>) {
  const response = await fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(command) })
  const result = await response.json()
  if (!response.ok || result.id !== command.id) throw new Error(result.error || 'Check the order before retrying.')
}

export function ServiceOrderForm({ service, teachers, busy, setBusy, close }: {
  service: SetupRecord; teachers: SetupRecord[]; busy: boolean; setBusy: (value: boolean) => void; close: () => void
}) {
  const [directory, setDirectory] = useState<BillingDirectory>()
  const [error, setError] = useState('')
  const [id] = useState(() => crypto.randomUUID())
  const [selection, setAccount] = useState<BillingSelection>({ account: '' })
  const { account, payer } = selection
  const [staff, setStaff] = useState('')
  const v = service.values
  const [units, setUnits] = useState(v.orderBasis === 'hour' ? '60' : '1')
  const quote = orderPrice(v, units)
  useEffect(() => {
    const controller = new AbortController()
    fetch(endpoint + '?bookingAccounts=1', { cache: 'no-store', signal: controller.signal })
      .then(async response => {
        const data = await response.json()
        if (!response.ok || !data.enabled) throw Error()
        if (!controller.signal.aborted) setDirectory(data)
      }).catch(() => { if (!controller.signal.aborted) setError('Service orders are unavailable for this account.') })
    return () => controller.abort()
  }, [])
  const selected = directory?.accounts.find(a => a.id === account)
  return <form id="service-order" style={{ display: 'grid', gap: spacing.lg }} onSubmit={async event => {
    event.preventDefault()
    if (busy || !directory) return
    if (payer === '') { setError('Choose a payer.'); return }
    if (!selected || !quote) { setError('Choose a billing account and check the amount.'); return }
    setBusy(true)
    try {
      await submit({ op: 'create', id, tenant: directory.tenant, service: service.id, account, payer, staff, ...quote })
      close()
    } catch (err) {
      setError(err instanceof SyntaxError ? 'Check Enrollments and bookings before retrying.' : (err as Error).message)
    } finally { setBusy(false) }
  }}>
    {directory && <BookingAccountSelect accounts={directory.accounts} value={selection} onChange={value => { setAccount(value); setError('') }} disabled={busy} />}
    <Select label="Assigned to (optional)" value={staff} disabled={busy} onChange={e => setStaff(e.target.value)}>
      <option value="">Unassigned</option>
      {teachers.filter(t => t.values.enabled !== 'No').map(t => <option key={t.id} value={t.id}>{t.values.name}</option>)}
    </Select>
    {v.orderBasis !== 'fixed' && <Input label={v.orderBasis === 'day' ? 'Days' : 'Minutes'} value={units} required disabled={busy}
      type="number" step="1" min="1" onChange={e => setUnits(e.target.value)} />}
    {quote && <div><strong>{money(quote.cents)}</strong> · {quote.timing === 'completion' ? 'Invoice on completion' : quote.timing === 'booking' ? 'Invoice at booking' : 'Invoice manually'}</div>}
    {error && <Notice variant="error">{error}</Notice>}
  </form>
}

type Order = { id: string; accounts: { name: string }; description: string; cents: number; staff_name: string | null
  payer_id: string | null; payer_revision: string | null; payers: { id: string; name: string }[]
  timing: string; completed_at: string | null; invoice_id: string | null; created_at: string }

export function ServiceOrders({ tenant }: { tenant: string }) {
  return <OrderList key={tenant} tenant={tenant} />
}

function OrderList({ tenant }: { tenant: string }) {
  const [orders, setOrders] = useState<Order[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [selection, setSelection] = useState<{ id: string; payer: string }>()
  const [revision, refresh] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    fetch(endpoint + '?orders=1', { cache: 'no-store', signal: controller.signal }).then(async response => {
      const data = await response.json()
      if (!response.ok || (data.enabled && data.tenant !== tenant)) throw Error()
      if (!controller.signal.aborted) {
        setOrders(data.enabled ? data.orders : [])
        setSelection(undefined)
      }
    }).catch(() => {
      if (!controller.signal.aborted) { setOrders([]); setError('Could not load service orders. Reload to try again.') }
    }).finally(() => { if (!controller.signal.aborted) setBusy(false) })
    return () => controller.abort()
  }, [revision, tenant])
  async function act(order: Order, op: 'complete' | 'issue' | 'reassign', payer?: string) {
    if (busy) return
    setBusy(true)
    setError('')
    try { await submit({ tenant, op, id: order.id, revision: order.payer_revision, payer }) }
    catch (err) { setError(err instanceof Error ? err.message : 'Could not confirm the change.') }
    finally { refresh(n => n + 1) }
  }
  if (!orders.length && !error) return null
  return <section aria-label="Service orders" style={{ marginBottom: spacing.xl }}>
    <h2>Service orders</h2>
    {error && <Notice variant="error">{error}</Notice>}
    {orders.map(order => {
      const payers = order.payers ?? []
      const current = payers.find(p => p.id === order.payer_id)
      const pending = selection?.id === order.id ? selection.payer : undefined
      const needsPayer = !order.invoice_id && !current && (!!order.payer_id || payers.length > 0)
      const disabled = busy || !!selection
      return <div key={order.id} style={{ display: 'flex', alignItems: 'center', gap: spacing.md, flexWrap: 'wrap', borderBottom: '1px solid ' + colors.border, paddingBlock: spacing.md }}>
        <div style={{ flex: '1 1 230px' }}><strong>{order.description} · {money(order.cents)}</strong>
          <div>{[order.accounts.name, order.staff_name, new Date(order.created_at).toLocaleDateString(), order.invoice_id ? 'Invoiced' : order.completed_at ? 'Completed' : ''].filter(Boolean).join(' · ')}</div>
        </div>
        {!order.invoice_id && (payers.length > 1 || needsPayer) && payers.length > 0 &&
          <Select label="Payer" value={pending ?? current?.id ?? ''} disabled={busy || (!!selection && !pending)}
            onChange={event => {
              const payer = event.target.value
              setSelection(payer && payer !== current?.id ? { id: order.id, payer } : undefined)
            }}>
            {!current && <option value="">Choose a payer</option>}
            {payers.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </Select>}
        {!order.invoice_id && current && payers.length === 1 && <span>Payer · {current.name}</span>}
        {needsPayer && !payers.length && <span>No verified payer available</span>}
        {pending ? <>
          <Button disabled={busy} variant="secondary" onClick={() => setSelection(undefined)}>Cancel</Button>
          <Button disabled={busy} onClick={() => act(order, 'reassign', pending)}>Save payer</Button>
        </> : <>
          {!order.completed_at && <Button disabled={disabled || (needsPayer && order.timing === 'completion')} variant="secondary" onClick={() => act(order,'complete')}>{order.timing === 'completion' ? 'Complete and issue invoice' : 'Mark complete'}</Button>}
          {!order.invoice_id && order.timing === 'manual' && <Button disabled={disabled || needsPayer} onClick={() => act(order,'issue')}>Issue invoice</Button>}
        </>}
      </div>
    })}
  </section>
}
