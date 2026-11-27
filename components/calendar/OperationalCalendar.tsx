'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import type { CalendarCorrection } from '@/lib/operational-calendar-correction'
import { occurrenceChanges, validOperationalSeries, type OperationalDirectory, type OperationalOccurrence, type OperationalSeries } from '@/lib/operational-calendar-view'
import { PageContainer } from '@/components/ui/PageContainer'
import { PageHeader } from '@/components/ui/PageHeader'
import { DenseSectionPanel } from '@/components/ui/DenseSectionPanel'
import { FieldGrid } from '@/components/ui/FieldGrid'
import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { Textarea } from '@/components/ui/Textarea'
import { Button } from '@/components/ui/Button'
import { Notice } from '@/components/ui/Notice'
import { LoadingSkeleton } from '@/components/ui/LoadingSkeleton'
import { SlidePanel } from '@/components/ui/SlidePanel'
import { SlidePanelHeader } from '@/components/ui/SlidePanelHeader'
import { CalendarTimeGrid } from '@/beta-source/app/content-studio-prototype/enrollment/CalendarTimeGrid'
import { CalendarBookingBlock } from '@/beta-source/app/content-studio-prototype/enrollment/CalendarBookingBlock'
import { placeCalendarBlocks } from '@/beta-source/lib/academy-calendar-layout'
import { colors, spacing } from '@/lib/tokens'
import { subscriptionScheduleEvent } from '@/lib/contact-subscription-schedule'

const times = Array.from({ length: 96 }, (_, i) => `${String(Math.floor(i / 4)).padStart(2, '0')}:${String(i % 4 * 15).padStart(2, '0')}`)
const weekdays = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday']
const summary = (o?: OperationalOccurrence) => o ? `${o.wall_start.replace('T', ' ')} · ${o.duration_minutes} min · ${o.status} · ${o.location} / ${o.room} · teacher ${o.teacher_person_id}${o.is_exception ? ' · exception' : ''}` : 'No occurrence'
type Approval = { correction: CalendarCorrection; token: string; before: OperationalSeries; after: OperationalSeries; expiresAt: number }

async function jsonRequest(url: string, init?: RequestInit) {
  const response = await fetch(url, { cache: 'no-store', ...init })
  if (!response.headers.get('content-type')?.includes('application/json')) throw new Error('Calendar could not be loaded. Check your sign-in and reload.')
  const body = await response.json()
  if (!response.ok) throw new Error(typeof body?.error === 'string' ? body.error : 'Calendar request failed. Reload before retrying.')
  return body
}

/** Key by tenant at the caller: no data/drafts/approvals survive an account change. */
export default function OperationalCalendar({ tenantId, initialSeriesId }: { tenantId: string; initialSeriesId?: string }) {
  const [directory, setDirectory] = useState<OperationalDirectory | null>(null)
  const [selected, setSelected] = useState('')
  const [loaded, setLoaded] = useState<{ id: string; series: OperationalSeries } | null>(null)
  const [error, setError] = useState('')
  const [reload, setReload] = useState(0)
  const [date, setDate] = useState('')
  const [lifecycleReview, setLifecycleReview] = useState(false)
  const [cancelFrom, setCancelFrom] = useState('')
  const [editing, setEditing] = useState(false)
  const [scope, setScope] = useState<CalendarCorrection['scope']>('occurrence')
  const [occurrenceId, setOccurrenceId] = useState('')
  const [effective, setEffective] = useState('')
  const [weekday, setWeekday] = useState('3')
  const [wall, setWall] = useState('')
  const [time, setTime] = useState('')
  const [duration, setDuration] = useState('30')
  const [teacher, setTeacher] = useState('')
  const [location, setLocation] = useState('')
  const [room, setRoom] = useState('')
  const [status, setStatus] = useState('confirmed')
  const [reason, setReason] = useState('')
  const [approval, setApproval] = useState<Approval | null>(null)
  const [busy, setBusy] = useState(false)
  const [mustReload, setMustReload] = useState(false)
  const [notice, setNotice] = useState('')
  const [clock, setClock] = useState(Date.now())
  const mounted = useRef(true)
  const inFlight = useRef(false)
  const endpoint = `/api/academy/calendar-corrections?tenant=${encodeURIComponent(tenantId)}`
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  useEffect(() => {
    const controller = new AbortController()
    let active = true
    void jsonRequest(`${endpoint}&view=list`, { signal: controller.signal }).then(body => {
      if (!Array.isArray(body.series) || body.series.some((s: OperationalDirectory[number]) => !s || typeof s.id !== 'string' || typeof s.source_subscription_id !== 'string')) throw new Error('Calendar directory requires review.')
      if (active) {
        const params = new URLSearchParams(window.location.search)
        const requested = initialSeriesId || params.get('series_id')
        if (!initialSeriesId && requested && params.get('tenant') !== tenantId) throw new Error('Select the matching school account before reviewing this calendar.')
        if (requested && !body.series.some((s: OperationalDirectory[number]) => s.id === requested)) throw new Error('Requested schedule is unavailable in this school.')
        setLifecycleReview(Boolean(!initialSeriesId && requested && params.get('view') === 'lifecycle'))
        setDirectory(body.series); setSelected(requested || body.series[0]?.id || '')
      }
    }).catch(e => { if (active) setError(e.message) })
    return () => { active = false; controller.abort() }
  }, [endpoint, tenantId, initialSeriesId])
  useEffect(() => {
    if (!selected) return
    const controller = new AbortController()
    let active = true
    void jsonRequest(`${endpoint}&series_id=${encodeURIComponent(selected)}${lifecycleReview ? '&view=lifecycle' : ''}`, { signal: controller.signal }).then(body => {
      if (!validOperationalSeries(body.series) || body.series.id !== selected) throw new Error('Stored operational schedule requires review.')
      if (active) { setLoaded({ id: selected, series: body.series }); setError(''); setMustReload(false) }
    }).catch(e => { if (active) setError(e.message) })
    return () => { active = false; controller.abort() }
  }, [endpoint, selected, reload, lifecycleReview])
  useEffect(() => {
    if (!approval) return
    const timer = setInterval(() => setClock(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [approval])
  const series = loaded?.id === selected ? loaded.series : null
  const resetApproval = () => { setApproval(null); setNotice('') }
  function openEditor(o?: OperationalOccurrence) {
    if (!series || busy) return
    const occurrence = o || series.occurrences[0]
    const segment = series.segments.at(-1)!
    setScope(o ? 'occurrence' : 'series_from_date'); setOccurrenceId(occurrence?.id || '')
    if (lifecycleReview) setScope('end_schedule')
    setCancelFrom('')
    setEffective(segment.effective_from); setWeekday(String(segment.weekday)); setTime(segment.lesson_time.slice(0, 5))
    setWall(occurrence?.wall_start.slice(0, 16) || `${series.starts_on}T12:00`)
    setDuration(String(o?.duration_minutes || segment.duration_minutes)); setTeacher(o?.teacher_person_id || segment.teacher_person_id)
    setLocation(o?.location || segment.location); setRoom(o?.room || segment.room); setStatus(o?.status || 'confirmed')
    setReason(''); setApproval(null); setNotice(''); setEditing(true)
  }
  function chooseOccurrence(id: string) {
    const o = series?.occurrences.find(o => o.id === id)
    if (!o) return
    setOccurrenceId(id); setWall(o.wall_start.slice(0, 16)); setDuration(String(o.duration_minutes))
    setTeacher(o.teacher_person_id); setLocation(o.location); setRoom(o.room); setStatus(o.status); resetApproval()
  }
  function correction(): CalendarCorrection | null {
    if (!series || !reason.trim()) return null
    const resource = { duration_minutes: Number(duration), teacher_person_id: teacher.trim(), location: location.trim(), room: room.trim() }
    const patch = scope === 'series_from_date' ? { ...resource, effective_from: effective, weekday: Number(weekday), lesson_time: `${time}:00` }
      : scope === 'occurrence' ? { ...resource, occurrence_id: occurrenceId, wall_start: `${wall}:00`, status }
        : scope === 'end_schedule' ? { cancel_from: `${cancelFrom}:00` } : { change_id: series.latest_change?.id }
    return { series_id: series.id, revision: series.revision, scope, reason: reason.trim(), patch }
  }
  async function preview() {
    const c = correction()
    if (!c || inFlight.current || mustReload) return
    inFlight.current = true; setBusy(true); setNotice(''); setApproval(null)
    try {
      const body = await jsonRequest(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'preview', correction: c }) })
      if (!validOperationalSeries(body.preview?.before, true) || !validOperationalSeries(body.preview?.after, true) || body.preview.before.id !== c.series_id || body.preview.before.revision !== c.revision || body.preview.after.revision !== c.revision + 1 || typeof body.preview_token !== 'string') throw new Error('Calendar preview requires review.')
      if (mounted.current) { setApproval({ correction: c, token: body.preview_token, before: body.preview.before, after: body.preview.after, expiresAt: Date.now() + 300000 }); setClock(Date.now()) }
    } catch (e) { if (mounted.current) setNotice(e instanceof Error ? e.message : 'Preview failed.') }
    finally { inFlight.current = false; if (mounted.current) setBusy(false) }
  }
  async function apply() {
    if (!approval || approval.expiresAt <= Date.now() || inFlight.current || mustReload) return
    inFlight.current = true; setBusy(true); setNotice('')
    try {
      const body = await jsonRequest(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'apply', correction: approval.correction, preview_token: approval.token }) })
      if (body.revision !== approval.correction.revision + 1 || typeof body.change_id !== 'string') throw new Error('Save was not confirmed. Reload before retrying.')
      window.dispatchEvent(new CustomEvent(subscriptionScheduleEvent, { detail: { tenantId } }))
      // Notifications are best effort; a browser channel failure cannot undo a
      // confirmed database write or turn it into an ambiguous-save warning.
      try { if (typeof BroadcastChannel !== 'undefined') { const channel = new BroadcastChannel(subscriptionScheduleEvent); channel.postMessage({ tenantId }); channel.close() } } catch { /* Focus/reopen also revalidates cards. */ }
      if (mounted.current) { setEditing(false); setApproval(null); setLoaded(null); setReload(v => v + 1); setNotice('Schedule correction saved. No billing, attendance or subscription lifecycle was changed.') }
    } catch (e) { if (mounted.current) { setApproval(null); setMustReload(true); setNotice(`${e instanceof Error ? e.message : 'Save was not confirmed.'} Reload the schedule before another edit.`) } }
    finally { inFlight.current = false; if (mounted.current) setBusy(false) }
  }
  const reloadSeries = () => { setEditing(false); setLoaded(null); setApproval(null); setError(''); setReload(v => v + 1) }
  const enterLifecycleReview = () => { setError(''); setLoaded(null); setEditing(false); setApproval(null); setLifecycleReview(true); setReload(v => v + 1) }
  if (error) return <PageContainer><Notice variant="warning">{error}</Notice><Button variant="secondary" onClick={() => window.location.reload()}>Reload calendar</Button>{selected && !lifecycleReview && <Button variant="secondary" onClick={enterLifecycleReview}>Review source lifecycle</Button>}</PageContainer>
  if (!directory || (selected && !series)) return <LoadingSkeleton label="Loading operational calendar" rows={6} />
  if (!directory.length) return <PageContainer><PageHeader title="Student calendar" subtitle="Current operations" /><Link href="/dashboard/calendar/setup">School onboarding and scheduling settings</Link><Notice>No verified operational series have been populated. Historical evidence has not been substituted.</Notice></PageContainer>
  if (!series) return <LoadingSkeleton label="Loading selected schedule" rows={6} />
  const dates = [...new Set(series.occurrences.map(o => o.wall_start.slice(0, 10)))].sort()
  const day = dates.includes(date) ? date : dates[0] || series.starts_on
  const visible = series.occurrences.filter(o => o.wall_start.startsWith(`${day}T`))
  const layout = placeCalendarBlocks(visible.map(o => ({ occurrence: o, time: o.wall_start.slice(11,16), duration: o.duration_minutes, booked: true })), 0)
  const changes = approval ? occurrenceChanges(approval.before, approval.after) : []
  return <PageContainer>
    <PageHeader title="Student calendar" subtitle="Current operations · owner correction" />
    <Link href="/dashboard/calendar/setup">School onboarding and scheduling settings</Link>
    <Notice>Times are in {series.timezone}. This is one selected source-linked commitment, not complete school availability. Empty time is not bookable availability.</Notice>
    <div style={{ display: 'flex', gap: spacing.sm, flexWrap: 'wrap', marginBlock: spacing.lg }}>
      <Select label="Source subscription" disabled={busy} fullWidth={false} controlSize="toolbar" value={selected} onChange={e => { setSelected(e.target.value); setLoaded(null); setEditing(false); setApproval(null); setNotice('') }}>{directory.map(s => <option key={s.id} value={s.id}>{s.source_subscription_id}</option>)}</Select>
      <Select label="Occurrence day" fullWidth={false} controlSize="toolbar" value={day} onChange={e => setDate(e.target.value)}>{dates.map(d => <option key={d}>{d}</option>)}</Select>
    </div>
    {notice && <div role="status"><Notice>{notice}</Notice></div>}
    {lifecycleReview && <Notice variant="warning">Lifecycle review only. Stored lessons are not confirmation of active enrollment. Cancellation changes no billing or membership state.</Notice>}
    <DenseSectionPanel title="Schedule and source evidence" actions={<><Button variant="secondary" disabled={busy} onClick={reloadSeries}>Reload schedule</Button><Button variant="secondary" disabled={busy} onClick={enterLifecycleReview}>Review source lifecycle</Button><Button disabled={mustReload || busy} onClick={() => openEditor()}>Correct schedule</Button></>}>
      <div style={{ overflowWrap: 'anywhere' }}>
        <p>Source client: {series.source_client_id} · source teacher: {series.source_staff_id}</p>
        <p>Evidence manifest SHA256: {series.proposal_sha256}</p>
        <p>Effective range: {series.starts_on} through {series.through_date} · revision {series.revision}</p>
        <p>Original source evidence is retained unchanged. Staff confirmation and source confidence are not inferred from calendar presence.</p>
        {series.cancel_from && <p>Schedule ended from {series.cancel_from.replace('T', ' ')} ({series.timezone}). Ordinary edits require an active-source reviewed reversal first.</p>}
        {series.segments.map(s => <p key={s.effective_from}>From {s.effective_from}: {weekdays[s.weekday]} {s.lesson_time.slice(0,5)} · {s.duration_minutes} min · {s.location} / {s.room} · teacher {s.teacher_person_id}</p>)}
        {series.latest_change && <p>Latest change: {series.latest_change.reason} · {series.latest_change.changed_at} · reviewer membership {series.latest_change.actor_membership_id}</p>}
      </div>
    </DenseSectionPanel>
    <CalendarTimeGrid key={`${selected}:${day}`} dates={[day]} times={times} label="Operational student calendar" minimumColumnWidth={250} maxHeight="60vh" initialScrollTime={visible[0]?.wall_start.slice(11,16)} renderDay={() => <div style={{ height: times.length * 30, position: 'relative' }}>
      {times.map(t => <div key={t} aria-hidden="true" style={{ height: 30, borderBottom: `1px solid ${colors.borderLight}`, boxSizing: 'border-box' }} />)}
      {layout.blocks.map(({ occurrence: o, row, lane, duration }) => <CalendarBookingBlock key={o.id} interactive onClick={() => openEditor(o)} aria-label={`Correct occurrence ${o.wall_start.replace('T',' ')} ${o.status}`} style={{ position: 'absolute', top: row * 30, height: duration * 2, left: `${lane / layout.lanes * 100}%`, width: `${100 / layout.lanes}%`, overflow: 'hidden', textAlign: 'left', opacity: o.status === 'cancelled' ? 0.65 : 1 }}><strong>{o.wall_start.slice(11,16)} · {o.status}</strong><span>{o.location} / {o.room}{o.is_exception ? ' · exception' : ''}</span></CalendarBookingBlock>)}
    </div>} />
    <SlidePanel isOpen={editing} onClose={() => { if (!busy) setEditing(false) }} ariaLabel="Correct operational schedule" width="min(100vw, 850px)" closeOnEscape={!busy} closeOnBackdrop={!busy}>
      <SlidePanelHeader title="Correct operational schedule" subtitle={`${series.timezone} · revision ${series.revision}`} onClose={() => { if (!busy) setEditing(false) }} />
      <div style={{ overflow: 'auto', padding: spacing.lg, display: 'grid', gap: spacing.lg }}>
        <Notice>Choose the exact scope. Existing exceptions and original source evidence are preserved. No billing, credits, attendance, leads or subscription lifecycle will change.</Notice>
        <DenseSectionPanel title="Correction" actions={<Button disabled={busy || mustReload || !reason.trim() || (scope === 'reversal' && !series.latest_change)} onClick={() => void preview()}>{busy ? 'Checking…' : 'Preview correction'}</Button>}>
          <fieldset disabled={busy || mustReload} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }} onChange={resetApproval}>
            <FieldGrid>
              <Select label="Correction scope" value={scope} onChange={e => setScope(e.target.value as CalendarCorrection['scope'])}><option value="occurrence">This occurrence only</option><option value="series_from_date">Series from effective date</option><option value="end_schedule">End schedule from boundary</option><option value="reversal" disabled={!series.latest_change}>Reverse latest change</option></Select>
              {scope === 'end_schedule' && <Input label="Cancel from (series timezone)" type="datetime-local" step={60} value={cancelFrom} onChange={e => setCancelFrom(e.target.value)} hint={`Cancel actual starts at or after the boundary, including moved exceptions. Zone: ${series.timezone}. Earlier lessons and already-cancelled lessons are preserved.`} />}
              {scope === 'occurrence' && <Select label="Occurrence" value={occurrenceId} onChange={e => chooseOccurrence(e.target.value)}>{series.occurrences.map(o => <option key={o.id} value={o.id}>{o.original_date} → {o.wall_start.replace('T',' ')} · {o.status}</option>)}</Select>}
              {scope === 'series_from_date' && <><Input label="Effective from" type="date" min={series.starts_on} max={series.through_date} value={effective} onChange={e => setEffective(e.target.value)} /><Select label="Weekday" value={weekday} onChange={e => setWeekday(e.target.value)}>{weekdays.map((d,i) => <option key={d} value={i}>{d}</option>)}</Select><Input label="Lesson time" type="time" step={60} value={time} onChange={e => setTime(e.target.value)} /></>}
              {scope === 'occurrence' && <><Input label="Occurrence date and time" type="datetime-local" step={60} value={wall} onChange={e => setWall(e.target.value)} /><Select label="Occurrence status" value={status} onChange={e => setStatus(e.target.value)}><option value="confirmed">Confirmed</option><option value="cancelled">Cancelled</option></Select></>}
              {(scope === 'occurrence' || scope === 'series_from_date') && <><Input label="Duration (minutes)" type="number" min={1} max={720} value={duration} onChange={e => setDuration(e.target.value)} /><Input label="Verified native teacher person ID" value={teacher} onChange={e => setTeacher(e.target.value)} hint="Server checks tenant-local instructor ownership and lifecycle." /><Input label="Location" maxLength={200} value={location} onChange={e => setLocation(e.target.value)} /><Input label="Room" maxLength={200} value={room} onChange={e => setRoom(e.target.value)} /></>}
            </FieldGrid>
            {scope === 'reversal' && <p>Reverse the latest audited change only: {series.latest_change?.reason || 'No change available'}. Later edits or new conflicts will block reversal.</p>}
            <Textarea label="Reason and supporting evidence" maxLength={2000} value={reason} onChange={e => setReason(e.target.value)} />
          </fieldset>
        </DenseSectionPanel>
        {notice && <div role="alert"><Notice variant="warning">{notice}</Notice></div>}
        {mustReload && <Button variant="secondary" onClick={reloadSeries}>Reload schedule before editing</Button>}
        {approval && <DenseSectionPanel title="Review affected occurrences" actions={<Button disabled={busy || clock >= approval.expiresAt || mustReload} onClick={() => void apply()}>{busy ? 'Saving…' : 'Apply reviewed correction'}</Button>}>
          <p>{approval.correction.scope} · revision {approval.before.revision} → {approval.after.revision} · {changes.length} affected occurrence records.</p>
          <p>Reason: {approval.correction.reason}</p>
          <p>{clock >= approval.expiresAt ? 'Preview expired. Preview the correction again.' : 'Approval expires five minutes after preview. Any form change clears it.'}</p>
          {changes.map(change => <div key={change.date} style={{ borderTop: `1px solid ${colors.borderLight}`, paddingBlock: spacing.sm, overflowWrap: 'anywhere' }}><strong>Original date {change.date}</strong><p>Before: {summary(change.before)}</p><p>After: {summary(change.after)}</p></div>)}
          {!changes.length && <p>No occurrence changed inside the bounded horizon; the effective-date schedule interpretation changes only.</p>}
        </DenseSectionPanel>}
      </div>
    </SlidePanel>
  </PageContainer>
}