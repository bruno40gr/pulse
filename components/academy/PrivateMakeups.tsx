'use client'

import { useEffect, useState } from 'react'
import { CalendarWeekToolbar } from '@/components/enrollment/CalendarWeekToolbar'
import { CalendarTimeGrid } from '@/components/enrollment/CalendarTimeGrid'
import { CalendarBookingBlock } from '@/components/enrollment/CalendarBookingBlock'
import { LoadingButton } from '@/components/ui/LoadingButton'
import { calendarStudentStyle } from '@/lib/calendar-appearance'
import { placeCalendarBlocks } from '@/lib/enrollment/academy-calendar-layout'
import { formatScheduleDate, shiftDate, weekStart } from '@/lib/enrollment/academy-enrollment-schedule'
import styles from '@/components/enrollment/enrollment.module.css'
import layout from '@/components/enrollment/CalendarBookingLayout.module.css'
import { ButtonBase } from '@/components/ui/ButtonBase'
import { Button } from '@/components/ui/Button'
import { MakeupCreditCard } from '@/components/ui/MakeupCreditCard'
import { DenseSectionPanel } from '@/components/ui/DenseSectionPanel'
import { Input } from '@/components/ui/Input'
import { LoadingSkeleton } from '@/components/ui/LoadingSkeleton'
import { SectionTitle } from '@/components/ui/SectionTitle'
import { Notice } from '@/components/ui/Notice'
import { colors, spacing, typography } from '@/lib/tokens'

export type MakeupCredit = {
  credit: string; studentId: string; student: string; subject: string; minutes: number
  missed: string; expires: string | null; booking: string | null; scheduled: string | null
  timezone: string; location: string
}
type Credit = MakeupCredit
export type MakeupTransport = (body: Record<string, unknown>, signal?: AbortSignal) => Promise<any>
type OnChanged = (bookedOccurrence: string | null) => void
type Scope = { filterStudent?: string; tenant: string; onChanged?: OnChanged; transport?: MakeupTransport; todayOverride?: string } & (
  { view: 'self' | 'parent' } | { view: 'staff'; enrollment: string } | { view: 'staff'; account: string; student?: string }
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
  const parent = 'view' in body && body.view === 'parent'
  const path = parent ? '/api/academy/parent-portal/makeups' : '/api/academy/operational-calendar/makeups'
  const response = await fetch(path + '?tenant=' + encodeURIComponent(tenant), {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, cache: 'no-store', body: JSON.stringify(parent ? { ...body, view: 'self' } : body), signal,
  })
  const data = await response.json().catch(() => null)
  if (!response.ok || !data) throw new Error(data?.error || 'Could not verify this booking. Refresh Makeups.')
  return data
}

export function PrivateMakeups(props: Scope) {
  const { tenant, onChanged, filterStudent, transport, todayOverride, ...scope } = props
  const query = JSON.stringify(scope)
  return <List filterStudent={filterStudent} key={tenant + query + (filterStudent || "")} tenant={tenant} query={query} onChanged={onChanged} transport={transport} todayOverride={todayOverride} />
}

function List({ tenant, query, onChanged, filterStudent, transport, todayOverride }: { transport?: MakeupTransport; todayOverride?: string; filterStudent?: string; tenant: string; query: string; onChanged?: OnChanged }) {
  const [version, setVersion] = useState(0)
  const [credits, setCredits] = useState<Credit[] | null>(null)
  const [error, setError] = useState('')
  const [scheduling, setScheduling] = useState<Credit | null>(null)
  const refresh = () => { setScheduling(null); setError(''); setCredits(null); setVersion(v => v + 1) }
  useEffect(() => {
    const controller = new AbortController();
    (transport ?? ((body, signal) => send(tenant, body, signal)))({ ...JSON.parse(query), action: 'list' }, controller.signal)
      .then(data => {
        if (!Array.isArray(data.credits)) throw new Error()
        if (!controller.signal.aborted) setCredits(data.credits.filter((item: Credit) => !filterStudent || item.studentId === filterStudent))
      }).catch(() => { if (!controller.signal.aborted) setError('Could not load makeups for this account.') })
    return () => controller.abort()
  }, [query, tenant, version, filterStudent, transport])
  const renderRow = (item: Credit) => <CreditRow key={item.credit} item={item} tenant={tenant} view={JSON.parse(query).view}
    scheduling={scheduling !== null} onSchedule={setScheduling} transport={transport} todayOverride={todayOverride}
    onRefresh={refresh} onSaved={id => { refresh(); onChanged?.(id) }} />
  const parent = JSON.parse(query).view === 'parent'
  // Keep each credit keyed in the same list when switching to its calendar, so its review token survives.
  const rendered = !credits ? [] : scheduling ? [renderRow(scheduling)] : parent ? [
    ...(credits.some(item => !item.booking) ? [<SectionTitle key="available-heading" as="h2" variant="card">Available makeup credits</SectionTitle>, ...credits.filter(item => !item.booking).map(renderRow)] : []),
    ...(credits.some(item => item.booking) ? [<SectionTitle key="booked-heading" as="h2" variant="card">Booked makeups</SectionTitle>, ...credits.filter(item => item.booking).map(renderRow)] : []),
  ] : credits.map(renderRow)
  return <div style={stack}>
    {error ? <Notice variant="error">{error} <Button variant="secondary" size="sm" onClick={refresh}>Retry</Button></Notice>
      : !credits ? <LoadingSkeleton label="Loading makeups" variant="cards" />
      : !credits.length ? <span style={muted}>No available or upcoming private makeups.</span>
      : rendered}
  </div>
}

function CreditRow({ item, tenant, view, scheduling, onSchedule, onSaved, onRefresh, transport, todayOverride }: {
  transport?: MakeupTransport; todayOverride?: string;
  scheduling: boolean; onSchedule: (credit: Credit | null) => void
  item: Credit; tenant: string; view: Scope['view']; onSaved: OnChanged; onRefresh: () => void
}) {
  const last = item.expires ? dayAt(item.expires, item.timezone) : undefined
  const today = todayOverride ?? dayAt(new Date().toISOString(), item.timezone)
  const [start, setStart] = useState('')
  const [reviewingCancellation, setReviewingCancellation] = useState(false)
  const [editingExpiry, setEditingExpiry] = useState(false)
  const [expiryInput, setExpiryInput] = useState(last || '')
  const [removingCredit, setRemovingCredit] = useState(false)
  const [removeNote, setRemoveNote] = useState('')
  const [review, setReview] = useState<Review | null>(null)
  const [requestId, setRequestId] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const cancelling = !!item.booking
  const student = item.student.trim() || 'The student'
  const self = view !== 'staff'
  const action = self
    ? view === 'parent' ? cancelling ? 'Cancel makeup' : 'Schedule makeup' : cancelling ? 'Cancel your makeup' : 'Book a makeup'
    : cancelling ? `Cancel ${student}’s makeup` : `Book makeup for ${student}`
  const cancellationCopy = {
    available: self ? 'You’ll get this makeup credit back.' : `${student} will get this makeup credit back.`,
    expired: self ? 'Your makeup credit has expired. You can’t reuse it.' : `${student}’s makeup credit has expired and can’t be reused.`,
    forfeited: self ? 'You’ll lose this makeup credit.' : `${student} will lose this makeup credit.`,
  }
  const zone = zoneName(item.timezone)
  async function submit(chosen?: string) {
    if (busy || (!review && !cancelling && !chosen)) return
    const confirming = !chosen && !!review
    setError(''); setBusy(true)
    try {
      if (chosen) { setStart(chosen); setReview(null) }
      const result = await (transport ?? ((body, signal) => send(tenant, body, signal)))({
        view, action: confirming ? 'confirm' : 'preview', credit: item.credit, requestId,
        ...(cancelling ? { cancel: item.booking } : { start: chosen ?? start }), ...(confirming ? { review } : {}),
      })
      if (confirming && review) {
        if (typeof result.occurrence !== 'string' || !result.occurrence || result.outcome !== review.outcome) throw new Error()
        onSaved(cancelling ? null : result.occurrence)
      } else {
        const validOutcome = cancelling ? Object.hasOwn(cancellationCopy, result.outcome) : result.outcome === 'booked'
        if (!validOutcome || result.request !== requestId || result.credit !== item.credit) throw new Error()
        setReview(result)
      }
    } catch (cause) {
      setError(cause instanceof Error && cause.message && !(cause instanceof TypeError) ? cause.message : 'Could not verify the booking. Refresh Makeups before trying again.')
    } finally { setBusy(false) }
  }
  async function submitAdminCredit(adminAction: 'set_expiry' | 'remove') {
    if (busy || self || cancelling) return
    if (adminAction === 'set_expiry' && !expiryInput) {
      setError('Choose an expiration date.')
      return
    }
    setError(''); setBusy(true)
    try {
      await send(tenant, {
        view: 'staff',
        action: adminAction,
        credit: item.credit,
        ...(adminAction === 'set_expiry' ? { expiresDate: expiryInput } : {}),
        ...(adminAction === 'remove' && removeNote.trim() ? { note: removeNote.trim() } : {}),
      })
      setEditingExpiry(false)
      setRemovingCredit(false)
      setRemoveNote('')
      onSaved(null)
    } catch (cause) {
      setError(cause instanceof Error && cause.message && !(cause instanceof TypeError) ? cause.message : 'Could not update this makeup credit. Refresh Makeups before trying again.')
    } finally { setBusy(false) }
  }
  const expiry = last && 'Expires ' + new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', dateStyle: 'medium' }).format(new Date(last + 'T00:00Z'))
  function resetSelection() { setReview(null); setStart(''); setError('') }
  if (scheduling) return <MakeupWeek transport={transport} todayOverride={todayOverride} item={item} tenant={tenant} view={view} busy={busy}
    selected={review ? start : ''} onReset={resetSelection} onChoose={time => void submit(time)}>
    <DenseSectionPanel title={item.student}>
      <div className={layout.moveSummary} aria-live="polite">
        <strong>{item.subject} · {item.minutes} min</strong>
        <div><div style={muted}>Original lesson</div>{local(item.missed)}
          {expiry && <div style={muted}>{expiry}</div>}</div>
        {busy && !review ? 'Checking this time…' : review ? <div><div style={muted}>Makeup lesson</div>
          <strong>{timeAt(review.start, review.timezone)}</strong>
        </div> : <span style={muted}>Select a lesson time</span>}
      </div>
    </DenseSectionPanel>
    {error && <Notice variant="error">{error} <Button type="button" variant="secondary" size="sm" onClick={onRefresh}>Refresh makeups</Button></Notice>}
    <LoadingButton type="button" loading={busy && !!review} disabled={!review} loadingLabel="Scheduling makeup" onClick={() => void submit()}>
      Schedule makeup
    </LoadingButton>
    <Button type="button" variant="ghost" disabled={busy} onClick={() => onSchedule(null)}>Cancel</Button>
  </MakeupWeek>
  const panelIdle = !reviewingCancellation && !editingExpiry && !removingCredit
  return <MakeupCreditCard compact={view === 'parent'} status={view === 'parent' ? cancelling ? 'Booked' : 'Awaiting scheduling' : undefined} title={[item.student, item.subject].filter(Boolean).join(' · ')}
    actions={panelIdle && <Button variant="secondary" size="sm" style={{ whiteSpace: 'normal', overflowWrap: 'anywhere' }} onClick={() => {
      setRequestId(crypto.randomUUID())
      if (cancelling) setReviewingCancellation(true)
      else onSchedule(item)
      resetSelection()
    }}>{action}</Button>}>
    <div style={stack}>
      <div>{item.scheduled ? local(item.scheduled) + ' · ' + zone : 'Missed ' + local(item.missed)}
        <div style={muted}>{item.minutes} min{item.location && ' · ' + item.location}
          {!cancelling && (expiry ? ' · ' + expiry : ' · No expiration')}</div>
      </div>
      {!self && !cancelling && panelIdle && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: spacing.sm }}>
          <Button type="button" variant="ghost" size="sm" onClick={() => {
            setExpiryInput(last || today)
            setEditingExpiry(true)
            setRemovingCredit(false)
            setError('')
          }}>
            {last ? 'Change expiration' : 'Set expiration'}
          </Button>
          <Button type="button" variant="ghost" size="sm" onClick={() => {
            setRemovingCredit(true)
            setEditingExpiry(false)
            setError('')
          }}>
            Remove credit
          </Button>
        </div>
      )}
      {editingExpiry && (
        <form style={stack} onSubmit={event => { event.preventDefault(); void submitAdminCredit('set_expiry') }}>
          <Input
            label="Expiration date"
            type="date"
            min={today}
            value={expiryInput}
            onChange={event => setExpiryInput(event.target.value)}
          />
          {error && <Notice variant="error">{error}</Notice>}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: spacing.md }}>
            <Button type="submit" size="sm" disabled={busy || !expiryInput}>
              {busy ? 'Saving…' : 'Save expiration'}
            </Button>
            <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => { setEditingExpiry(false); setError('') }}>
              Cancel
            </Button>
          </div>
        </form>
      )}
      {removingCredit && (
        <form style={stack} onSubmit={event => { event.preventDefault(); void submitAdminCredit('remove') }}>
          <div style={muted}>
            Removing this credit clears it from {student}’s available balance while preserving the record in Reporting.
          </div>
          <Input
            label="Reason (optional)"
            placeholder="e.g. Legacy credit with no expiration"
            maxLength={400}
            value={removeNote}
            onChange={event => setRemoveNote(event.target.value)}
          />
          {error && <Notice variant="error">{error}</Notice>}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: spacing.md }}>
            <Button type="submit" size="sm" variant="destructive" disabled={busy}>
              {busy ? 'Removing…' : 'Remove credit'}
            </Button>
            <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => { setRemovingCredit(false); setError('') }}>
              Keep credit
            </Button>
          </div>
        </form>
      )}
      {reviewingCancellation && <form style={stack} onSubmit={event => { event.preventDefault(); void submit() }}>
        {review && review.outcome !== 'booked' && <div>{cancellationCopy[review.outcome]}</div>}
        {error && <Notice variant="error">{error} <Button type="button" variant="secondary" size="sm" onClick={onRefresh}>Refresh makeups</Button></Notice>}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: spacing.md }}>
          <Button type="submit" disabled={busy} variant={review ? 'destructive' : 'primary'}>
            {busy ? 'Checking…' : review ? 'Confirm cancellation' : 'Check cancellation policy'}
          </Button>
          <Button type="button" variant="ghost" disabled={busy} onClick={() => setReviewingCancellation(false)}>Keep booking</Button>
        </div>
      </form>}
    </div>
  </MakeupCreditCard>
}

type Reference = { id: string; studentId: string; name: string; subject: string; start: string; minutes: number; makeup: boolean }
const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3))
const timeString = (minute: number) =>
  String(Math.floor(minute / 60)).padStart(2, '0') + ':' + String(minute % 60).padStart(2, '0')

export function MakeupWeek({ reschedule, item, tenant, view, busy, selected, onChoose, onReset, children, transport, todayOverride }: {
  transport?: MakeupTransport; todayOverride?: string;
  reschedule?: { lessons: Reference[]; times: (start: string, signal: AbortSignal) => Promise<string[]> }
  item: Credit; tenant: string; view: Scope['view']; busy: boolean; selected: string
  onChoose: (time: string) => void; onReset: () => void; children: React.ReactNode
}) {
  const today = dayAt(new Date().toISOString(), item.timezone)
  const last = item.expires ? dayAt(item.expires, item.timezone) : undefined
  const [week, setWeek] = useState(() => weekStart(reschedule ? item.missed.slice(0,10) : today))
  const [from, setFrom] = useState(() => minutes(item.missed.slice(11, 16)))
  const [attempt, setAttempt] = useState(0)
  const [references, setReferences] = useState<Reference[]>([])
  const [available, setAvailable] = useState<string[]>([])
  const [status, setStatus] = useState<'loading' | 'failed' | 'ready'>('loading')
  const days = Array.from({ length: 7 }, (_, index) => shiftDate(week, index))
  const rows = Array.from({ length: 8 }, (_, index) => from + index * 15).filter(m => m < 1440).map(timeString)
  const validDay = (date: string) => date >= today && (!last || date <= last)
  function reset() {
    onReset()
    setStatus('loading')
    setAvailable([])
    setReferences([])
    setAttempt(n => n + 1)
  }
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    async function load() {
      const scope = { view, credit: item.credit }
      const result = reschedule ? { lessons: reschedule.lessons } : await (transport ?? ((body, signal) => send(tenant, body, signal)))({ ...scope, action: 'week', start: week + 'T00:00' }, signal)
      if (signal.aborted) return
      if (!Array.isArray(result.lessons)) throw new Error()
      setReferences(result.lessons)
      const slots: string[] = []
      // Each check touches calendar locks. Never launch a week of parallel previews.
      for (let i = 0; i < 7; i++) {
        const date = shiftDate(week, i)
        if (date < today || (last && date > last)) continue
        const start = date + 'T' + timeString(from)
        const data = reschedule ? { times: await reschedule.times(start, signal) } : await (transport ?? ((body, signal) => send(tenant, body, signal)))({ ...scope, action: 'times', start }, signal)
        if (signal.aborted) return
        if (!Array.isArray(data.times)) throw new Error()
        slots.push(...data.times)
        setAvailable([...slots])
      }
      setStatus('ready')
    }
    const timer = setTimeout(() => { void load().catch(() => { if (!signal.aborted) setStatus('failed') }) }, 150)
    return () => { clearTimeout(timer); controller.abort() }
  }, [tenant, view, item.credit, today, last, week, from, attempt, reschedule, transport])
  const roster = [item.studentId, ...references.map(ref => ref.studentId)]
  return <div style={{ containerType: 'inline-size', minWidth: 0 }}>
    <div className={layout.layout}>
      <div className={layout.calendar}>
        <div data-replacement-calendar="" className={styles.replacementCalendar}><div>
          <CalendarWeekToolbar week={week} lastDate={days[6]} flush
            previousDisabled={busy || week <= weekStart(today)} nextDisabled={busy || (!!last && days[6] >= last)}
            onWeek={next => { reset(); setWeek(next) }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: spacing.sm }}>
              <Button type="button" size="sm" variant="ghost" disabled={busy || !from}
                onClick={() => { reset(); setFrom(Math.max(0, from - 120)) }}>Earlier</Button>
              <span style={muted}>{zoneName(item.timezone)}</span>
              <Button type="button" size="sm" variant="ghost" disabled={busy || from >= 1320}
                onClick={() => { reset(); setFrom(Math.min(1320, from + 120)) }}>Later</Button>
            </div>
          </CalendarWeekToolbar>
          <CalendarTimeGrid dates={days} times={rows} label="Available lesson times" minimumColumnWidth={82}
            slotHeight={42} labelEvery={2} initialDate={days.find(validDay)} renderDay={date => {
              // The missed lesson is a display-only reference. It never reserves a seat.
              const original = { id: item.credit, studentId: item.studentId, name: item.student,
                subject: item.subject, start: item.missed, minutes: item.minutes, makeup: false }
              const refs = [...references, original].filter(ref => ref.start.startsWith(date + 'T')).flatMap(ref => {
                const start = minutes(ref.start.slice(11, 16))
                const top = Math.max(0, Math.floor((start - from) / 15))
                const bottom = Math.min(rows.length, Math.ceil((start + ref.minutes - from) / 15))
                return bottom > top ? [{ ref, time: rows[top], duration: (bottom - top) * 15, booked: true }] : []
              })
              const starts = rows.filter(time => validDay(date) && available.includes(date + 'T' + time))
              const blocks = placeCalendarBlocks([...refs, ...starts.map(time => ({
                ref: null, time, duration: 15, booked: false,
              }))], from)
              return <div className={styles.daySlots} style={{ gridTemplateRows: `repeat(${rows.length}, var(--calendar-slot-height))`,
                gridTemplateColumns: `repeat(${blocks.lanes}, minmax(0, 1fr))` }}>
                {blocks.blocks.map(({ ref, time, duration, row, lane }) => {
                  const position = { gridRow: `${row + 1} / span ${duration / 15}`, gridColumn: lane + 1,
                    ...calendarStudentStyle(ref?.studentId || item.studentId, roster) }
                  if (ref) {
                    const subject = [ref.subject, ref === original ? 'Original lesson' : ref.makeup && 'Makeup'].filter(Boolean).join(' · ')
                    const when = clock(ref.start)
                    return <CalendarBookingBlock key={ref.id + ref.studentId} detailed style={position} className={styles.familyReferenceSlot}
                      title={[ref.name, subject, when].join(' · ')} data-family-reference="">
                      <span>{ref === original ? 'Original lesson' : ref.name}</span><span>{ref.subject}</span><span>{ref.makeup ? 'Makeup' : when}</span>
                    </CalendarBookingBlock>
                  }
                  const slot = date + 'T' + time
                  return <ButtonBase key={slot} type="button" className={styles.openSlot} disabled={busy}
                    aria-pressed={selected === slot}
                    aria-label={formatScheduleDate(date, { weekday: 'long', month: 'long', day: 'numeric' }) + ' at ' + clock(slot)}
                    style={{ ...position, alignItems: 'center', padding: 0 }}
                    onClick={() => onChoose(slot)}>{clock(slot)}</ButtonBase>
                })}
              </div>
            }} />
        </div></div>
      </div>
      <aside className={layout.controls} aria-label="Booking controls">
        {status === 'failed' ? <Notice variant="error">Could not load the week. <Button type="button" variant="secondary" size="sm" onClick={reset}>Retry</Button></Notice>
          : status === 'loading' ? <span role="status" style={muted}>Checking availability…</span>
          : !available.length ? <span role="status" style={muted}>No openings in these hours. Try another time or week.</span> : null}
        {children}
      </aside>
    </div>
  </div>
}
