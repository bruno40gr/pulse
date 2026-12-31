'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { CalendarBookingBlock } from '@/components/enrollment/CalendarBookingBlock'
import { CalendarTimeGrid } from '@/components/enrollment/CalendarTimeGrid'
import { formatInterval, type Interval } from '@/lib/admin-duty-coverage'
import { emptyTextStyle } from '@/components/ui/EmptyState'
import type { DayBlock, StaffDay } from '@/lib/admin-duty-day'
import { DUTY_STEP, draftDutySlot, dutiesByColumn, dutyGridRange, freeRanges, MAX_DUTY_MINUTES, minimumDutyMinutes, placementInGap } from '@/lib/admin-duty-day'
import { useAnchoredCard } from '@/lib/use-anchored-card'
import { useLockPageScroll } from '@/lib/use-lock-page-scroll'
import styles from './AdminDutyCalendar.module.css'

export type CalendarDuty = { id: string; name: string }
/** A placement waiting to be saved: it is shown on the board but nothing is written yet. */
export type DraftDuty = { key: string; staffId: string; dutyId: string; dutyName: string; from: number; to: number; slot: Interval }
export const DUTY_CARD_WIDTH = 340
export const DUTY_CARD_HEIGHT = 380

export function DutyChoices({ duties, onPick }: { duties: readonly CalendarDuty[]; onPick: (duty: CalendarDuty) => void }) {
  return <div className={styles.choices}>
    {duties.map(duty => <button key={duty.id} type="button" className={styles.choose} onClick={() => onPick(duty)}>{duty.name}</button>)}
  </div>
}
const clock = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`
/** Minutes already committed that day, so the busiest teacher is leftmost. */
const load = (person: StaffDay) => person.blocks.reduce((total, block) => total + (block.to - block.from), 0)
const presence = (person: StaffDay) => person.windows.length
  ? [...person.windows].sort((a, b) => a.from - b.from).map(window => `${clock(window.from)}–${clock(window.to)}`).join(', ')
  : 'No hours set'
/** One row of the grid is ten minutes, the smallest step a duty can take. */
const SLOT_MINUTES = DUTY_STEP
/** Taller than the ten minutes it represents, so a ten-minute duty can still be grabbed and clicked. */
const SLOT_HEIGHT = 26
/** How far a pointer must travel before a press counts as a drag rather than a click. */
const DRAG_THRESHOLD = 4

/**
 * One day, one column per staff member: lessons solid, duties hatched, required breaks solid and
 * unavailable. A duty can be placed two ways — pick a card first and every gap offers it, or click a
 * gap with nothing picked and choose from the list that opens there.
 */
export default function AdminDutyCalendar({ hours, staff, duties, drafts, onAssign, onRemoveDraft, onResizeDraft, onMoveDraft, onEditDuty, onEditDraft, onChooseStart, groupBy = 'person', busy }: {
  hours: Interval | null
  staff: readonly StaffDay[]
  duties: readonly CalendarDuty[]
  /** Placements made on this board that have not been saved yet. */
  drafts: readonly DraftDuty[]


  /** Putting a duty on the board: a new placement, and where its card should open. */
  onAssign: (duty: CalendarDuty, staffId: string, startsAt: string, minutes: number, initial: { top: number; left: number }, slot: { from: number; to: number }) => void
  onRemoveDraft: (key: string) => void
  /** Drag a placement's top or bottom edge; the new length snaps to ten minutes. */
  onResizeDraft: (key: string, edge: 'from' | 'to', value: number) => void
  /** Move a placement to another person or time. */
  onMoveDraft: (key: string, staffId: string, from: number, minutes: number, slot: Interval) => void
  /** A gap was clicked to place a duty: only one card at a time belongs on the board. */
  onChooseStart: () => void
  /** A staged placement was clicked: open its card, where its duty, time and details can be changed. */
  onEditDraft: (key: string, element: HTMLElement, slot: { from: number; to: number }) => void
  /** Open the editor for a duty that is already scheduled, as a card beside its block. */
  onEditDuty: (block: DayBlock, element: HTMLElement, slot: { from: number; to: number }) => void
  /** Read the day by person (who is working) or by duty (who is covering it). */
  groupBy?: 'person' | 'duty'
  busy?: boolean
}) {
  const [choosing, setChoosing] = useState<{ staffId: string; from: number; to: number; element: HTMLElement } | null>(null)
  const chooserRef = useRef<HTMLDivElement>(null)
  // Picking a duty means committing to one of these, so the board does not move while it is open.
  useLockPageScroll(Boolean(choosing))
  // Clicking anywhere else puts the list away: one card on the board at a time.
  useEffect(() => {
    if (!choosing) return
    const away = (event: PointerEvent) => { if (!chooserRef.current?.contains(event.target as Node)) setChoosing(null) }
    document.addEventListener('pointerdown', away)
    return () => document.removeEventListener('pointerdown', away)
  }, [choosing])
  const gridRef = useRef<HTMLDivElement>(null)
  /** The card follows the block it belongs to, including when the board scrolls sideways. */
  const chooserAt = useAnchoredCard(choosing?.element ?? null, DUTY_CARD_WIDTH, DUTY_CARD_HEIGHT)
  const dayStart = hours?.from ?? 12 * 60
  const dayEnd = hours?.to ?? 21 * 60
  // A duty can start before the school opens (an 08:30 opening), and a negative grid row is invalid, so
  // the browser drops the block wherever it likes — on top of a lesson. The grid starts at the earliest
  // thing in any column instead.
  const gridStart = useMemo(() => Math.min(dayStart, ...staff.flatMap(person => [...person.blocks.map(block => block.from), ...person.windows.map(window => window.from)])), [dayStart, staff])
  const gridEnd = useMemo(() => Math.max(dayEnd, ...staff.flatMap(person => [...person.blocks.map(block => block.to), ...person.windows.map(window => window.to)])), [dayEnd, staff])
  const times = useMemo(() => Array.from({ length: Math.max(1, Math.ceil((gridEnd - gridStart) / DUTY_STEP)) }, (_, index) => clock(gridStart + index * DUTY_STEP)), [gridStart, gridEnd])
  // Busiest teacher first, so the people most likely to need cover are not off-screen.
  const ordered = useMemo(() => [...staff].sort((a, b) => load(b) - load(a) || a.name.localeCompare(b.name)), [staff])
  // The same day read by duty: one column each, empty ones included.
  const columns = useMemo(() => dutiesByColumn(staff, duties), [staff, duties])
  /** One row is ten minutes, so a block's position is its start and its height is its length. */
  const row = (from: number) => Math.max(1, Math.floor((from - gridStart) / SLOT_MINUTES) + 1)
  const span = (from: number, to: number) => Math.max(1, Math.round((to - from) / SLOT_MINUTES))
  const place = (target: CalendarDuty, staffId: string, from: number, minutes: number, initial: { top: number; left: number }, slot: { from: number; to: number }) => {
    onAssign(target, staffId, clock(from), minutes, initial, slot)
    setChoosing(null)
  }
  // A gap can hold several duties: each one starts where the previous one ends.
  /** The earliest free start in a gap; the placement then covers the rest of it, in ten-minute steps. */
  const fillFrom = (staffId: string, from: number, to: number) => placementInGap(drafts.filter(item => item.staffId === staffId), from, to, DUTY_STEP)
  const [dragging, setDragging] = useState<{ key: string; edge: 'from' | 'to'; startY: number; startFrom: number; startTo: number } | null>(null)
  /** A placement in hand: one already on the board, being moved. */
  const [drag, setDrag] = useState<{ kind: 'draft'; key: string; minutes: number } | null>(null)
  /** The press that may become a drag; nothing moves until the pointer travels this far. */
  const gesture = useRef<{ key: string; x: number; y: number; minutes: number } | null>(null)
  const moving = useRef(false)
  const [ghost, setGhost] = useState({ x: 0, y: 0 })
  /** Where the card would land, so it can be shown before the drop. */
  const [preview, setPreview] = useState<{ staffId: string; start: number; minutes: number; slot: Interval } | null>(null)
  /** Each free stretch of one person's day, after the duties already staged. */
  const openRanges = (person: StaffDay, staffId: string, skipKey?: string) =>
    freeRanges(person.gaps, drafts.filter(item => item.staffId === staffId && item.key !== skipKey), DUTY_STEP)
  const savedSlot = (person: StaffDay | undefined, block: DayBlock): Interval => {
    if (!person) return { from: block.from, to: block.to }
    const taken = [...person.blocks.filter(item => item.assignmentId !== block.assignmentId || item.from !== block.from || item.kind !== 'duty'),
      ...drafts.filter(item => item.staffId === person.id)]
    // Imported duties can sit outside hours or overlap another booking. Keep their original times
    // available for notes and catalogue edits without opening up more time on either side.
    return freeRanges(person.windows, taken, DUTY_STEP).find(range => range.from <= block.from && range.to >= block.to)
      ?? { from: block.from, to: block.to }
  }
  // A drop lands near where it was released, and shrinks to fit a smaller gap rather than refusing.
  const SNAP_LIMIT = 30
  const placeAt = (person: StaffDay, want: number, requested: number, skipKey?: string) => {
    const minimum = minimumDutyMinutes(drafts.find(item => item.key === skipKey)?.dutyId ?? '')
    let best: { start: number; capacity: number; distance: number; slot: Interval } | null = null
    for (const gap of openRanges(person, person.id, skipKey)) {
      const range = dutyGridRange({ from: Math.max(gap.from, dayStart), to: Math.min(gap.to, dayEnd) })
      if (range.to - range.from < minimum) continue
      const start = Math.min(Math.max(want, range.from), range.to - minimum)
      const distance = Math.abs(start - want)
      if (!best || distance < best.distance) best = { start, capacity: range.to - start, distance, slot: range }
    }
    if (!best || best.distance > SNAP_LIMIT) return null
    const fits = Math.floor(best.capacity / DUTY_STEP) * DUTY_STEP
    return { staffId: person.id, start: best.start, minutes: Math.min(requested, fits, MAX_DUTY_MINUTES), slot: best.slot }
  }
  /** Which column and which ten-minute start a pointer is over, snapped into free time. */
  const resolveDrop = (event: React.PointerEvent, requested: number, skipKey?: string) => {
    const slots = document.elementFromPoint(event.clientX, event.clientY)?.closest('[data-day-slots]')
    const staffId = slots?.getAttribute('data-staff-id')
    const person = staffId ? ordered.find(item => item.id === staffId) : null
    if (!slots || !person) return null
    const rect = slots.getBoundingClientRect()
    const want = Math.round((gridStart + ((event.clientY - rect.top) / SLOT_HEIGHT) * SLOT_MINUTES) / DUTY_STEP) * DUTY_STEP
    return placeAt(person, want, requested, skipKey)
  }
  const trackDrag = (event: React.PointerEvent, requested: number, skipKey?: string) => {
    setGhost({ x: event.clientX, y: event.clientY })
    const next = resolveDrop(event, requested, skipKey)
    setPreview(current => current && next && current.staffId === next.staffId && current.start === next.start && current.minutes === next.minutes ? current : next)
  }
  const drop = (event: React.PointerEvent) => {
    if (!drag) return
    const target = resolveDrop(event, drag.minutes, drag.key)
    if (target) onMoveDraft(drag.key, target.staffId, target.start, target.minutes, target.slot)
    setDrag(null)
    setPreview(null)
  }
  if (!duties.length) return <p role="status" style={emptyTextStyle}>No administrative duties are set up yet.</p>
  if (!staff.length) return <p role="status" style={emptyTextStyle}>No staff are available for this day.</p>
  return <div className={styles.layout}>
    <div ref={gridRef}>
      {/* The card in hand, drawn at the size it will occupy. */}
      {drag && <div className={styles.ghost} style={{ left: ghost.x + 14, top: ghost.y + 10, height: Math.max(28, ((preview?.minutes ?? drag.minutes) / SLOT_MINUTES) * SLOT_HEIGHT) }}>
        <strong>{drafts.find(item => item.key === drag.key)?.dutyName || 'Duty'}</strong>
        <span>{preview ? `${preview.minutes} min · ${clock(preview.start)}` : `${drag.minutes} min`}</span>
      </div>}
      {groupBy === 'duty' ? <CalendarTimeGrid
        dates={columns.map(column => column.id)}
        times={times}
        label="Duty cover"
        slotHeight={SLOT_HEIGHT}
        labelEvery={30 / SLOT_MINUTES}
        minimumColumnWidth={190}
        initialScrollTime="12:00"
        renderDayHeading={key => {
          const column = columns.find(item => item.id === key)
          const hours = Math.round(((column?.covered ?? 0) / 60) * 10) / 10
          return <><strong>{column?.name || 'Duty'}</strong><span className={styles.presence}>{column?.blocks.length ? `${column.blocks.length} ${column.blocks.length === 1 ? 'block' : 'blocks'} · ${hours} h` : 'Nobody'}</span></>
        }}
        renderDay={key => {
          const column = columns.find(item => item.id === key)
          if (!column) return null
          // Reading cover, not placing it: a duty column has no gaps to fill, because a placement always
          // belongs to a person. Click a block to edit it, or use the Person view to add one.
          return <div className={styles.daySlots} data-duty-slots="" data-duty-id={key} style={{ gridTemplateRows: `repeat(${times.length}, var(--calendar-slot-height))` }}>
            {column.blocks.map((block, index) => block.assignmentId
              ? <button key={`${key}-${index}`} type="button" className={`${styles.dutyBlock} ${styles.dutyEditable}`}
                  onClick={event => onEditDuty(block, event.currentTarget, savedSlot(staff.find(person => person.id === block.personId), block))}
                  aria-label={`${column.name} by ${block.personName} at ${clock(block.from)}`}
                  style={{ gridRow: `${row(block.from)} / span ${span(block.from, block.to)}`, gridColumn: 1 }}>
                  {block.personName}
                </button>
              : <CalendarBookingBlock key={`${key}-${index}`} className={styles.dutyBlock}
                  style={{ gridRow: `${row(block.from)} / span ${span(block.from, block.to)}`, gridColumn: 1 }}>
                  {block.personName}
                </CalendarBookingBlock>)}
            {drafts.filter(item => item.dutyId === key).map(item => <div key={item.key} role="group"
              aria-label={`Unsave ${item.dutyName} for ${staff.find(person => person.id === item.staffId)?.name || 'staff'} at ${clock(item.from)}`}
              className={styles.draftBlock} style={{ gridRow: `${row(item.from)} / span ${span(item.from, item.to)}`, gridColumn: 1 }}>
              <button type="button" className={styles.draftRemove} onClick={() => onRemoveDraft(item.key)} aria-label={`Remove ${item.dutyName}`}>×</button>
              <span>{staff.find(person => person.id === item.staffId)?.name || 'Unassigned'}</span>
              {item.to - item.from >= 30 && <span className={styles.draftLength}>{item.to - item.from} min</span>}
            </div>)}
          </div>
        }}
      /> : <CalendarTimeGrid
        dates={ordered.map(person => person.id)}
        times={times}
        label="Staff day"
        slotHeight={SLOT_HEIGHT}
        labelEvery={30 / SLOT_MINUTES}
        minimumColumnWidth={170}
        initialScrollTime="12:00"
        renderDayHeading={key => {
          const person = ordered.find(item => item.id === key)
          return <><strong>{person?.name || 'Staff'}</strong>{person && <span className={styles.presence}>{presence(person)}</span>}</>
        }}
        renderDay={key => {
          const person = ordered.find(item => item.id === key)
          if (!person) return null
          // One column per person, no lane splitting: two people's blocks never share a moment.
          // Everything outside their windows is striped — including the gap between two windows, which is
          // what made an 08:30 opening look joined to a 16:00 teaching day.
          const holes: Interval[] = []
          const windows = [...person.windows].sort((a, b) => a.from - b.from)
          if (!windows.length) holes.push({ from: gridStart, to: gridEnd })
          else {
            let cursor = gridStart
            for (const window of windows) {
              if (window.from > cursor) holes.push({ from: cursor, to: window.from })
              cursor = Math.max(cursor, window.to)
            }
            if (cursor < gridEnd) holes.push({ from: cursor, to: gridEnd })
          }
          const open = choosing?.staffId === key ? choosing : null
          return <div className={styles.daySlots} data-day-slots="" data-staff-id={key} style={{ gridTemplateRows: `repeat(${times.length}, var(--calendar-slot-height))` }}>
            {/* Time they are not here is striped, so an empty stretch is never read as free. */}
            {holes.map(hole => <div key={`${key}-hole-${hole.from}`} aria-hidden className={styles.offHours}
              style={{ gridRow: `${row(hole.from)} / span ${span(hole.from, hole.to)}`, gridColumn: 1 }} />)}
            {openRanges(person, key).map(gap => {
              const start = Math.max(gap.from, dayStart)
              const end = Math.min(gap.to, dayEnd)
              if (!duties.some(duty => placementInGap([], start, end, DUTY_STEP, minimumDutyMinutes(duty.id)))) return null
              const freed = person.freedSlots?.find(slot => slot.from < end && start < slot.to)
              const freedTag = freed ? (freed.late ? 'Late cancellation' : 'Cancelled lesson') : null
              return <button key={`${key}-gap-${gap.from}`} type="button" className={freed ? `${styles.gap} ${styles.gapFreed}` : styles.gap} disabled={busy}
                aria-label={`${person.name} free ${formatInterval({ from: start, to: end })}${freed ? ` (${freed.reason})` : ''}`}
                title={freed ? freed.reason : undefined}
                onClick={event => {
                  onChooseStart()
                  setChoosing({ staffId: key, from: start, to: end, element: event.currentTarget })
                }}
                style={{ gridRow: `${row(start)} / span ${span(start, end)}`, gridColumn: 1 }}>
                {freedTag ? `Add duty · ${freedTag}` : 'Add duty'}
              </button>
            })}
            {/* Where the card in hand would land. */}
            {preview && preview.staffId === key && <div aria-hidden className={styles.preview}
              style={{ gridRow: `${row(preview.start)} / span ${span(preview.start, preview.start + preview.minutes)}`, gridColumn: 1 }}>
              {preview.minutes} min
            </div>}
            {person.blocks.map((block, index) => <span key={`${key}-block-${index}`} style={{ display: 'contents' }}>
              {block.kind === 'duty' && block.assignmentId
                ? <button type="button" className={`${styles.dutyBlock} ${styles.dutyEditable}`} onClick={event => onEditDuty(block, event.currentTarget, savedSlot(person, block))}
                    aria-label={`Edit ${block.label} at ${clock(block.from)}`}
                    style={{ gridRow: `${row(block.from)} / span ${span(block.from, block.to)}`, gridColumn: 1 }}>
                    {block.label}
                  </button>
                : <CalendarBookingBlock blocked={block.kind === 'lesson'}
                    className={block.kind === 'lesson' ? styles.lessonBlock : block.kind === 'duty' ? styles.dutyBlock : block.kind === 'break' ? (block.conflict ? `${styles.breakBlock} ${styles.breakConflict}` : styles.breakBlock) : undefined}
                    style={{ gridRow: `${row(block.from)} / span ${span(block.from, block.to)}`, gridColumn: 1 }}>
                    {block.label}
                  </CalendarBookingBlock>}
            </span>)}
            {/* Unsaved placements sit where they will land, outlined, until Save is pressed. */}
            {drafts.filter(item => item.staffId === key).map(item => <div key={item.key} role="group" data-draft-key={item.key}
              aria-label={`${item.dutyName} at ${clock(item.from)}, not saved yet. Click to change it, drag to move it, drag either edge to change its length`}
              className={`${styles.draftBlock} ${drag?.kind === 'draft' && drag.key === item.key ? styles.draftMoving : ''}`}
              style={{ gridRow: `${row(item.from)} / span ${span(item.from, item.to)}`, gridColumn: 1 }}
              onPointerDown={event => {
                if ((event.target as HTMLElement).closest('[data-no-drag]')) return
                event.currentTarget.setPointerCapture(event.pointerId)
                // Pressing is not dragging: a click must leave the placement exactly where it is.
                gesture.current = { key: item.key, x: event.clientX, y: event.clientY, minutes: item.to - item.from }
                moving.current = false
              }}
              onPointerMove={event => {
                const start = gesture.current
                if (!start || start.key !== item.key) return
                if (!moving.current) {
                  if (Math.abs(event.clientX - start.x) < DRAG_THRESHOLD && Math.abs(event.clientY - start.y) < DRAG_THRESHOLD) return
                  moving.current = true
                  setGhost({ x: event.clientX, y: event.clientY })
                  setDrag({ kind: 'draft', key: item.key, minutes: start.minutes })
                }
                trackDrag(event, start.minutes, item.key)
              }}
              onPointerUp={event => {
                const start = gesture.current
                const moved = moving.current
                gesture.current = null
                moving.current = false
                // Only a press that began on the block itself counts; a resize grip or the × does not.
                if (!start) return
                if (moved) { drop(event); return }
                // A click opens the card: this is where the duty is swapped or the details written.
                const slot = draftDutySlot(item, person.gaps, drafts.filter(other => other.staffId === key && other.key !== item.key))
                onEditDraft(item.key, event.currentTarget, slot ?? { from: item.from, to: item.to })
              }}
              onPointerCancel={() => { gesture.current = null; moving.current = false; setDrag(null); setPreview(null) }}>
              <button type="button" data-no-drag className={styles.draftRemove}
                onPointerDown={event => event.stopPropagation()}
                onClick={() => onRemoveDraft(item.key)} aria-label={`Remove ${item.dutyName}`}>×</button>
              <span>{item.dutyName}</span>
              {item.to - item.from >= 30 && <span className={styles.draftLength}>{item.to - item.from} min</span>}
              <span className={`${styles.resizeHandle} ${styles.resizeTop}`} data-no-drag role="separator" aria-label="Drag to change when it starts"
                onPointerDown={event => {
                  event.preventDefault()
                  event.stopPropagation()
                  event.currentTarget.setPointerCapture(event.pointerId)
                  setDragging({ key: item.key, edge: 'from', startY: event.clientY, startFrom: item.from, startTo: item.to })
                }}
                onPointerMove={event => {
                  if (!dragging || dragging.key !== item.key || dragging.edge !== 'from') return
                  const delta = Math.round(((event.clientY - dragging.startY) * (SLOT_MINUTES / SLOT_HEIGHT)) / DUTY_STEP) * DUTY_STEP
                  const from = Math.min(dragging.startTo - DUTY_STEP, dragging.startFrom + delta)
                  if (from !== item.from) onResizeDraft(item.key, 'from', from)
                }}
                onPointerUp={() => setDragging(null)}
                onPointerCancel={() => setDragging(null)} />
              <span className={styles.resizeHandle} data-no-drag role="separator" aria-label="Drag to change length"
                onPointerDown={event => {
                  event.preventDefault()
                  event.stopPropagation()
                  event.currentTarget.setPointerCapture(event.pointerId)
                  setDragging({ key: item.key, edge: 'to', startY: event.clientY, startFrom: item.from, startTo: item.to })
                }}
                onPointerMove={event => {
                  if (!dragging || dragging.key !== item.key || dragging.edge !== 'to') return
                  const delta = Math.round(((event.clientY - dragging.startY) * (SLOT_MINUTES / SLOT_HEIGHT)) / DUTY_STEP) * DUTY_STEP
                  const to = Math.max(dragging.startFrom + DUTY_STEP, dragging.startTo + delta)
                  if (to !== item.to) onResizeDraft(item.key, 'to', to)
                }}
                onPointerUp={() => setDragging(null)}
                onPointerCancel={() => setDragging(null)} />
            </div>)}
            {open && <div aria-hidden className={styles.choosingOutline}
              style={{ gridRow: `${row(Math.max(open.from, dayStart))} / span ${span(Math.max(open.from, dayStart), Math.min(open.to, dayEnd))}`, gridColumn: 1 }} />}
          </div>
        }}
      />}
    </div>
    {/* The full duty list, pinned to the top right of the grid: it never covers the gap it applies to,
        and it is as tall as the list needs rather than scrolling inside a few rows. */}
    {choosing && createPortal(
      <div ref={chooserRef} className={styles.chooser} role="group" aria-label="Choose a duty" style={chooserAt ?? undefined}
        onKeyDown={event => { if (event.key === 'Escape') setChoosing(null) }}>
        <div className={styles.chooserHeader}>
          <strong>{ordered.find(item => item.id === choosing.staffId)?.name || 'Staff member'}</strong>
          <span>{formatInterval({ from: Math.max(choosing.from, dayStart), to: Math.min(choosing.to, dayEnd) })}</span>
          <button type="button" className={styles.chooserClose} onClick={() => setChoosing(null)} aria-label="Close">×</button>
        </div>
        <DutyChoices duties={duties.filter(duty => placementInGap([], choosing.from, choosing.to, DUTY_STEP, minimumDutyMinutes(duty.id)))} onPick={item => {
            const fit = fillFrom(choosing.staffId, choosing.from, choosing.to)
            if (fit && fit.minutes >= minimumDutyMinutes(item.id)) place(item, choosing.staffId, fit.start, fit.minutes, chooserAt ?? { top: 12, left: 12 }, { from: choosing.from, to: choosing.to })
          }} />
      </div>, document.body)}
  </div>
}
