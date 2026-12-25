'use client'

import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/Button'
import { DenseSectionPanel } from '@/components/ui/DenseSectionPanel'
import { Input } from '@/components/ui/Input'
import { Notice } from '@/components/ui/Notice'
import { colors, spacing, typography } from '@/lib/tokens'

type Credit = {
  credit: string; student: string; subject: string; teacher: string; minutes: number
  missed: string; expires: string | null; booking: string | null; scheduled: string | null
  timezone: string; location: string; room: string
}
type Scope = { tenant: string; onChanged?: () => void } & (
  { view: 'self' } | { view: 'staff'; enrollment: string } | { view: 'staff'; account: string; student?: string }
)
type Review = { outcome: 'booked' | 'available' | 'expired' | 'forfeited'; start: string; timezone: string }
const outcome = {
  booked: 'This lesson uses one makeup credit. No extra tuition.',
  available: 'The credit will be available again.',
  expired: 'The credit has expired. It cannot be reused.',
  forfeited: 'You’ll lose this credit under the school’s cancellation policy.',
}
const muted = { ...typography.bodySmall, color: colors.textSecondary }
const stack = { display: 'grid', gap: spacing.md, minWidth: 0 }
const local = (wall: string) => new Intl.DateTimeFormat('en-US', {
  timeZone: 'UTC', dateStyle: 'medium', timeStyle: 'short',
}).format(new Date(wall.slice(0, 16) + ':00Z'))
const zoneName = (timeZone: string) => new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'longGeneric' })
  .formatToParts().find(part => part.type === 'timeZoneName')?.value ?? timeZone.replaceAll('_', ' ')
const timeAt = (instant: string, timeZone: string) => new Intl.DateTimeFormat('en-US', {
  timeZone, dateStyle: 'medium', timeStyle: 'short',
}).format(new Date(instant))

async function send(tenant: string, body: object, signal?: AbortSignal) {
  const response = await fetch('/api/academy/operational-calendar/makeups?tenant=' + encodeURIComponent(tenant), {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, cache: 'no-store', body: JSON.stringify(body), signal,
  })
  const data = await response.json().catch(() => null)
  if (!response.ok || !data) throw new Error(data?.error || 'Could not verify this booking. Refresh Makeups.')
  return data
}

export function PrivateMakeups(props: Scope) {
  const { tenant, onChanged, ...scope } = props
  const query = JSON.stringify(scope)
  return <List key={tenant + query} tenant={tenant} query={query} onChanged={onChanged} />
}

function List({ tenant, query, onChanged }: { tenant: string; query: string; onChanged?: () => void }) {
  const [version, setVersion] = useState(0)
  const [credits, setCredits] = useState<Credit[] | null>(null)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const refresh = () => { setError(''); setCredits(null); setVersion(v => v + 1) }
  useEffect(() => {
    const controller = new AbortController()
    send(tenant, { ...JSON.parse(query), action: 'list' }, controller.signal)
      .then(data => {
        if (!Array.isArray(data.credits)) throw new Error()
        if (!controller.signal.aborted) setCredits(data.credits)
      }).catch(() => { if (!controller.signal.aborted) setError('Could not load makeups for this account.') })
    return () => controller.abort()
  }, [query, tenant, version])
  return <div style={stack}>
    {message && <Notice variant="success" onDismiss={() => setMessage('')}>{message}</Notice>}
    {error ? <Notice variant="error">{error} <Button variant="secondary" size="sm" onClick={refresh}>Retry</Button></Notice>
      : !credits ? <span role="status">Loading makeups…</span>
      : !credits.length ? <span style={muted}>No available or upcoming private makeups.</span>
      : credits.map(item => <CreditRow key={item.credit} item={item} tenant={tenant} view={JSON.parse(query).view}
          onRefresh={refresh} onSaved={text => { setMessage(text); refresh(); onChanged?.() }} />)}
  </div>
}

function CreditRow({ item, tenant, view, onSaved, onRefresh }: {
  item: Credit; tenant: string; view: string; onSaved: (message: string) => void; onRefresh: () => void
}) {
  const [start, setStart] = useState('')
  const [editing, setEditing] = useState(false)
  const [review, setReview] = useState<Review | null>(null)
  const [requestId, setRequestId] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const cancelling = !!item.booking
  const zone = zoneName(item.timezone)
  const place = [item.location, item.room].filter(Boolean).join(' · ')
  async function submit() {
    if (busy) return
    setError(''); setBusy(true)
    try {
      const result = await send(tenant, {
        view, action: review ? 'confirm' : 'preview', credit: item.credit, requestId,
        ...(cancelling ? { cancel: item.booking } : { start }), ...(review ? { review } : {}),
      })
      if (review) {
        if (!result.occurrence || result.outcome !== review.outcome) throw new Error()
        const saved = {
          booked: 'Makeup booked for ' + timeAt(review.start, review.timezone) + ' · ' + zoneName(review.timezone),
          available: 'Makeup cancelled. The credit is available again.',
          expired: 'Makeup cancelled. The credit has expired.',
          forfeited: 'Makeup cancelled. The credit was forfeited.',
        }
        onSaved(saved[review.outcome])
      } else {
        if (!Object.hasOwn(outcome, result.outcome) || result.request !== requestId || result.credit !== item.credit) throw new Error()
        setReview(result)
      }
    } catch (cause) {
      setError(cause instanceof Error && cause.message && !(cause instanceof TypeError) ? cause.message : 'Could not verify the booking. Refresh Makeups before trying again.')
    } finally { setBusy(false) }
  }
  return <DenseSectionPanel title={[item.student, item.subject].filter(Boolean).join(' · ')}
    actions={!editing && <Button variant="secondary" size="sm" onClick={() => {
      setRequestId(crypto.randomUUID()); setEditing(true); setError(''); setReview(null)
    }}>{cancelling ? 'Cancel makeup' : 'Book makeup'}</Button>}>
    <div style={stack}>
      <div>{item.scheduled ? local(item.scheduled) + ' · ' + zone : 'Missed ' + local(item.missed)}
        <div style={muted}>{item.teacher} · {item.minutes} min{place && ' · ' + place}</div>
        {!cancelling && item.expires && <div style={muted}>Use before {timeAt(item.expires, item.timezone)}</div>}
      </div>
      {editing && <form style={stack} onSubmit={event => { event.preventDefault(); void submit() }}>
        {!review && !cancelling && <Input label={'Lesson date and time · ' + zone} type="datetime-local"
          required disabled={busy} value={start} onChange={event => { setStart(event.target.value); setError('') }} />}
        {review && <div>{!cancelling && <strong>{timeAt(review.start, review.timezone)} · {zoneName(review.timezone)}</strong>}
          <div>{outcome[review.outcome]}</div></div>}
        {error && <Notice variant="error">{error} <Button type="button" variant="secondary" size="sm" onClick={onRefresh}>Refresh makeups</Button></Notice>}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: spacing.md }}>
          <Button type="submit" disabled={busy || (!cancelling && !start)} variant={review && cancelling ? 'destructive' : 'primary'}>
            {busy ? 'Checking…' : review ? cancelling ? 'Confirm cancellation' : 'Confirm booking' : cancelling ? 'Check cancellation policy' : 'Check availability'}
          </Button>
          <Button type="button" variant="ghost" disabled={busy} onClick={() => { if (review && !cancelling) setReview(null); else setEditing(false); setError('') }}>
            {review && !cancelling ? 'Change time' : cancelling ? 'Keep booking' : 'Cancel'}
          </Button>
        </div>
      </form>}
    </div>
  </DenseSectionPanel>
}
