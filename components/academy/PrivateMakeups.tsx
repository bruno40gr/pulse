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
const muted = { ...typography.bodySmall, color: colors.textSecondary }
const stack = { display: 'grid', gap: spacing.md, minWidth: 0 }
const local = (wall: string) => new Intl.DateTimeFormat('en-US', {
  timeZone: 'UTC', dateStyle: 'medium', timeStyle: 'short',
}).format(new Date(wall.slice(0, 16) + ':00Z'))
const zoneName = (timeZone: string) => new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'longGeneric' })
  .formatToParts().find(part => part.type === 'timeZoneName')?.value ?? timeZone.replaceAll('_', ' ')
const clock = (wall: string) => new Intl.DateTimeFormat('en-US', {
  timeZone: 'UTC', timeStyle: 'short',
}).format(new Date(wall.slice(0, 16) + ':00Z'))
const dayAt = (instant: string, timeZone: string) => new Intl.DateTimeFormat('sv-SE', {
  timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
}).format(new Date(instant))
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
    {error ? <Notice variant="error">{error} <Button variant="secondary" size="sm" onClick={refresh}>Retry</Button></Notice>
      : !credits ? <span role="status">Loading makeups…</span>
      : !credits.length ? <span style={muted}>No available or upcoming private makeups.</span>
      : credits.map(item => <CreditRow key={item.credit} item={item} tenant={tenant} view={JSON.parse(query).view}
          onRefresh={refresh} onSaved={() => { refresh(); onChanged?.() }} />)}
  </div>
}

function CreditRow({ item, tenant, view, onSaved, onRefresh }: {
  item: Credit; tenant: string; view: Scope['view']; onSaved: () => void; onRefresh: () => void
}) {
  const [day, setDay] = useState('')
  const [from, setFrom] = useState(item.missed.slice(11, 16))
  const [times, setTimes] = useState<string[] | null>(null)
  const [start, setStart] = useState('')
  const [editing, setEditing] = useState(false)
  const [review, setReview] = useState<Review | null>(null)
  const [requestId, setRequestId] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const cancelling = !!item.booking
  const student = item.student.trim() || 'The student'
  const self = view === 'self'
  const action = self
    ? cancelling ? 'Cancel your makeup' : 'Book a makeup'
    : cancelling ? `Cancel ${student}’s makeup` : `Book makeup for ${student}`
  const outcome = {
    booked: self ? 'You’ll use one makeup credit. No extra tuition.' : `${student} will use one makeup credit. No extra tuition.`,
    available: self ? 'You’ll get this makeup credit back.' : `${student} will get this makeup credit back.`,
    expired: self ? 'Your makeup credit has expired. You can’t reuse it.' : `${student}’s makeup credit has expired and can’t be reused.`,
    forfeited: self ? 'You’ll lose this makeup credit.' : `${student} will lose this makeup credit.`,
  }
  const zone = zoneName(item.timezone)
  const place = [item.location, item.room].filter(Boolean).join(' · ')
  const searching = !review && !cancelling
  function clearTimes() {
    setTimes(null)
    setError('')
  }
  async function submit(chosen?: string) {
    if (busy) return
    setError(''); setBusy(true)
    try {
      if (searching && !chosen) {
        clearTimes()
        const result = await send(tenant, { view, action: 'times', credit: item.credit, start: day + 'T' + from })
        if (!Array.isArray(result.times)) throw new Error()
        setTimes(result.times)
        return
      }
      if (chosen) setStart(chosen)
      const result = await send(tenant, {
        view, action: review ? 'confirm' : 'preview', credit: item.credit, requestId,
        ...(cancelling ? { cancel: item.booking } : { start: chosen ?? start }), ...(review ? { review } : {}),
      })
      if (review) {
        if (!result.occurrence || result.outcome !== review.outcome) throw new Error()
        onSaved()
      } else {
        if (!Object.hasOwn(outcome, result.outcome) || result.request !== requestId || result.credit !== item.credit) throw new Error()
        setReview(result)
      }
    } catch (cause) {
      if (chosen) setTimes(null)
      setError(cause instanceof Error && cause.message && !(cause instanceof TypeError) ? cause.message : 'Could not verify the booking. Refresh Makeups before trying again.')
    } finally { setBusy(false) }
  }
  return <DenseSectionPanel title={[item.student, item.subject].filter(Boolean).join(' · ')}
    actions={!editing && <Button variant="secondary" size="sm" style={{ whiteSpace: 'normal', overflowWrap: 'anywhere' }} onClick={() => {
      setRequestId(crypto.randomUUID()); setEditing(true); clearTimes(); setReview(null)
    }}>{action}</Button>}>
    <div style={stack}>
      <div>{item.scheduled ? local(item.scheduled) + ' · ' + zone : 'Missed ' + local(item.missed)}
        <div style={muted}>{item.teacher} · {item.minutes} min{place && ' · ' + place}</div>
        {!cancelling && item.expires && <div style={muted}>Use before {timeAt(item.expires, item.timezone)}</div>}
      </div>
      {editing && <form style={stack} onSubmit={event => { event.preventDefault(); void submit() }}>
        {searching && <>
          <div style={{ display: 'grid', gap: spacing.md, gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))' }}>
            <Input label="Lesson date" type="date" required disabled={busy} value={day}
              min={dayAt(new Date().toISOString(), item.timezone)}
              max={item.expires ? dayAt(item.expires, item.timezone) : undefined}
              onChange={event => { setDay(event.target.value); clearTimes() }} />
            <Input label={'From · ' + zone} type="time" required disabled={busy} value={from}
              onChange={event => { setFrom(event.target.value); clearTimes() }} />
          </div>
          <div style={muted} role="status">{times === null ? 'Check the next two hours in 15-minute steps.'
            : times.length ? 'Choose a time to review.' : 'No times available in this window. Try another date or time.'}</div>
          {!!times?.length && <div style={{ display: 'flex', flexWrap: 'wrap', gap: spacing.sm }}>
            {times.map(time => <Button key={time} type="button" variant="secondary" disabled={busy}
              onClick={() => void submit(time)}>{clock(time)}</Button>)}
          </div>}
        </>}
        {review && <div>{!cancelling && <strong>{timeAt(review.start, review.timezone)} · {zoneName(review.timezone)}</strong>}
          <div>{outcome[review.outcome]}</div></div>}
        {error && <Notice variant="error">{error} <Button type="button" variant="secondary" size="sm" onClick={onRefresh}>Refresh makeups</Button></Notice>}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: spacing.md }}>
          {(!searching || !times || busy) && <Button type="submit" disabled={busy || (searching && (!day || !from))} variant={review && cancelling ? 'destructive' : 'primary'}>
            {busy ? 'Checking…' : review ? cancelling ? 'Confirm cancellation' : 'Confirm booking' : cancelling ? 'Check cancellation policy' : 'Check availability'}
          </Button>}
          <Button type="button" variant="ghost" disabled={busy} onClick={() => { if (review && !cancelling) setReview(null); else setEditing(false); setError('') }}>
            {review && !cancelling ? 'Change time' : cancelling ? 'Keep booking' : 'Cancel'}
          </Button>
        </div>
      </form>}
    </div>
  </DenseSectionPanel>
}
