import { useEffect, useState } from 'react'
import type { Charge } from '@/lib/contact-billing'
import { Button, DetailField, FieldGrid, Input } from '@/components/ui'
import { Notice } from '@/components/ui/Notice'
import { billingDate } from '@/lib/academy/academy-billing'
import { money } from './BillingViews'

type Offer = { service: string; plan: string; level: string; minutes: number; priceCents: number }
type Review = {
  effectiveFrom: string; currentRateCents: number; currentBasis: string; currentCadence: string
  serviceStart: string; serviceEndExclusive: string; issueDate: string
  periodReviewRequired: boolean; blockingInvoices: string[]
}

const displayDate = (day: string) => new Date(day + 'T12:00:00Z').toLocaleDateString('en-US', {
  month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC',
})

export function TuitionReview({ catalogue, revision, offer, invoices, open }: {
  catalogue: string; revision: number; offer: Offer; invoices: Charge[]; open: (id: string) => void
}) {
  const [date, setDate] = useState('')
  const [result, setResult] = useState<{ date: string; review?: Review; message?: string }>()
  const valid = /^20\d{2}-/.test(date) && billingDate(date)
  useEffect(() => {
    if (!valid) return
    const cancel = new AbortController()
    const params = new URLSearchParams(catalogue.split('?')[1])
    params.set('subscriptionRate', 'migration')
    const { service, plan, level, minutes } = offer
    for (const [key, value] of Object.entries({ service, plan, level, minutes, revision, effectiveFrom: date })) {
      params.set(key, String(value))
    }
    async function load() {
      const response = await fetch(catalogue.split('?')[0] + '?' + params, { cache: 'no-store', signal: cancel.signal })
      if (response.status === 409) {
        if (!cancel.signal.aborted) setResult({ date, message: 'School prices changed. Reopen this review for current prices.' })
        return
      }
      const body = await response.json()
      const review: Review = body.migrationReview
      if (!response.ok || body.canWrite !== false || body.revision !== revision ||
        ['tenant','account','student','enrollment'].some(key => params.get(key) !== body[key]) ||
        body.proposedRate?.amountCents !== offer.priceCents || body.proposedRate.unit !== 'month' ||
        review?.effectiveFrom !== date || !Number.isSafeInteger(review.currentRateCents) || review.currentRateCents < 0 ||
        !['Fixed amount','Per scheduled lesson'].includes(review.currentBasis) ||
        !['Monthly','Weekly','Every two weeks'].includes(review.currentCadence) ||
        ![review.serviceStart,review.serviceEndExclusive,review.issueDate].every(billingDate) ||
        review.serviceStart >= date || review.serviceEndExclusive < date ||
        !Array.isArray(review.blockingInvoices) || typeof review.periodReviewRequired !== 'boolean') throw Error()
      if (!cancel.signal.aborted) setResult({ date, review })
    }
    load().catch(() => {
      if (!cancel.signal.aborted) setResult({ date, message: 'Could not verify billing dates for this change. Check the original subscription and invoices.' })
    })
    return () => cancel.abort()
  }, [catalogue, date, offer, revision, valid])
  const current = valid && result?.date === date ? result : undefined
  const review = current?.review
  const count = review?.blockingInvoices.length ?? 0
  return <>
    <Input type="date" label="Effective date" value={date} onChange={event => { setResult(undefined); setDate(event.target.value) }} />
    <FieldGrid>
      <DetailField label="Current rate" value={review ? money(review.currentRateCents) + ' · ' +
        (review.currentBasis === 'Per scheduled lesson' ? 'Per lesson' : review.currentCadence) : '—'} />
      <DetailField label="New monthly price" value={money(offer.priceCents)} />
    </FieldGrid>
    <div role="status">
      {!valid ? 'Choose a change date to check existing invoices.' : current?.message ? <Notice variant="warning">{current.message}</Notice>
        : !review ? 'Checking billing dates…' : count ?
          <Notice variant="warning">{count === 1 ? 'One invoice covers' : count + ' invoices cover'} service on or after {displayDate(date)}. Review {count === 1 ? 'it' : 'them'} before changing the subscription.</Notice>
          : review.periodReviewRequired ? <Notice variant="warning">A recorded billing period extends past the change date. Review the service dates first.</Notice>
          : 'No overlap found in verified billing periods. This review makes no changes.'}
    </div>
    {invoices.filter(invoice => review?.blockingInvoices.includes(invoice.id)).map(invoice =>
      <div key={invoice.id}><Button variant="secondary" size="sm" onClick={() => open(invoice.id)}>
        View invoice {invoice.reference || '#' + invoice.id.split('-')[0].toUpperCase()}
      </Button></div>)}
  </>
}
