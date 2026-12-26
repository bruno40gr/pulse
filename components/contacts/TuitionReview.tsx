import { useEffect, useState } from 'react'
import type { Charge } from '@/lib/contact-billing'
import { Button, DetailField, FieldGrid, Input, Select } from '@/components/ui'
import { Notice } from '@/components/ui/Notice'
import { addBillingDays, billingDate } from '@/lib/academy/academy-billing'
import { money } from './BillingViews'

type Offer = { service: string; plan: string; level: string; minutes: number; priceCents: number;
  cadence: string; basis: string; firstPeriod: string }
type Review = {
  effectiveFrom: string; currentRateCents: number; currentBasis: string; currentCadence: string
  serviceStart: string | null; serviceEndExclusive: string | null; issueDate: string | null
  firstGap: { start: string; last: string } | null
  missingTotals: number; incompleteCoverage: number; unlinkedInvoices: number
  periodReviewRequired: boolean; blockingInvoices: string[]
}

const displayDate = (day: string) => new Date(day + 'T12:00:00Z').toLocaleDateString('en-US', {
  month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC',
})

function historyWarnings(review: Review) {
  const { firstGap, missingTotals, incompleteCoverage, unlinkedInvoices } = review
  const warnings: string[] = []
  if (firstGap) warnings.push(`Missing billing dates from ${displayDate(firstGap.start)} through ${displayDate(firstGap.last)}.`)
  if (missingTotals) warnings.push(`Verify the total for ${missingTotals === 1 ? 'one period' : missingTotals + ' periods'}.`)
  if (incompleteCoverage) warnings.push(`Check invoice coverage for ${incompleteCoverage === 1 ? 'one period' : incompleteCoverage + ' periods'}.`)
  if (unlinkedInvoices) warnings.push(unlinkedInvoices === 1 ? 'One invoice has no linked service dates.' :
    `${unlinkedInvoices} invoices have no linked service dates.`)
  return warnings
}

export function TuitionReview({ catalogue, revision, offer, invoices, open }: {
  catalogue: string; revision: number; offer: Offer; invoices: Charge[]; open: (id: string) => void
}) {
  const [date, setDate] = useState('')
  const [result, setResult] = useState<{ date: string; review?: Review; message?: string }>()
  const valid = /^20\d{2}-/.test(date) && billingDate(date)
  const perLesson = offer.basis === 'Per scheduled lesson'
  const expectedUnit = perLesson ? 'scheduledLesson' : 'month'
  const params = new URLSearchParams(catalogue.split('?')[1])
  params.set('subscriptionRate', 'migration')
  const { service, plan, level, minutes } = offer
  for (const [key, value] of Object.entries({ service, plan, level, minutes, revision, effectiveFrom: date })) {
    params.set(key, String(value))
  }
  const url = catalogue.split('?')[0] + '?' + params
  useEffect(() => {
    if (!valid) return
    const cancel = new AbortController()
    const expected = new URLSearchParams(url.split('?')[1])
    async function load() {
      const response = await fetch(url, { cache: 'no-store', signal: cancel.signal })
      if (response.status === 409) {
        if (!cancel.signal.aborted) setResult({ date, message: 'School prices changed. Reopen this review for current prices.' })
        return
      }
      const body = await response.json()
      if (!response.ok || body.canWrite !== false || body.revision !== revision ||
        ['tenant','account','student','enrollment'].some(key => expected.get(key) !== body[key]) ||
        body.proposedRate?.amountCents !== offer.priceCents || body.proposedRate.unit !== expectedUnit ||
        body.proposedRate.basis !== offer.basis || body.proposedRate.cadence !== offer.cadence ||
        body.proposedRate.firstPeriod !== offer.firstPeriod ||
        body.migrationReview?.effectiveFrom !== date) throw Error()
      if (body.migrationReview.missingTerms === true) {
        if (!cancel.signal.aborted) setResult({ date, message: 'The original subscription terms are missing. Check the agreed price, start date and billing cycle.' })
        return
      }
      const review: Review = body.migrationReview
      const gap = review.firstGap
      const missingLast = gap && review.serviceStart === null && review.serviceEndExclusive === null && review.issueDate === null
      if ((gap !== null && (!gap || !billingDate(gap.start) || !billingDate(gap.last) || gap.start > gap.last || gap.last >= date)) ||
        [review.missingTotals, review.incompleteCoverage, review.unlinkedInvoices].some(n => !Number.isSafeInteger(n) || n < 0) ||
        !Number.isSafeInteger(review.currentRateCents) || review.currentRateCents < 0 ||
        !['Fixed amount','Per scheduled lesson'].includes(review.currentBasis) ||
        !['Monthly','Weekly','Every two weeks'].includes(review.currentCadence) ||
        (!missingLast && (!review.serviceStart || !review.serviceEndExclusive || !review.issueDate ||
          ![review.serviceStart,review.serviceEndExclusive,review.issueDate].every(billingDate) ||
          review.serviceStart >= date || review.serviceEndExclusive < date)) ||
        !Array.isArray(review.blockingInvoices) || typeof review.periodReviewRequired !== 'boolean') throw Error()
      if (!cancel.signal.aborted) setResult({ date, review })
    }
    load().catch(() => {
      if (!cancel.signal.aborted) setResult({ date, message: 'Could not verify billing dates for this change. Check the original subscription and invoices.' })
    })
    return () => cancel.abort()
  }, [url, date, offer.priceCents, offer.basis, offer.cadence, offer.firstPeriod, expectedUnit, revision, valid])
  const current = valid && result?.date === date ? result : undefined
  const review = current?.review
  const count = review?.blockingInvoices.length ?? 0
  const warnings = review ? historyWarnings(review) : []
  return <>
    <Input type="date" label="Effective date" value={date} onChange={event => { setResult(undefined); setDate(event.target.value) }} />
    <FieldGrid>
      <DetailField label="Current rate" value={review ? money(review.currentRateCents) + ' · ' +
        (review.currentBasis === 'Per scheduled lesson' ? 'Per lesson' : review.currentCadence) : '—'} />
      <DetailField label={perLesson ? 'New price per lesson' : 'New monthly price'} value={money(offer.priceCents)} />
    </FieldGrid>
    <div role="status">
      {!valid ? 'Choose a change date to check existing invoices.' : current?.message ? <Notice variant="warning">{current.message}</Notice>
        : !review ? 'Checking billing dates…' : count || review.periodReviewRequired || warnings.length ?
          <Notice variant="warning">
            {count > 0 ? <div>{count === 1 ? 'One invoice covers' : count + ' invoices cover'} service on or after {displayDate(date)}.</div>
              : review.periodReviewRequired && <div>A recorded billing period extends past the change date. Review the service dates first.</div>}
            {warnings.map(warning => <div key={warning}>{warning}</div>)}
          </Notice> : 'No overlap found in verified billing periods. This review makes no changes.'}
    </div>
    {review?.firstGap && review.unlinkedInvoices > 0 && invoices.length > 0 &&
      <InvoiceComparison key={url} url={url} revision={revision} gap={review.firstGap} invoices={invoices} open={open} />}
    {invoices.filter(invoice => review?.blockingInvoices.includes(invoice.id)).map(invoice =>
      <div key={invoice.id}><Button variant="secondary" size="sm" onClick={() => open(invoice.id)}>
        View invoice {invoice.reference || '#' + invoice.id.split('-')[0].toUpperCase()}
      </Button></div>)}
  </>
}

const reasons = {
  linked: 'This invoice already has service dates.',
  outsideGap: 'Start at the first missing day and stay within the gap. Reopen the review if the dates have changed.',
  issueDate: 'Check the issue date against the original invoice and its due date.',
  itemized: 'Per-lesson prices, credits and multiple items need a line-by-line review.',
  price: 'The invoice total differs from the original subscription rate.',
  cycle: 'The dates must cover one full billing cycle. Partial periods need a separate review.',
}

function InvoiceComparison({ url, revision, gap, invoices, open }: {
  url: string; revision: number; gap: { start: string; last: string }; invoices: Charge[]; open: (id: string) => void
}) {
  const [expanded, setExpanded] = useState(false)
  const [invoice, setInvoice] = useState('')
  const [start, setStart] = useState('')
  const [last, setLast] = useState('')
  const [issued, setIssued] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const bill = invoices.find(item => item.id === invoice)
  const ready = !!bill && [start,last,issued].every(billingDate) && start <= last
  async function compare() {
    if (!bill || !ready || busy) return
    setBusy(true)
    setMessage('')
    try {
      const params = new URLSearchParams({ invoice, serviceStart: start, serviceLast: last, issued })
      const response = await fetch(url + '&' + params, { cache: 'no-store' })
      if (response.status === 409) return setMessage('School prices changed. Reopen the review.')
      const body = await response.json()
      const check = body.preview
      if (!response.ok || body.canWrite !== false || body.revision !== revision || !check) throw Error()
      if (Object.hasOwn(reasons, check.status)) return setMessage(reasons[check.status as keyof typeof reasons])
      if (check.status !== 'preview' || check.invoice !== invoice || check.cents !== bill.cents ||
        check.start !== start || check.last !== last || check.issued !== issued ||
        start !== gap.start || last > gap.last || check.gapLast !== gap.last ||
        check.remainingStart !== (last === gap.last ? null : addBillingDays(last, 1))) throw Error()
      const remaining = check.remainingStart
        ? `Dates from ${displayDate(check.remainingStart)} through ${displayDate(gap.last)} would still need review.`
        : 'That would cover this gap.'
      setMessage(`The entered dates fit one cycle at ${money(bill.cents)}. ${remaining} Check that the original invoice lists this tuition, service period and issue date. Nothing was linked.`)
    } catch {
      setMessage('Could not confirm the comparison. Reopen the review to check the latest records.')
    } finally {
      setBusy(false)
    }
  }

  if (!expanded) return <div><Button type="button" variant="secondary" size="sm"
    onClick={() => setExpanded(true)}>Compare an invoice</Button></div>
  return <>
    <Select label="Original invoice" value={invoice} disabled={busy} onChange={event => {
      setInvoice(event.target.value); setStart(''); setLast(''); setIssued(''); setMessage('')
    }}>
      <option value="">Choose an invoice</option>
      {invoices.map(item => <option key={item.id} value={item.id}>
        {item.reference || '#' + item.id.split('-')[0].toUpperCase()} · {item.description} · {money(item.cents)}
      </option>)}
    </Select>
    {bill && <div><Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => open(bill.id)}>View original invoice</Button></div>}
    <FieldGrid columns={3}>
      <Input label="Issue date" type="date" value={issued} disabled={busy} onChange={event => { setIssued(event.target.value); setMessage('') }} />
      <Input label="First day of service" type="date" value={start} disabled={busy} onChange={event => { setStart(event.target.value); setMessage('') }} />
      <Input label="Last day of service" type="date" value={last} disabled={busy} onChange={event => { setLast(event.target.value); setMessage('') }} />
    </FieldGrid>
    <div>
      <Button type="button" variant="secondary" disabled={!ready || busy} onClick={compare}>{busy ? 'Comparing…' : 'Preview match'}</Button>
      <Button type="button" variant="ghost" disabled={busy} onClick={() => { setExpanded(false); setMessage('') }}>Close</Button>
    </div>
    <div role="status">{start && last && start > last ? 'The last day must follow or match the first day.' : message}</div>
  </>
}
