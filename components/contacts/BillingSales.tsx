'use client'

import { useState } from 'react'
import { Button, FieldGrid, Input, Select, SlidePanelHeader, Tabs } from '@/components/ui'
import { ResponsiveDataTable } from '@/components/ui/DataGridTable'
import { paymentMethodLabel, billingPayers, saleDue, type BillingAccount, type Charge, type SaleOrder } from '@/lib/contact-billing'
import { COMMUNICATION_TIME_ZONE } from '@/lib/communication-time'
import { spacing } from '@/lib/tokens'
import { RecordPayment } from './RecordPayment'
import { money } from './BillingViews'
import type { ManagePayer } from './BillingPayers'

const row = { display: 'flex', alignItems: 'center', flexWrap: 'wrap' as const, gap: spacing.md }
const stack = { display: 'grid', gap: spacing.lg, minWidth: 0 }
const tabs = ['New sale', 'Orders', 'Products', 'Inventory'].map(key => ({ key, label: key }))
export function BillingSales({ data, student, busy, manage, back }: {
  data: BillingAccount; student: string; busy: boolean; manage: ManagePayer; back: () => void
}) {
  const [tab, setTab] = useState('New sale')
  const [buyer, setBuyer] = useState(student)
  const [guest, setGuest] = useState('')
  const [payer, setPayer] = useState('')
  const [quantities, setQuantities] = useState<Record<string, number>>({})
  const [orderId, setOrderId] = useState(() => crypto.randomUUID())
  const [paying, setPaying] = useState('')
  const [error, setError] = useState('')
  const products = data.products ?? []
  const orders = data.orders ?? []
  const people = billingPayers(data)
  const due = new Intl.DateTimeFormat('sv-SE', { timeZone: COMMUNICATION_TIME_ZONE }).format(new Date())
  const cart = products.map(p => {
    const included = !!buyer && p.includedFor === buyer && !orders.some(o => o.student === buyer && o.lines.some(l => l.product === p.id && l.included))
    const quantity = quantities[p.id] || 0
    return { ...p, quantity, included, amount: Math.max(0, quantity - Number(included)) * p.cents }
  })
  const total = cart.reduce((sum, p) => sum + p.amount, 0)
  const valid = !busy && (buyer ? !!payer || !total : !!guest.trim()) && cart.some(p => p.quantity) && cart.every(p => p.quantity <= p.stock)
  async function apply(action: Record<string, unknown>, done: () => void) {
    setError('')
    try { await manage(action); done() } catch (err) { setError(err instanceof Error ? err.message : 'Could not save order.') }
  }
  function checkout(pay: boolean) {
    void apply({ kind: 'sale', id: orderId, quantities: cart.map(p => p.quantity), guest, student: buyer || null, payerId: payer, due, expected: total }, () => {
      if (pay && total) setPaying(orderId)
      setOrderId(crypto.randomUUID()); setTab('Orders'); setQuantities({}); setGuest('')
    })
  }
  const current = orders.find(o => o.id === paying)
  const charge: Charge | undefined = current?.guest ? { id: current.id, description: current.customer, due, draft: false,
    student: null, cents: saleDue(data,current) ?? 0, credit: 0, paid: 0 } : data.charges.find(c => c.id === current?.invoice)
  function action(order: SaleOrder) {
    const amount = saleDue(data, order)
    if (amount === null) return 'Unavailable'
    if (amount > 0) return <Button size="sm" disabled={busy} onClick={() => { setPaying(order.id); setError('') }}>Take payment</Button>
    return order.collected ? 'Collected' : <Button size="sm" variant="secondary" disabled={busy} onClick={() => void apply({ kind: 'collect-order', orderId: order.id }, () => setError(''))}>Mark collected</Button>
  }
  return <>
    <SlidePanelHeader compact title="Sales" headingLevel="h1" backLabel="Billing" onBack={back} onClose={back} />
    <div style={{ overflowY: 'auto', minHeight: 0, padding: spacing.xl }}><div style={stack}>
      <Tabs scrollable items={tabs} ariaLabel="Sales sections" activeKey={tab} onChange={setTab} />
      {error && !paying && <div role="alert">{error}</div>}
      {tab === 'New sale' ? <>
        <FieldGrid>
          <Select label="Customer" value={buyer} onChange={e => { setBuyer(e.target.value); setPayer(''); setQuantities({}); setError('') }}>
            <option value="">Guest</option>{data.students.map(st => <option value={st.id} key={st.id}>{st.name}</option>)}
          </Select>
          {buyer ? <Select label="Bill to" value={payer} onChange={e => setPayer(e.target.value)}>
            <option value="">Choose payer</option>{people.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </Select> : <Input label="Guest name" value={guest} onChange={e => setGuest(e.target.value)} />}
        </FieldGrid>
        {orders.filter(o => buyer && o.student === buyer && !o.collected).map(o => <div style={row} key={o.id}>
          {o.lines.map(l => products.find(p => p.id === l.product)?.name).join(', ')} · {money(saleDue(data,o))} due {action(o)}
        </div>)}
        <ResponsiveDataTable ariaLabel="Sale items" rows={cart} minDesktopWidth={0} stickyHeader={false} getRowKey={p => p.id} emptyContent="No products" columns={[
          {id:'product', header:'Product', width:'1.6fr', render:p => <span>{p.name}<br /><small>{p.included ? `First copy included · ${money(p.cents)} extra` : money(p.cents)}</small></span>},
          {id:'quantity', header:'Qty', width:'1fr', render:p => <Select aria-label={`${p.name} quantity`} controlSize="compact" value={p.quantity} disabled={busy} onChange={e => setQuantities({ ...quantities, [p.id]: Number(e.target.value) })}>
            {Array.from({length:p.stock + 1}, (_, i) => <option key={i}>{i}</option>)}</Select>},
          {id:'amount', header:'Amount', width:'1fr', align:'right', render:p => money(p.amount)},
        ]} />
        <div style={{ ...row, justifyContent: 'flex-end' }}><strong>Total {money(total)}</strong>
          {buyer && total > 0 && <Button variant="secondary" disabled={!valid} onClick={() => checkout(false)}>Add to invoice</Button>}
          <Button disabled={!valid} onClick={() => checkout(true)}>{total ? 'Take payment' : 'Create order'}</Button></div>
      </> : tab === 'Orders' ? <ResponsiveDataTable ariaLabel="Orders" rows={orders} minDesktopWidth={560} stickyHeader={false} getRowKey={o => o.id} emptyContent="No orders" columns={[
        {id:'customer',header:'Customer',width:'1fr',render:o => o.customer},
        {id:'items',header:'Items',width:'1.5fr',render:o => o.lines.map(l => `${l.quantity} × ${products.find(p => p.id === l.product)?.name}${l.included ? ' (included)' : ''}`).join(', ')},
        {id:'balance',header:'Balance',width:'1fr',render:o => <span>{money(saleDue(data,o))}<br />{data.charges.find(c => c.id === o.invoice)?.reference ?? paymentMethodLabel(o.guestReceipt?.method ?? '')}</span>},
        {id:'action',header:'',width:'auto',render:action},
      ]} /> : <ResponsiveDataTable ariaLabel={tab} rows={products} minDesktopWidth={0} stickyHeader={false} getRowKey={p => p.id} emptyContent="No products" columns={[
        {id:'name',header:'Product',width:'2fr',render:p => p.name},
        {id:'value',header:tab === 'Products' ? 'Price' : 'In stock',width:'1fr',render:p => tab === 'Products' ? money(p.cents) : p.stock},
      ]} />}
      {current && charge && <RecordPayment data={data} locked guest={current.guest} manage={manage} charges={[charge]} selected={charge.id} student={current.student}
        studentName={() => current.customer} payers={current.guest ? [current.customer] : people.map(p => p.name)} busy={busy} error={error}
        close={() => { setPaying(''); setError('') }} submit={receipt => void apply(current.guest ? { ...receipt, kind: 'guest-payment', orderId: current.id } : receipt, () => setPaying(''))} />}
    </div></div>
  </>
}
