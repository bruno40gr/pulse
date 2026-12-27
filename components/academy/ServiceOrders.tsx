'use client'

import { useEffect, useState } from 'react'
import { Button, Input, Select } from '@/components/ui'
import { SearchSelect } from '@/components/ui/SearchSelect'
import { Notice } from '@/components/ui/Notice'
import { spacing, colors } from '@/lib/tokens'
import { orderPrice } from '@/lib/academy/service-order'
import type { SetupRecord } from '@/lib/school-setup-content'

const endpoint = '/api/academy/workspace'
const money = (amount: number) => (amount / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD' })
type Directory = { tenant: string; accounts: { id: string; name: string; email?: string }[] }
async function submit(command: Record<string, unknown>) {
  const response = await fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(command) })
  const result = await response.json()
  if (!response.ok || result.id !== command.id) throw new Error(result.error || 'Check the order before retrying.')
}

export function ServiceOrderForm({ service, teachers, busy, setBusy, close }: {
  service: SetupRecord; teachers: SetupRecord[]; busy: boolean; setBusy: (value: boolean) => void; close: () => void
}) {
  const [directory, setDirectory] = useState<Directory>()
  const [error, setError] = useState('')
  const [id] = useState(() => crypto.randomUUID())
  const [account, setAccount] = useState('')
  const [search, setSearch] = useState(false)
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
    if (!selected || !quote) { setError('Choose a billing account and check the amount.'); return }
    setBusy(true)
    try {
      await submit({ op: 'create', id, tenant: directory.tenant, service: service.id, account, staff, ...quote })
      close()
    } catch (err) {
      setError(err instanceof SyntaxError ? 'Check Enrollments and bookings before retrying.' : (err as Error).message)
    } finally { setBusy(false) }
  }}>
    {directory && (search ? <SearchSelect fieldLabel="Bill to" label="Search accounts" options={directory.accounts.map(a => ({
      value: a.id, label: [a.name, a.email].filter(Boolean).join(' · '),
    }))} onSelect={value => { setAccount(value); setSearch(false) }} onClose={() => setSearch(false)} />
      : <Button type="button" variant="secondary" disabled={busy} onClick={() => setSearch(true)}>{selected ? 'Bill to ' + selected.name : 'Choose billing account'}</Button>)}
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
  timing: string; completed_at: string | null; invoice_id: string | null; created_at: string }

export function ServiceOrders({ tenant }: { tenant: string }) {
  const [orders, setOrders] = useState<Order[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [revision, refresh] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    fetch(endpoint + '?orders=1', { cache: 'no-store', signal: controller.signal }).then(async response => {
      const data = await response.json()
      if (!response.ok) throw Error()
      if (!controller.signal.aborted && data.enabled && data.tenant === tenant) setOrders(data.orders)
    }).catch(() => { if (!controller.signal.aborted) setError('Could not load service orders.') })
    return () => controller.abort()
  }, [revision, tenant])
  async function act(id: string, op: string) {
    if (busy) return
    setBusy(true)
    setError('')
    try { await submit({ tenant, op, id }); refresh(n => n + 1) }
    catch { setError('Could not confirm the change. Reload before retrying.') }
    finally { setBusy(false) }
  }
  if (!orders.length && !error) return null
  return <section aria-label="Service orders" style={{ marginBottom: spacing.xl }}>
    <h2>Service orders</h2>
    {error && <Notice variant="error">{error}</Notice>}
    {orders.map(order => <div key={order.id} style={{ display: 'flex', alignItems: 'center', gap: spacing.md, flexWrap: 'wrap', borderBottom: '1px solid ' + colors.border, paddingBlock: spacing.md }}>
      <div style={{ flex: '1 1 230px' }}><strong>{order.description} · {money(order.cents)}</strong>
        <div>{[order.accounts.name, order.staff_name, new Date(order.created_at).toLocaleDateString(), order.invoice_id ? 'Invoiced' : order.completed_at ? 'Completed' : ''].filter(Boolean).join(' · ')}</div>
      </div>
      {!order.completed_at && <Button disabled={busy} variant="secondary" onClick={() => act(order.id,'complete')}>{order.timing === 'completion' ? 'Complete and issue invoice' : 'Mark complete'}</Button>}
      {!order.invoice_id && order.timing === 'manual' && <Button disabled={busy} onClick={() => act(order.id,'issue')}>Issue invoice</Button>}
    </div>)}
  </section>
}
