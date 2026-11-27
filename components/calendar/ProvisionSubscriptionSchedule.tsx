'use client'

import { useEffect, useRef, useState } from 'react'
import type { Contact } from '@/app/dashboard/contacts/page'
import { Button, DenseSectionPanel, FieldGrid, Input, Notice, Select, Textarea } from '@/components/ui'
import { Checkbox } from '@/components/ui/Checkbox'
import { LoadingSkeleton } from '@/components/ui/LoadingSkeleton'
import type { SetupRecord } from '@/beta-source/app/content-studio-prototype/school-setup/setup-content'
import { calendarProvision, validProvisionResult, type CalendarProvision } from '@/lib/operational-calendar-provision'
import { subscriptionScheduleEvent } from '@/lib/contact-subscription-schedule'
import type { OperationalSeries } from '@/lib/operational-calendar-view'

type Enrollment = NonNullable<Contact['profile_enrollments']>[number]
type School = { revision: number; setup: Record<string, SetupRecord[]> | null; instructors: { id: string; name: string }[]; series: { id: string }[]; bindings: { location_id: string; room_id: string; calendar_location: string; calendar_room: string }[] }
async function json(url: string, init?: RequestInit) {
  const response = await fetch(url, { cache: 'no-store', ...init })
  if (!response.headers.get('content-type')?.includes('application/json')) throw new Error('Sign in again and reload school settings.')
  const body = await response.json()
  if (!response.ok) throw new Error(body.error || 'Schedule request failed. Reload before retrying.')
  return body
}

/** Provision an existing native subscription, never a sample/new enrollment.
 * The server and SQL re-check every submitted value and bind explicit review. */
export function ProvisionSubscriptionSchedule({ tenantId, personId, enrollment, onSaved }: { tenantId: string; personId: string; enrollment: Enrollment; onSaved: () => void }) {
  const [school, setSchool] = useState<School | null>(null)
  const [loadError, setLoadError] = useState('')
  const [notice, setNotice] = useState('')
  const [reload, setReload] = useState(0)
  const [busy, setBusy] = useState(false)
  const [mustReload, setMustReload] = useState(false)
  const [confirmed, setConfirmed] = useState(false)
  const [approval, setApproval] = useState<{ proposal: CalendarProvision; series: OperationalSeries; token: string; expiresAt: number } | null>(null)
  const [draft, setDraft] = useState({ starts_on: '', through_date: '', weekday: '', lesson_time: '', duration_minutes: '', binding: '', service_id: '', required_people: '', reason: '' })
  const mounted = useRef(true), inFlight = useRef(false)
  const [clock, setClock] = useState(0)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  useEffect(() => {
    const controller = new AbortController(); setSchool(null); setLoadError(''); setApproval(null); setConfirmed(false)
    void json(`/api/academy/operational-onboarding?tenant=${encodeURIComponent(tenantId)}`, { signal: controller.signal }).then(body => {
      if (!Number.isSafeInteger(body.revision) || body.revision < 0 || !Array.isArray(body.instructors) || !Array.isArray(body.series) || !Array.isArray(body.bindings) || !body.setup || !Array.isArray(body.setup.services) || !Array.isArray(body.setup.teachers) || !Array.isArray(body.setup.school) || body.setup.school.length !== 1 || typeof body.setup.school[0]?.values?.timezone !== 'string') throw new Error('Save and review live school onboarding before provisioning a schedule.')
      if (!controller.signal.aborted) { setSchool(body); setMustReload(false) }
    }).catch(e => { if (!controller.signal.aborted) setLoadError(e.message) })
    return () => controller.abort()
  }, [tenantId, reload])
  useEffect(() => { if (!approval) return; const timer = setInterval(() => setClock(Date.now()), 1000); return () => clearInterval(timer) }, [approval])
  function change(key: keyof typeof draft, value: string) { setDraft(d => ({ ...d, [key]: value })); setApproval(null); setConfirmed(false); setNotice('') }
  function proposal(): CalendarProvision | null {
    const binding = school?.bindings[Number(draft.binding)]
    if (!school || draft.binding === '' || !binding || !enrollment.instructor_person_id) return null
    return calendarProvision({ enrollment_id: enrollment.id, series_id: crypto.randomUUID(), settings_revision: school.revision, reason: draft.reason, starts_on: draft.starts_on, through_date: draft.through_date, weekday: Number(draft.weekday), lesson_time: `${draft.lesson_time}:00`, duration_minutes: Number(draft.duration_minutes), teacher_person_id: enrollment.instructor_person_id, location_id: binding.location_id, room_id: binding.room_id, service_id: draft.service_id, required_people: Number(draft.required_people) })
  }
  const endpoint = `/api/contacts/${encodeURIComponent(personId)}/provision-schedule?tenant=${encodeURIComponent(tenantId)}`
  async function preview() {
    if (inFlight.current || mustReload) return
    const p = proposal()
    if (!p || draft.weekday === '') { setNotice('Complete every schedule field, total occupants and review reason. The horizon must be at most 366 days and the lesson must end before midnight.'); return }
    inFlight.current = true; setBusy(true); setNotice(''); setApproval(null); setConfirmed(false)
    try {
      const body = await json(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'preview', proposal: p }) })
      if (!validProvisionResult(body.preview, p, true) || typeof body.preview_token !== 'string' || body.expires_in_seconds !== 300) throw new Error('Schedule preview could not be verified.')
      if (mounted.current) { setClock(Date.now()); setApproval({ proposal: p, series: body.preview.series, token: body.preview_token, expiresAt: Date.now() + 300000 }) }
    } catch (e) { if (mounted.current) setNotice(e instanceof Error ? e.message : 'Schedule review failed.') }
    finally { inFlight.current = false; if (mounted.current) setBusy(false) }
  }
  async function apply() {
    if (!approval || !confirmed || approval.expiresAt <= Date.now() || inFlight.current || mustReload) return
    inFlight.current = true; setBusy(true); setNotice('')
    try {
      const body = await json(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'apply', proposal: approval.proposal, preview_token: approval.token }) })
      if (!validProvisionResult(body, approval.proposal, false)) throw new Error('Creation was not confirmed. Reload before retrying.')
      window.dispatchEvent(new CustomEvent(subscriptionScheduleEvent, { detail: { tenantId } }))
      try { if (typeof BroadcastChannel !== 'undefined') { const channel = new BroadcastChannel(subscriptionScheduleEvent); channel.postMessage({ tenantId }); channel.close() } } catch { /* Reopen/focus also revalidates cards. */ }
      if (mounted.current) onSaved()
    } catch (e) { if (mounted.current) { setApproval(null); setMustReload(true); setNotice(`${e instanceof Error ? e.message : 'Schedule creation failed.'} Reload before another attempt.`) } }
    finally { inFlight.current = false; if (mounted.current) setBusy(false) }
  }
  const reloadSchool = () => { setApproval(null); setNotice(''); setReload(v => v + 1) }
  if (loadError) return <><Notice variant="warning">{loadError}</Notice><Button variant="secondary" onClick={reloadSchool}>Reload school settings</Button></>
  if (!school) return <LoadingSkeleton label="Loading schedule provisioning settings" rows={4} />
  const teacher = school.instructors.find(i => i.id === enrollment.instructor_person_id)
  if (!teacher || !school.setup?.teachers.some(t => t.id === teacher.id)) return <Notice variant="warning">This subscription needs a verified assigned native instructor with saved availability. Review Staff and school onboarding before provisioning.</Notice>
  return <>
    <Notice>Create a bounded weekly schedule for this existing private subscription only. No enrollment, pricing, payments or attendance will be created or changed. Group/shared sessions are not supported here. Times are in {school.setup.school[0].values.timezone}.</Notice>
    <p>Assigned instructor: {teacher.name}. Existing subscription: {enrollment.instrument || 'Lesson'} · {enrollment.plan_name || enrollment.session_name || enrollment.id}</p>
    {notice && <Notice variant="warning">{notice}</Notice>}
    {mustReload && <Button variant="secondary" onClick={reloadSchool}>Reload school settings</Button>}
    <DenseSectionPanel title="Schedule proposal" actions={<Button disabled={busy || mustReload} onClick={() => void preview()}>{busy ? 'Checking…' : 'Preview new schedule'}</Button>}>
      <fieldset disabled={busy || mustReload} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
        <FieldGrid>
          <Input label="Schedule starts on" type="date" value={draft.starts_on} onChange={e => change('starts_on', e.target.value)} />
          <Input label="Populated through" type="date" value={draft.through_date} onChange={e => change('through_date', e.target.value)} />
          <Select label="Lesson weekday" value={draft.weekday} onChange={e => change('weekday', e.target.value)}><option value="">Choose day</option>{['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'].map((d, i) => <option key={d} value={i}>{d}</option>)}</Select>
          <Input label="Lesson start time" type="time" step={60} value={draft.lesson_time} onChange={e => change('lesson_time', e.target.value)} />
          <Input label="Lesson duration (minutes)" type="number" min={1} max={720} value={draft.duration_minutes} onChange={e => change('duration_minutes', e.target.value)} />
          <Input label="Total occupants including teacher" type="number" min={2} max={999999} value={draft.required_people} onChange={e => change('required_people', e.target.value)} />
        </FieldGrid>
        <FieldGrid columns={1}>
          <Select label="Reviewed room binding" value={draft.binding} onChange={e => change('binding', e.target.value)}><option value="">Choose saved room</option>{school.bindings.map((b, i) => <option key={`${b.location_id}:${b.room_id}`} value={i}>{b.calendar_location} / {b.calendar_room}</option>)}</Select>
          <Select label="Reviewed lesson service" value={draft.service_id} onChange={e => change('service_id', e.target.value)}><option value="">Choose service</option>{school.setup.services.map(s => <option key={s.id} value={s.id}>{s.values.name || s.id}</option>)}</Select>
          <Textarea label="Provisioning reason and evidence" value={draft.reason} maxLength={2000} onChange={e => change('reason', e.target.value)} />
        </FieldGrid>
      </fieldset>
    </DenseSectionPanel>
    {approval && <DenseSectionPanel title="Review proposed schedule" actions={<Button disabled={busy || !confirmed || approval.expiresAt <= clock} onClick={() => void apply()}>Create reviewed schedule</Button>}>
      <p>{approval.series.occurrences.length} lessons · {approval.series.starts_on} through {approval.series.through_date} · {approval.series.timezone}. No schedule has been saved yet.</p>
      {approval.series.occurrences.map(o => <p key={o.original_date}>{o.wall_start.replace('T', ' ')} · {o.duration_minutes} min · {o.location} / {o.room}</p>)}
      <Checkbox label="I reviewed the dates, assigned instructor, service, room and total occupants for this subscription." checked={confirmed} disabled={busy} onChange={e => setConfirmed(e.target.checked)} />
      {approval.expiresAt <= clock && <Notice variant="warning">Preview expired. Review the proposal again.</Notice>}
    </DenseSectionPanel>}
  </>
}