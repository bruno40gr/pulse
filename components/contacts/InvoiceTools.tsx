'use client'

import { useState } from 'react'
import { Button, FieldGrid, Input } from '@/components/ui'
import { Modal, ModalHeader, ModalBody, ModalFooter } from '@/components/ui/Modal'
import { invoiceTextPdf } from '@/lib/academy/academy-invoice-document'
import { invoiceAmount, invoiceRecipient, invoiceStudents, remaining, type BillingAccount, type Charge } from '@/lib/contact-billing'
import { OverflowMenu } from '@/components/ui/OverflowMenu'
import type { ManagePayer } from './BillingPayers'

const currency = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })
const money = (amount: number | null) => amount === null ? 'Unavailable' : currency.format(amount / 100)

export function InvoiceTools({ invoice, data, status, busy, manage, addField }: {
  addField?: () => void
  invoice: Charge; data: BillingAccount; status: string; busy: boolean; manage: ManagePayer
}) {
  const [fields, setFields] = useState<number>()
  const [notice, setNotice] = useState('')
  const reference = invoice.reference || invoice.id.split('-')[0].toUpperCase()
  function documentFile() {
    const detail = invoice.detail
    const names = invoiceStudents(data, invoice)
    const contents = [data.schoolName || '', `Invoice ${reference}`, `Status: ${status}`,
      ...(invoice.source && invoice.description !== reference ? [invoice.description] : []),
      `Bill to: ${invoiceRecipient(data, invoice)}`,
      ...(names ? [`Student: ${names}`] : []),
      `Issued: ${invoice.issuedOn || 'Unavailable'}    Due: ${invoice.due}`,
      ...(detail?.fields.map(f => `${f.label}: ${f.value}`) ?? []), '',
      ...(detail?.lines.map(l => `${l.description}   ${l.quantity} x ${money(l.rate)}   ${money(l.quantity*l.rate)}`)
        ?? [invoice.source ? 'Line items unavailable' : invoice.description]), '',
      ...(invoice.discount ? [`Discount: ${money(invoice.discount)}`] : []),
      ...(invoice.credit ? [`Credit: ${money(invoice.credit)}`] : []),
      `Invoice total: ${money(invoiceAmount(invoice))}`,
      `Paid: ${money(invoice.paid)}`, `Balance due: ${money(remaining(invoice))}`, detail?.message || '']
    return new File([invoiceTextPdf(contents)], `Invoice-${reference.replace(/[^a-zA-Z0-9-]/g, '_')}.pdf`, { type: 'application/pdf' })
  }
  function download() {
    const file = documentFile()
    const link = document.createElement('a')
    link.href = URL.createObjectURL(file); link.download = file.name
    link.click(); setTimeout(() => URL.revokeObjectURL(link.href), 30000)
  }
  async function printInvoice() {
    const source = document.getElementById(`invoice-${invoice.id}`)
    if (!source) return
    const frame = document.createElement('iframe')
    frame.title = 'Print invoice'
    frame.style.cssText = 'position:fixed;width:0;height:0;border:0'
    document.body.append(frame)
    const page = frame.contentDocument
    const view = frame.contentWindow
    if (!page || !view) { frame.remove(); setNotice('Printing unavailable.'); return }
    const copy = source.cloneNode(true) as HTMLElement
    copy.querySelectorAll('button, [role="alert"], [role="status"], [role="menu"]').forEach(node => node.remove())
    page.title = `Invoice ${reference}`
    const style = page.createElement('style')
    style.textContent = `body { font: 11pt sans-serif; overflow-wrap:anywhere } article { display:grid; gap:18pt }
      article > div, article > div > div, article > div > strong { display:flex; justify-content:space-between; flex-wrap:wrap; gap:8pt }
      article > div > div, article > div > strong { display:block } small { display:block } table { width:100%;border-collapse:collapse }
      th,td { text-align:right; padding-block:6pt; border-bottom:1px solid } th:first-child,td:first-child { text-align:left }
      tr, img { break-inside:avoid } article > div > strong > span { margin-left:10pt }`
    page.head.append(style); page.body.append(copy)
    await Promise.all(Array.from(page.images, image => image.decode().catch(() => undefined)))
    view.addEventListener('afterprint', () => frame.remove(), { once: true })
    view.print()
    setTimeout(() => frame.remove(), 60000)
  }
  async function share() {
    const payload = { files: [documentFile()], title: `Invoice ${reference}` }
    setNotice('')
    try {
      if (navigator.share && navigator.canShare?.(payload)) await navigator.share(payload)
      else setNotice('Sharing unavailable. Download the PDF to attach it.')
    } catch (err) {
      if (!(err instanceof DOMException && err.name === 'AbortError')) setNotice('Could not share invoice.')
    }
  }
  return <>
    <OverflowMenu label="Invoice actions" items={[
      ...(data.canWrite && data.canAppendFields && !invoice.source && invoice.detail && invoice.detail.fields.length < 10
        ? [{ label: 'Add custom field', disabled: busy, onSelect: addField ?? (() => setFields(invoice.detail?.fields.length)) }] : []),
      { label: 'Download', onSelect: download },
      { label: 'Share', onSelect: () => void share() },
      { label: 'Print', onSelect: () => void printInvoice() },
    ]} />
    {notice && <p role="status">{notice}</p>}
    {fields !== undefined && <Modal isOpen layout="fixed" ariaLabel="Add custom field" onClose={() => { if (!busy) setFields(undefined) }}>
      <InvoiceFieldStep invoice={invoice} fields={fields} busy={busy} manage={manage} done={() => setFields(undefined)} />
    </Modal>}
  </>
}

export function InvoiceFieldStep({ invoice, fields, busy, manage, done, embedded }: {
  invoice: Charge; fields: number; busy: boolean; manage: ManagePayer; done: () => void; embedded?: boolean
}) {
  const [label, setLabel] = useState('')
  const [value, setValue] = useState('')
  const [error, setError] = useState('')
  function close() { if (!busy) done() }
  async function append() {
    try {
      await manage({ kind: 'append-field', id: invoice.id, expected: fields, label, value })
      setLabel(''); setValue(''); close()
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not save field.') }
  }
  return <>
      <ModalHeader title="Add custom field" onClose={close} onBack={embedded ? close : undefined} backLabel="Invoice" />
      <ModalBody><FieldGrid>
        <Input label="Label" value={label} maxLength={60} disabled={busy} onChange={e => setLabel(e.target.value)} />
        <Input label="Value" value={value} maxLength={200} disabled={busy} onChange={e => setValue(e.target.value)} />
      </FieldGrid>{error && <div role="alert">{error}</div>}</ModalBody>
      <ModalFooter><Button variant="ghost" disabled={busy} onClick={close}>Cancel</Button>
        <Button disabled={busy || !label.trim() || !value.trim()} onClick={append}>Save field</Button></ModalFooter>
  </>
}
