'use client'

import { useId, useState } from 'react'
import { Button, SectionTitle } from '@/components/ui'
import { Modal, ModalBody, ModalFooter, ModalHeader } from '@/components/ui/Modal'
import { ResponsiveDataTable } from '@/components/ui/DataGridTable'
import { OverflowMenu } from '@/components/ui/OverflowMenu'
import { billingPayers, type BillingAccount, type BillingPayer } from '@/lib/contact-billing'
import { spacing } from '@/lib/tokens'
import { ParticipantPicker } from './ParticipantPicker'
import { SampleCardForm } from './SampleCardForm'

export type ManagePayer = (action: Record<string, unknown>) => Promise<void>
type Props = { data: BillingAccount; manage?: ManagePayer; busy: boolean }
const message = (error: unknown) => error instanceof Error ? error.message : 'Could not save changes.'

export function AddMethod({ payer, manage, busy, close, saved }: Omit<Props, 'data'> & {
  payer: BillingPayer; close: () => void; saved: (id: string) => void
}) {
  const formId = useId()
  const [error, setError] = useState('')
  const cancel = () => { if (!busy) close() }
  return <Modal isOpen size="lg" layout="fixed" ariaLabel="Add payment method" onClose={cancel}>
    <ModalHeader title="Add payment method" onClose={cancel} />
    <ModalBody>
      <SampleCardForm locked={!manage} formId={formId} alternate name={payer.name} initialPayer={payer.id} payers={[payer]} busy={busy} onSave={async details => {
        if (!manage) return false
        const id = crypto.randomUUID()
        try {
          await manage({ payerId: details.payerId, preset: details.preset, cardholderName: details.cardholderName, kind: 'method', id, authorized: true })
          saved(id)
          return true
        } catch (err) { setError(message(err)); return false }
      }} />
      {error && <p role="alert">{error}</p>}
    </ModalBody>
    <ModalFooter><Button variant="ghost" disabled={busy} onClick={cancel}>Cancel</Button>
      <Button type="submit" form={formId} disabled={!manage || busy}>Add card</Button>
    </ModalFooter>
  </Modal>
}

export function BillingPayers({ data, manage, busy }: Props) {
  const [adding, setAdding] = useState(false)
  const [card, setCard] = useState<BillingPayer>()
  const [mode, setMode] = useState<'existing' | 'new'>('existing')
  const [selection, setSelection] = useState<string[]>([])
  const blank = { firstName: '', lastName: '', email: '', phone: '', birthday: '' }
  const [draft, setDraft] = useState(blank)
  const [error, setError] = useState('')
  const [removeError, setRemoveError] = useState('')
  const payers = billingPayers(data)
  const cancel = () => { if (!busy) { setAdding(false); setError(''); if (!manage) { setDraft(blank); setSelection([]); setMode('existing') } } }
  async function add() {
    if (!manage) return
    try {
      await manage(mode === 'existing' ? { kind: 'payer', id: selection[0] } : { kind: 'payer', id: crypto.randomUUID(), ...draft })
      setAdding(false); setDraft(blank); setSelection([]); setMode('existing'); setError('')
    } catch (err) { setError(message(err)) }
  }
  return <>
    <section style={{ display: 'grid', gap: spacing.lg, minWidth: 0 }}>
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: spacing.sm }}>
      <SectionTitle variant="card" as="h2">Payers and payment methods</SectionTitle>
      <Button size="sm" variant="secondary" onClick={() => setAdding(true)}>Add payer</Button>
    </div>
    <ResponsiveDataTable rows={payers} ariaLabel="Payers and payment methods" getRowKey={p => p.id} minDesktopWidth={500}
      stickyHeader={false} emptyContent={manage ? 'No payers' : 'Payers unavailable'} columns={[
        { id: 'name', header: 'Payer', width: '1fr', render: p => p.name },
        { id: 'cards', header: 'Payment methods', width: '1.5fr', render: p => {
          const cards = data.paymentMethods?.filter(m => m.payerId === p.id)
          return cards?.length ? <div>{cards.map(m => <div key={m.id}>{m.label}{m.status && ` · ${m.status}`}</div>)}</div> : cards ? 'No payment method' : 'Unavailable'
        } },
        { id: 'actions', header: '', width: '12rem', render: p => {
          const cards = data.paymentMethods?.filter(m => m.payerId === p.id) ?? []
          return <><Button size="sm" variant="secondary" onClick={() => setCard(p)}>Add payment method</Button>
            {manage && !!cards.length && <OverflowMenu label={`${p.name} payment methods`} items={cards.map(m => ({
              label: `Remove ${m.label}`, destructive: true, disabled: busy || data.arrangements?.some(a => a.methodId === m.id),
              onSelect: () => { setRemoveError(''); void manage({ kind: 'remove-method', id: m.id }).catch(err => setRemoveError(message(err))) },
            }))} />}</>
        } },
      ]} />
    </section>
    {removeError && <p role="alert">{removeError}</p>}
    {card && <AddMethod payer={card} manage={manage} busy={busy} close={() => setCard(undefined)} saved={() => setCard(undefined)} />}
    {adding && <Modal isOpen size="lg" layout="fixed" ariaLabel="Add payer" onClose={cancel}>
      <ModalHeader title="Add payer" onClose={cancel} />
      <ModalBody>
        <ParticipantPicker label="Payers" mode={mode} onModeChange={setMode} selectedIds={selection} onSelectionChange={setSelection}
          disabled={busy} draft={draft} onDraftChange={setDraft} options={(data.payerContacts ?? []).map(p => ({
            id: p.id, name: p.name, detail: p.email, searchText: [p.email, p.phone].join(' '), disabled: payers.some(item => item.id === p.id),
          }))} />
        {error && <p role="alert">{error}</p>}
      </ModalBody>
      <ModalFooter><Button variant="ghost" disabled={busy} onClick={cancel}>Cancel</Button>
        <Button disabled={!manage || busy || (mode === 'existing' ? !selection.length : !draft.firstName.trim() || !draft.lastName.trim())} onClick={add}>Add payer</Button>
      </ModalFooter>
    </Modal>}
  </>
}
