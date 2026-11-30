'use client'

import { useRef, useState, type ReactNode } from 'react'
import { Button } from '@/beta-source/components/ui/Button'
import { ControlButton } from '@/beta-source/components/ui/ControlButton'
import { DenseSectionPanel } from '@/beta-source/components/ui/DenseSectionPanel'
import { FieldGrid } from '@/beta-source/components/ui/FieldGrid'
import { Input } from '@/beta-source/components/ui/Input'
import { Checkbox } from '@/beta-source/components/ui/Checkbox'
import { Modal, ModalHeader, ModalBody, ModalFooter } from '@/beta-source/components/ui/Modal'
import { RadioOptionGroup } from '@/components/ui/RadioOptionGroup'
import { editStaffAvailability, type AvailabilityScope } from '@/beta-source/lib/staff-availability-edit'
import { spacing } from '@/beta-source/lib/tokens'
import { shiftDate, weekStart, formatScheduleDate } from '@/beta-source/lib/academy-enrollment-schedule'
import { CalendarTimeGrid } from '../enrollment/CalendarTimeGrid'
import { CalendarBookingBlock } from '../enrollment/CalendarBookingBlock'
import { useCalendarSlotSelection } from '../enrollment/useCalendarSlotSelection'
import { calendarPointerMinute } from '@/beta-source/lib/calendar-slot-selection'
import { CalendarWeekToolbar } from '../enrollment/CalendarWeekToolbar'
import { teacherAvailabilityForDate, teacherWeekAvailability, teacherDayIndex, validateTeacherExceptions, type TeacherAvailability as Block, type TeacherDateOverride, type TeacherWeekSchedule, type TeacherTimeOff } from './setup-content'
import styles from './teacher-editor.module.css'

const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
const time = (value: number) => `${String(Math.floor(value / 60)).padStart(2, '0')}:${String(value % 60).padStart(2, '0')}`
const minute = (value: string) => value ? Number(value.slice(0, 2)) * 60 + Number(value.slice(3)) : NaN
function parse<T>(value: string, fallback: T): T { try { return JSON.parse(value) as T } catch { return fallback } }
type Edit = { date: string; block: Block; originalId?: string }

export default function TeacherSchedule({ values, onChange, readOnly = false, timezone = 'America/Los_Angeles', headerAction }: { values: Record<string, string>; onChange: (values: Record<string, string>) => void; readOnly?: boolean; timezone?: string; headerAction?: ReactNode }) {
  const base = parse<Block[]>(values.availability, days.flatMap((day, index) => values.days?.includes(day) ? [{ id: `day-${index}`, day: index, from: minute(values.from || '12:00'), to: minute(values.to || '18:00') }] : []))
  const overrides = parse<TeacherDateOverride[]>(values.availabilityOverrides, [])
  const timeOff = parse<TeacherTimeOff[]>(values.timeOff, [])
  const [week, setWeek] = useState(() => weekStart(new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())))
  const dates = Array.from({ length: 7 }, (_, i) => shiftDate(week, i))
  const weeks = parse<TeacherWeekSchedule[]>(values.availabilityWeeks, [])
  const weeklyBase = teacherWeekAvailability(base, weeks, week)
  const [scope, setScope] = useState<AvailabilityScope>('future')
  const [edit, setEdit] = useState<Edit | null>(null)
  const [off, setOff] = useState<TeacherTimeOff | null>(null)
  const offTitle = off && timeOff.some(item => item.id === off.id) ? 'Edit time off' : 'Add time off'
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [draft, setDraft] = useState<Edit | null>(null)
  const slotSelection = useCalendarSlotSelection()
  const suppressClick = useRef(false)
  const drag = useRef<{ edit: Edit; start: number; mode: 'move' | 'resize' } | null>(null)
  const open = (next: Edit) => { if (readOnly) { setMessage('Availability is managed by the school office.'); return } setError(''); setEdit(next) }
  const save = (current: Edit, remove = false) => {
    const block = current.block
    const editWeek = weekStart(current.date)
    const pool = teacherWeekAvailability(base, weeks, editWeek)
    const next = [...pool.filter(item => item.id !== current.originalId), ...(remove ? [] : [block])]
    if (!remove && (!Number.isFinite(block.from) || !Number.isFinite(block.to) || block.from % 30 || block.to % 30 || block.from < 360 || block.to > 1320 || block.to <= block.from || next.some(item => item.id !== block.id && item.day === block.day && item.from < block.to && block.from < item.to))) { setError('Choose non-overlapping, half-hour hours between 6am and 10pm.'); return false }
    onChange(editStaffAvailability(values, base, current.date, next, scope))
    setEdit(null); setError(''); return true
  }
  const newOff = (date: string) => { if (readOnly) { setMessage('Time off is managed by the school office.'); return } setError(''); setOff({ id: crypto.randomUUID(), sickLeave: false, start: date, end: date, allDay: true, from: 720, to: 780 }) }
  const restore = (date: string) => { if (readOnly) { setMessage('Availability is managed by the school office.'); return } onChange({ ...values, availabilityOverrides: JSON.stringify(overrides.filter(item => item.date !== date)) }); setMessage('Weekly availability restored.'); setEdit(null) }
  const position = (element: HTMLElement, y: number) => { const rect = element.getBoundingClientRect(); return calendarPointerMinute(y, rect.top, rect.height) }
  return <DenseSectionPanel title="Availability" headingLevel="h2" actions={readOnly ? undefined : <div className={styles.sectionHeader}><Button type="button" variant="secondary" onClick={() => newOff(week)}>Add time off</Button><Button type="button" variant="secondary" onClick={() => open({ date: week, block: { id: crypto.randomUUID(), day: 0, from: 720, to: 780 } })}>Add availability</Button>{headerAction}</div>} contentStyle={{ display: 'grid', gap: spacing['2xl'] }}>
    <p>{readOnly ? 'Published teaching hours. The school office sets availability and time off, so your calendar always matches what the school agreed with you.' : 'Set when this staff member can work. Schedule teaching and administrative assignments in the Calendar. Earlier weeks stay unchanged.'}</p>
    <CalendarWeekToolbar week={week} lastDate={dates[6]} onWeek={date => { setWeek(date); setDraft(null); drag.current = null; slotSelection.clear() }} />
    {message && <p role="status">{message}</p>}{error && !edit && !off && <p role="alert">{error}</p>}
    <CalendarTimeGrid dates={dates} times={Array.from({ length: 64 }, (_, i) => time(360 + i * 15))} label="Weekly availability" maxHeight="60vh" renderDayHeading={date => <><ControlButton type="button" kind="link" aria-label={`Block ${date} all day`} onClick={() => newOff(date)}>{formatScheduleDate(date, { weekday: 'short', day: 'numeric' })}</ControlButton>{overrides.some(item => item.date === date) && <ControlButton type="button" kind="link" aria-label={`Restore weekly availability ${date}`} onClick={() => restore(date)}>Restore weekly</ControlButton>}</>} renderDay={date => {
      const day = teacherDayIndex(date)
      const visible = teacherAvailabilityForDate(weeklyBase, overrides, timeOff, date)
      const drawn = draft?.date === date ? draft : null
      const selection = slotSelection.range(date)
      return <div className={styles.day} aria-label={`${days[day]} availability grid`} onPointerDown={event => {
        if (readOnly || event.pointerType === 'touch') return
        if (event.button !== 0) return
        const target = event.target as HTMLElement, id = target.closest('[data-block]')?.getAttribute('data-block')
        if (!id || !target.closest('[data-move], [data-resize]')) return
        const segment = visible.find(item => item.id === id)
        const source = weeklyBase.find(item => item.id === id)
        if (segment && (!source || source.from !== segment.from || source.to !== segment.to)) { setMessage('Edit this week’s availability using Add availability, or edit its time off.'); return }
        if (!source) return
        const start = position(event.currentTarget, event.clientY)
        const block = source
        const next: Edit = { date, block, originalId: source?.id }
        drag.current = { edit: next, start, mode: target.closest('[data-resize]') ? 'resize' : 'move' }; setDraft(next); event.currentTarget.setPointerCapture(event.pointerId)
      }} onPointerMove={event => {
        const current = drag.current; if (!current) return
        const end = position(event.currentTarget, event.clientY), delta = end - current.start, original = current.edit.block
        const from = current.mode === 'move' ? Math.max(360, Math.min(1320 - (original.to - original.from), original.from + delta)) : original.from
        const to = current.mode === 'move' ? from + original.to - original.from : Math.max(from + 30, Math.min(1320, original.to + delta))
        setDraft({ ...current.edit, block: { ...original, from, to } })
      }} onPointerUp={event => { if (drag.current) { if (draft) save(draft); drag.current = null; setDraft(null); if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId) } }} onPointerCancel={() => { drag.current = null; setDraft(null); slotSelection.clear() }} onLostPointerCapture={() => { drag.current = null; setDraft(null) }}>
        {Array.from({ length: 32 }, (_, index) => { const minute = 360 + index * 30
          return <button key={minute} type="button" className={styles.availabilitySlot} disabled={readOnly} aria-label={`Add ${days[day]} availability at ${time(minute)}`} style={{ top: `${index / 32 * 100}%`, height: `${100 / 32}%`, background: slotSelection.includes(date, minute) ? 'var(--interaction-selectedSurface)' : undefined }} onPointerDown={event => { suppressClick.current = slotSelection.begin(event, date, minute, !readOnly) }} onPointerEnter={() => slotSelection.extend(date, minute)} onPointerUp={event => {
            if (event.pointerType === 'touch') return
            const range = slotSelection.finish(date, minute)
            if (range) open({ date, block: { id: crypto.randomUUID(), day, from: range.from, to: range.to } })
          }} onClick={event => { if (event.detail !== 0 && suppressClick.current) { suppressClick.current = false; return } suppressClick.current = false; open({ date, block: { id: crypto.randomUUID(), day, from: minute, to: minute + 30 } }) }} />
        })}
        {selection && <CalendarBookingBlock active aria-hidden="true" className={styles.selection} style={{ top: `${(selection.from - 360) / 960 * 100}%`, height: `${selection.duration / 960 * 100}%` }}>{time(selection.from)}–{time(selection.to)}</CalendarBookingBlock>}
        {[...visible.filter(block => block.id !== drawn?.originalId), ...(drawn ? [drawn.block] : [])].map(block => <CalendarBookingBlock key={block.id} data-block={block.id} className={styles.block} style={{ top: `${(block.from - 360) / 960 * 100}%`, height: `${(block.to - block.from) / 960 * 100}%` }}><ControlButton kind="link" type="button" aria-label={`Edit ${days[day]} availability ${time(block.from)}–${time(block.to)}`} onClick={() => { const source = weeklyBase.find(item => item.id === block.id) || weeklyBase.find(item => item.day === day && block.from >= item.from && block.to <= item.to); if (source) open({ date, block: source, originalId: source.id }); else setMessage('Edit this date’s time off or restore its weekly availability first.') }}>{time(block.from)}–{time(block.to)}</ControlButton>{!readOnly && <><span data-move="true" aria-hidden="true" className={styles.move}>Move</span><span data-resize="true" aria-hidden="true" className={styles.resize} /></>}</CalendarBookingBlock>)}
        {timeOff.filter(item => item.start <= date && item.end >= date).map(item => <CalendarBookingBlock key={item.id} className={styles.timeOff} style={{ top: `${((item.allDay ? 360 : item.from) - 360) / 960 * 100}%`, height: `${(item.allDay ? 960 : item.to - item.from) / 960 * 100}%` }}><ControlButton kind="link" type="button" aria-label={`Edit time off ${item.sickLeave ? 'Sick leave' : 'Time off'} ${date}`} onClick={() => { if (readOnly) { setMessage('Time off is managed by the school office.'); return } setError(''); setOff(item) }}>{item.sickLeave ? 'Sick leave' : 'Time off'}{item.allDay ? ' · All day' : ''}</ControlButton></CalendarBookingBlock>)}
      </div>
    }} />
    <Modal isOpen={!!edit} onClose={() => setEdit(null)} ariaLabel="Edit availability"><ModalHeader title="Availability" onClose={() => setEdit(null)} />{edit && <><ModalBody><div className={styles.editor}><Input label="Date" type="date" value={edit.date} onChange={event => { if (event.target.value) setEdit({ ...edit, date: event.target.value, originalId: undefined, block: { ...edit.block, id: crypto.randomUUID(), day: teacherDayIndex(event.target.value) } }) }} /><FieldGrid><Input label="Starts" type="time" step={1800} value={time(edit.block.from)} onChange={event => setEdit({ ...edit, block: { ...edit.block, from: minute(event.target.value) } })} /><Input label="Ends" type="time" step={1800} value={time(edit.block.to)} onChange={event => setEdit({ ...edit, block: { ...edit.block, to: minute(event.target.value) } })} /></FieldGrid>{error && <p role="alert">{error}</p>}</div></ModalBody><ModalFooter leading={edit.originalId ? <Button type="button" variant="ghost" onClick={() => save(edit, true)}>Remove availability</Button> : undefined}><Button type="button" onClick={() => save(edit)}>Save availability</Button></ModalFooter></>}</Modal>
    <Modal isOpen={!!off} onClose={() => setOff(null)} ariaLabel={offTitle}><ModalHeader title={offTitle} onClose={() => setOff(null)} />{off && <><ModalBody><div className={styles.editor}><Checkbox label="Sick leave" checked={off.sickLeave === true} onChange={event => setOff({ ...off, sickLeave: event.target.checked })} /><FieldGrid><Input label="From date" type="date" value={off.start} onChange={event => setOff({ ...off, start: event.target.value })} /><Input label="Through date" type="date" min={off.start} value={off.end} onChange={event => setOff({ ...off, end: event.target.value })} /></FieldGrid><Checkbox label="All day" checked={off.allDay} onChange={event => setOff({ ...off, allDay: event.target.checked })} />{!off.allDay && <FieldGrid><Input label="Time off starts" step={1800} type="time" value={time(off.from)} onChange={event => setOff({ ...off, from: minute(event.target.value) })} /><Input label="Time off ends" step={1800} type="time" value={time(off.to)} onChange={event => setOff({ ...off, to: minute(event.target.value) })} /></FieldGrid>}{error && <p role="alert">{error}</p>}</div></ModalBody><ModalFooter leading={timeOff.some(item => item.id === off.id) ? <Button type="button" variant="ghost" onClick={() => { onChange({ ...values, timeOff: JSON.stringify(timeOff.filter(item => item.id !== off.id)) }); setOff(null) }}>Remove time off</Button> : undefined}><Button type="button" onClick={() => { const next = { ...values, timeOff: JSON.stringify([...timeOff.filter(item => item.id !== off.id), off]) }; const invalid = !off.allDay && (off.from % 30 !== 0 || off.to % 30 !== 0) ? 'Use 30-minute increments for time off.' : validateTeacherExceptions(next); if (invalid) { setError(invalid); return } onChange(next); setOff(null); setMessage('Time off saved. Existing lessons have not been changed.') }}>Save time off</Button></ModalFooter></>}</Modal>
    {!readOnly && <RadioOptionGroup label="Apply availability changes to" value={scope} options={[{ id: 'week', label: 'This week only' }, { id: 'future', label: 'This week and following weeks, until the next saved change' }]} onChange={value => setScope(value as AvailabilityScope)} />}
  </DenseSectionPanel>
}