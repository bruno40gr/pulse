'use client'

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import AdminDutyCalendar, { DUTY_CARD_HEIGHT, DUTY_CARD_WIDTH, DutyChoices, type CalendarDuty, type DraftDuty } from '@/components/calendar/AdminDutyCalendar'
import AdminDutyCoverView from '@/components/calendar/AdminDutyCoverView'
import LessonChangeRequestsPanel from '@/components/calendar/LessonChangeRequestsPanel'
import styles from '@/components/calendar/AdminDutyCalendar.module.css'
import { Button } from '@/components/ui/Button'
import { DetailField } from '@/components/ui/DetailField'
import { Input } from '@/components/ui/Input'
import { Notice } from '@/components/ui/Notice'
import { PageContainer } from '@/components/ui/PageContainer'
import { PageHeader } from '@/components/ui/PageHeader'
import { Select } from '@/components/ui/Select'
import { Tabs } from '@/components/ui/Tabs'
import { getActiveTenantId } from '@/lib/tenant'
import { useAnchoredCard } from '@/lib/use-anchored-card'
import { useLockPageScroll } from '@/lib/use-lock-page-scroll'
import type { Interval } from '@/lib/admin-duty-coverage'
import type { DayBlock, EventShortlist, FreedSlotNotice, OpeningClosingSummary, StaffDay } from '@/lib/admin-duty-day'
import { draftDutySlot, dutyTimeChoices, fitDutyTimes, MAX_DUTY_MINUTES, minimumDutyMinutes } from '@/lib/admin-duty-day'

type DutyResponse = {
  date: string
  hours: Interval | null
  duties: { id: string; name: string }[]
  staff: StaffDay[]
  dutiesReadable: boolean
  opening?: OpeningClosingSummary
  closing?: OpeningClosingSummary
  cancellations?: FreedSlotNotice[]
  events?: EventShortlist[]
  error?: string
}
const toMinutes = (clock: string) => Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3, 5))
/** Step the board by whole days without drifting across a timezone. */
const shiftDate = (value: string, days: number) => new Date(Date.parse(`${value}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10)

/** Placements are held on the board until Save changes commits the staged batch. */
export default function AdminDutiesPage() {
  const [tenant, setTenant] = useState('')
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10))
  const [data, setData] = useState<DutyResponse | null>(null)
  const [drafts, setDrafts] = useState<(DraftDuty & { date: string; startsAt: string; notes: string; scope: 'future' | 'occurrence' })[]>([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [pendingRequestsCount, setPendingRequestsCount] = useState(0)
  /** The day read by person, by duty, cover shortlists, or parent lesson change requests. */
  const [groupBy, setGroupBy] = useState<'person' | 'duty' | 'cover' | 'requests'>('person')
  useEffect(() => { setTenant(getActiveTenantId()) }, [])
  const load = useCallback(async (signal?: AbortSignal) => {
    if (!tenant) return
    try {
      const response = await fetch(`/api/academy/admin-duties?tenant=${encodeURIComponent(tenant)}&date=${date}`, { cache: 'no-store', signal })
      const body = await response.json()
      if (!response.ok) throw new Error(body?.error || 'Duties could not be loaded.')
      setData(body); setError('')
    } catch (cause) {
      if (signal?.aborted) return
      setError(cause instanceof Error ? cause.message : 'Duties could not be loaded.')
    }
  }, [tenant, date])
  useEffect(() => {
    const controller = new AbortController()
    void load(controller.signal)
    return () => controller.abort()
  }, [load])
  /**
   * The card beside a duty. A saved duty carries its assignment so it can be changed; a new placement
   * carries only its staged key, because it is not on the board yet. Fields are read-only until Edit is
   * pressed; the details are writable either way.
   */
  type Card = {
    /** The block the card follows, once it exists. */
    element: HTMLElement | null
    /** Where the card starts, before there is anything to measure. */
    initial?: { top: number; left: number }
    /** The free stretch this placement lives in: the only times its start and end may take. */
    slot: { from: number; to: number }
    block?: DayBlock
    draftKey?: string
    dutyId: string
    startsAt: string
    endsAt: string
    scope: 'future' | 'occurrence'
    notes: string
  }
  const [card, setCard] = useState<Card | null>(null)
  const [editingFields, setEditingFields] = useState(false)
  const [pickingDuty, setPickingDuty] = useState(false)
  const cardRef = useRef<HTMLDivElement>(null)
  /** The staged block a new card follows, found by key once it renders. */
  const [draftAnchor, setDraftAnchor] = useState<{ key: string; element: HTMLElement } | null>(null)
  // A newly placed duty is anchored by its key: the gap it filled is gone by the time it renders.
  useLayoutEffect(() => {
    const key = card?.draftKey
    const element = key ? document.querySelector<HTMLElement>(`[data-draft-key="${key}"]`) : null
    setDraftAnchor(key && element ? { key, element } : null)
  }, [card?.draftKey])
  const draftBlock = draftAnchor?.key === card?.draftKey ? draftAnchor?.element ?? null : null
  const cardAt = useAnchoredCard(card?.element ?? draftBlock, DUTY_CARD_WIDTH, DUTY_CARD_HEIGHT, card?.initial ?? null)
  // The card belongs to a block, so the board holds still while it is open.
  useLockPageScroll(Boolean(card))
  const clockOf = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`
  const openEditor = (block: DayBlock, element: HTMLElement, slot: { from: number; to: number }) => {
    if (!block.assignmentId) return
    setEditingFields(false)
    setCard({ element, block, slot, dutyId: block.dutyId || '', startsAt: clockOf(block.from), endsAt: clockOf(block.to), notes: block.notes || '', scope: block.repeat === 'weekly' ? 'future' : 'occurrence' })
  }
  const closeCard = () => { setCard(null); setEditingFields(false); setPickingDuty(false) }
  // Tapping the board puts the card away, so a stale one can never sit on top of a new selection.
  useEffect(() => {
    if (!card) return
    const away = (event: PointerEvent) => { if (!cardRef.current?.contains(event.target as Node)) closeCard() }
    document.addEventListener('pointerdown', away)
    return () => document.removeEventListener('pointerdown', away)
  }, [card])
  /** A staged placement opens straight into its fields: nothing is saved yet, so swapping is the point. */
  const openDraftCard = (key: string, element: HTMLElement, slot: { from: number; to: number }) => {
    const draft = drafts.find(item => item.key === key)
    if (!draft) return
    setEditingFields(true)
    setCard({ element, slot, draftKey: key, dutyId: draft.dutyId, startsAt: draft.startsAt, endsAt: clockOf(draft.to), notes: draft.notes, scope: draft.scope })
  }
  const minimum = minimumDutyMinutes(card?.dutyId ?? '')
  const choices = card ? dutyTimeChoices(card.slot, toMinutes(card.startsAt), minimum) : null
  const fittingDuties = card ? data?.duties.filter(duty => duty.id === card.dutyId || fitDutyTimes(card.slot, toMinutes(card.startsAt), toMinutes(card.endsAt), duty.id)) ?? [] : []
  const writeTimes = (from: number, to: number) => {
    if (!card || !dutyTimeChoices(card.slot, from, minimum).ends.includes(to)) return
    const startsAt = clockOf(from)
    setCard({ ...card, startsAt, endsAt: clockOf(to) })
    if (card.draftKey) setDrafts(list => list.map(item => item.key === card.draftKey ? { ...item, from, to, startsAt } : item))
  }
  const setStart = (value: string) => {
    if (!card) return
    const from = toMinutes(value)
    const { ends } = dutyTimeChoices(card.slot, from, minimum)
    const end = toMinutes(card.endsAt)
    const to = ends.includes(end) ? end : end < from + minimum ? ends[0] : ends.at(-1)
    if (to !== undefined) writeTimes(from, to)
  }
  const pickDuty = (duty: CalendarDuty) => {
    if (!card) return
    if (duty.id === card.dutyId) { setPickingDuty(false); return }
    const fit = fitDutyTimes(card.slot, toMinutes(card.startsAt), toMinutes(card.endsAt), duty.id)
    if (!fit) return
    const startsAt = clockOf(fit.from)
    setCard({ ...card, dutyId: duty.id, startsAt, endsAt: clockOf(fit.to) })
    if (card.draftKey) setDrafts(list => list.map(item => item.key === card.draftKey ? { ...item, ...fit, startsAt, dutyId: duty.id, dutyName: duty.name } : item))
    setPickingDuty(false)
  }
  const writeScope = (scope: Card['scope']) => {
    if (!card) return
    setCard({ ...card, scope })
    if (card.draftKey) setDrafts(list => list.map(item => item.key === card.draftKey ? { ...item, scope } : item))
  }
  /** Details are written whatever the mode: on a staged placement now, on a saved duty by its Save. */
  const writeDetails = (notes: string) => {
    if (!card) return
    setCard({ ...card, notes })
    if (card.draftKey) setDrafts(list => list.map(item => item.key === card.draftKey ? { ...item, notes } : item))
  }
  // Placements are held here until Save; nothing touches the database on assignment. A new placement
  // opens the same card a saved duty does, so its details can be written straight away.
  const assign = (duty: CalendarDuty, staffId: string, startsAt: string, minutes: number, initial: { top: number; left: number }, slot: { from: number; to: number }) => {
    setError('')
    const key = crypto.randomUUID()
    setDrafts(list => [...list, { key, date, dutyId: duty.id, dutyName: duty.name, staffId, startsAt, from: toMinutes(startsAt), to: toMinutes(startsAt) + minutes, notes: '', slot, scope: 'occurrence' }])
    setEditingFields(true)
    // The card takes over where the list was, then follows the block it just created.
    setCard({ element: null, initial, slot, draftKey: key, dutyId: duty.id, startsAt, endsAt: clockOf(toMinutes(startsAt) + minutes), scope: 'occurrence', notes: '' })
  }
  const removeDraft = (key: string) => setDrafts(list => list.filter(item => item.key !== key))
  // The card and both resize handles use the same gap boundaries.
  const resizeDraft = (key: string, edge: 'from' | 'to', value: number) => setDrafts(list => list.map(item => {
    if (item.key !== key) return item
    const same = list.filter(other => other.key !== key && other.date === item.date && other.staffId === item.staffId)
    const gaps = data?.staff.find(person => person.id === item.staffId)?.gaps ?? []
    const slot = draftDutySlot(item, gaps, same)
    if (!slot) return item
    const minimum = minimumDutyMinutes(item.dutyId)
    if (edge === 'to') return { ...item, to: Math.max(item.from + minimum, Math.min(value, slot.to, item.from + MAX_DUTY_MINUTES)) }
    const from = Math.max(slot.from, item.to - MAX_DUTY_MINUTES, Math.min(value, item.to - minimum))
    return { ...item, from, startsAt: clockOf(from) }
  }))
  const moveDraft = (key: string, staffId: string, from: number, minutes: number, slot: Interval) => setDrafts(list => list.map(item => {
    if (item.key !== key) return item
    return { ...item, staffId, from, to: from + minutes, startsAt: clockOf(from), slot }
  }))
  const timeOptions = (values: number[], current: string) => [...new Set([...values, toMinutes(current)])].sort((a, b) => a - b)
    .map(value => <option key={value} value={clockOf(value)}>{clockOf(value)}</option>)
  const saveEdit = async () => {
    if (!card?.block || busy) return
    const from = toMinutes(card.startsAt)
    const to = toMinutes(card.endsAt)
    const minutes = to - from
    if ((from !== card.block.from || to !== card.block.to || card.dutyId !== card.block.dutyId) && !dutyTimeChoices(card.slot, from, minimum).ends.includes(to)) {
      setError('Choose times within the available gap.'); return
    }
    setBusy(true)
    try {
      const response = await fetch(`/api/academy/admin-duties?tenant=${encodeURIComponent(tenant)}`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ assignmentId: card.block.assignmentId, date, scope: card.scope, dutyId: card.dutyId,
          startsAt: card.startsAt, durationMinutes: minutes, notes: card.notes, reason: `Edited on the duty board for ${date}` }),
      })
      const body = await response.json().catch(() => null)
      if (!response.ok) throw new Error(body?.error || 'The duty was not changed.')
      closeCard(); setError(''); await load()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The duty was not changed.')
    } finally { setBusy(false) }
  }
  const deleteEdit = async () => {
    if (!card?.block || busy) return
    setBusy(true)
    try {
      const response = await fetch(`/api/academy/admin-duties?tenant=${encodeURIComponent(tenant)}`, {
        method: 'DELETE', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ assignmentId: card.block.assignmentId, date, scope: card.scope, reason: `Removed on the duty board for ${date}` }),
      })
      const body = await response.json().catch(() => null)
      if (!response.ok) throw new Error(body?.error || 'The duty was not removed.')
      closeCard(); setError(''); await load()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The duty was not removed.')
    } finally { setBusy(false) }
  }
  const save = async () => {
    if (busy || !drafts.length) return
    setBusy(true)
    const failed: string[] = []
    const saved = new Set<string>()
    for (const item of drafts) {
      try {
        const response = await fetch(`/api/academy/admin-duties?tenant=${encodeURIComponent(tenant)}`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ dutyId: item.dutyId, dutyName: item.dutyName, personId: item.staffId, locationId: '', date: item.date, startsAt: item.startsAt, durationMinutes: item.to - item.from, notes: item.notes, repeat: item.scope === 'future' ? 'weekly' : 'once', reason: `Placed on the duty board for ${item.date}` }),
        })
        if (!response.ok) {
          const body = await response.json().catch(() => null)
          failed.push(`${item.dutyName} on ${item.date} at ${item.startsAt}: ${body?.error || 'not saved'}`)
        } else saved.add(item.key)
      } catch {
        failed.push(`${item.dutyName} on ${item.date} at ${item.startsAt}: not saved`)
      }
    }
    await load()
    setDrafts(list => list.filter(item => !saved.has(item.key)))
    if (failed.length) setError(failed[0])
    setBusy(false)
  }
  return <PageContainer>
    <PageHeader title="Admin calendar" right={data ? <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
      <span style={{ fontSize: 13, color: 'var(--setup-muted, #6b7280)' }}>
        {drafts.length ? `${drafts.length} unsaved ${drafts.length === 1 ? 'change' : 'changes'} · ${new Set(drafts.map(item => item.date)).size} ${new Set(drafts.map(item => item.date)).size === 1 ? 'day' : 'days'}` : 'Everything shown is saved'}
      </span>
      <Button type="button" variant="secondary" disabled={!drafts.length || busy} onClick={() => { setDrafts([]); setError('') }}>Discard</Button>
      <Button type="button" variant="primary" disabled={!drafts.length || busy} onClick={save}>
        {busy ? 'Saving…' : 'Save changes'}
      </Button>
    </div> : undefined} />
    {error && <Notice variant="error">{error}</Notice>}
    {!error && !data && <Notice>Loading duties…</Notice>}
    {data && <>
      {/* The editor is a card beside the duty it belongs to, the same way the main calendar opens its
          block details — the board stays exactly where it was while you edit. */}
      {card && (cardAt || card.initial) && createPortal(<div ref={cardRef} role="dialog" aria-label={pickingDuty ? 'Choose a duty' : `${card.block ? 'Duty' : 'New duty'} ${card.startsAt}–${card.endsAt}`} tabIndex={-1}
        onKeyDown={event => { if (event.key === 'Escape') closeCard() }}
        className={styles.editor} style={cardAt ?? card.initial}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
          {card.block && editingFields ? <Select aria-label="Duty" value={card.dutyId} disabled={busy} onChange={event => {
            const duty = fittingDuties.find(item => item.id === event.target.value)
            if (duty) pickDuty(duty)
          }}>
            {!fittingDuties.some(item => item.id === card.dutyId) && <option value={card.dutyId}>{card.block.label}</option>}
            {fittingDuties.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </Select> : <strong style={{ fontSize: 15 }}>{pickingDuty ? 'Choose a duty' : data.duties.find(item => item.id === card.dutyId)?.name || card.block?.label || 'Duty'}</strong>}
          {card.block && !editingFields && <Button type="button" variant="secondary" size="sm" style={{ marginLeft: 'auto' }} onClick={() => setEditingFields(true)} disabled={busy}>Edit</Button>}
          <button type="button" onClick={closeCard} aria-label="Close"
            style={{ marginLeft: 'auto', border: 0, background: 'none', cursor: 'pointer', font: 'inherit', fontSize: 16, lineHeight: 1, color: 'var(--setup-muted, #6b7280)', padding: '0 4px' }}>×</button>
        </div>
        {pickingDuty ? <DutyChoices duties={fittingDuties} onPick={pickDuty} /> : <>
          <div style={{ display: 'grid', gap: 12 }}>
            {editingFields ? <div className={styles.timeFields}>
              <Select label="Starts" value={card.startsAt} onChange={event => setStart(event.target.value)}>
                {timeOptions(choices?.starts ?? [], card.startsAt)}
              </Select>
              <Select label="Ends" value={card.endsAt} onChange={event => writeTimes(toMinutes(card.startsAt), toMinutes(event.target.value))}>
                {timeOptions(choices?.ends ?? [], card.endsAt)}
              </Select>
            </div> : <div className={styles.timeFields}>
              <DetailField label="Starts" value={card.startsAt} />
              <DetailField label="Ends" value={card.endsAt} />
            </div>}
            <Input label="Details" value={card.notes} onChange={event => writeDetails(event.target.value)} />
            {editingFields && <Select label="Applies to" value={card.scope} onChange={event => writeScope(event.target.value === 'occurrence' ? 'occurrence' : 'future')}>
              <option value="occurrence">This week</option>
              <option value="future">Ongoing every week</option>
            </Select>}
          </div>
        </>}
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 14, flexWrap: 'wrap' }}>
          {pickingDuty ? <Button type="button" variant="secondary" onClick={() => setPickingDuty(false)}>Cancel</Button>
            : card.draftKey ? <>
              <Button type="button" variant="secondary" onClick={() => setPickingDuty(true)}>Back</Button>
              <Button type="button" variant="primary" onClick={closeCard}>Save</Button>
            </> : editingFields ? <>
              <Button type="button" variant="primary" onClick={saveEdit} disabled={busy}>Save changes</Button>
              <Button type="button" variant="destructive" onClick={deleteEdit} disabled={busy}>Delete</Button>
              <Button type="button" variant="secondary" onClick={closeCard} disabled={busy}>Cancel</Button>
            </> : <>
              {card.block && card.notes !== (card.block.notes || '') && <Button type="button" variant="primary" onClick={saveEdit} disabled={busy}>Save changes</Button>}
            </>}
        </div>
      </div>, document.body)}
      {/* The same scroller as the main calendar: arrows for single days, the date itself, and Today as a
          jump back rather than a third step. */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 16 }}>
        <Tabs<'person' | 'duty' | 'cover' | 'requests'> variant="prominent" controlSize="toolbar" ariaLabel="View" activeKey={groupBy} onChange={key => { closeCard(); setGroupBy(key) }}
          items={[
            { key: 'person', label: 'Person' },
            { key: 'duty', label: 'Duty' },
            { key: 'cover', label: 'Cover' },
            { key: 'requests', label: pendingRequestsCount > 0 ? `Requests (${pendingRequestsCount})` : 'Requests' },
          ]} />
        {groupBy !== 'requests' && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginLeft: 'auto' }}>
            <Button type="button" variant="ghost" size="sm" aria-label="Previous day" onClick={() => setDate(shiftDate(date, -1))}><ChevronLeft size={18} /></Button>
            <Button type="button" variant="ghost" size="sm" aria-label="Next day" onClick={() => setDate(shiftDate(date, 1))}><ChevronRight size={18} /></Button>
            <div style={{ width: 132 }}>
              <Input type="date" aria-label="Calendar date" value={date} onChange={event => { if (event.target.value) setDate(event.target.value) }} />
            </div>
            <Button type="button" variant="secondary" size="sm" disabled={date === new Date().toISOString().slice(0, 10)} onClick={() => setDate(new Date().toISOString().slice(0, 10))}>Today</Button>
          </div>
        )}
      </div>
      {groupBy === 'requests' ? (
        <LessonChangeRequestsPanel tenant={tenant} onPendingCountChange={setPendingRequestsCount} onResolved={() => void load()} />
      ) : groupBy === 'cover' ? (
        <AdminDutyCoverView
          hours={data.hours}
          staff={data.staff}
          duties={data.duties}
          opening={data.opening ?? { dutyId: null, dutyName: 'Opening', window: null, coveredBy: [], verdicts: [] }}
          closing={data.closing ?? { dutyId: null, dutyName: 'Closing', window: null, coveredBy: [], verdicts: [] }}
          cancellations={data.cancellations ?? []}
          events={data.events ?? []}
          onStageCover={(duty, staffId, win, note) => {
            setError('')
            const key = crypto.randomUUID()
            const startsAt = clockOf(win.from)
            setDrafts(list => [...list, {
              key,
              date,
              dutyId: duty.id,
              dutyName: duty.name,
              staffId,
              startsAt,
              from: win.from,
              to: win.to,
              notes: note || '',
              slot: win,
              scope: 'occurrence',
            }])
          }}
          busy={busy}
        />
      ) : (
        <AdminDutyCalendar hours={data.hours} staff={data.staff} duties={data.duties} groupBy={groupBy}
          drafts={drafts.filter(item => item.date === date)} onAssign={assign} onRemoveDraft={removeDraft} onResizeDraft={resizeDraft} onMoveDraft={moveDraft} onEditDuty={openEditor} onEditDraft={openDraftCard} onChooseStart={closeCard} busy={busy} />
      )}
    </>}
  </PageContainer>
}


