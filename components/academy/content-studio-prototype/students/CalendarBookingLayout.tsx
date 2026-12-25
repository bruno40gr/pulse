'use client'

import type { ReactNode } from 'react'
import { ConfirmActionButton } from './ConfirmActionButton'
import { StatusBadge, SurfacePanel } from '@/components/academy/ui'
import { scheduleTeachers, formatScheduleDate, formatScheduleTime } from '@/lib/academy/academy-enrollment-schedule'
import type { PreviewMakeup } from '@/lib/academy/academy-makeup-preview'
import { CalendarLegend } from './CalendarLegend'
import styles from '@/components/enrollment/CalendarBookingLayout.module.css'
import { LessonSummary } from '@/components/ui/LessonSummary'

/** The calendar owns the first column; changing controls never changes its top edge. */
export function CalendarBookingLayout({ children, moving = false, booking = false, makeup, program, level, studentName, sameTeacher, onSameTeacher, teacher, onTeacher, selected, onConfirm, error, sidebar, hideConfirm = false, rightControls }: {
  children: ReactNode; moving?: boolean; booking?: boolean; makeup: PreviewMakeup; program: string
  sameTeacher: boolean; onSameTeacher: (same: boolean) => void; teacher: string; onTeacher: (teacher: string) => void
  selected: NonNullable<PreviewMakeup['booking']> | null; onConfirm: () => void; error: string
  rightControls?: ReactNode; hideConfirm?: boolean; sidebar?: ReactNode; studentName?: string
  level?: number
}) {
  const teachers = scheduleTeachers.filter(item => (item.instruments as readonly string[]).includes(program))
  const slotLabel = (date: string, time: string) => `${formatScheduleDate(date, { weekday: 'short', month: 'short', day: 'numeric' })}, ${formatScheduleTime(time)}`
  return <div className={`${styles.layout} ${moving ? styles.enter : ''} ${sidebar || moving ? styles.leftRail : ''}`} data-booking-layout="">
    <div className={styles.calendar}>{children}<CalendarLegend moving={moving} /></div>
    <aside className={styles.controls} aria-label="Booking controls">
      {rightControls || <>
      {sidebar}
      {(moving || booking) && <SurfacePanel appearance="flat"><section aria-label={moving ? 'Move summary' : 'Makeup summary'} className={styles.moveSummary} aria-live="polite">
        {studentName && <p>{studentName}</p>}
        <p><strong><LessonSummary part="identity" instrument={program} level={level} /></strong></p>
        <p className={styles.summary}><LessonSummary part="details" format={makeup.service} duration={makeup.duration} /></p>
        <div><p className={styles.summary}>{moving ? 'Original lesson' : 'Makeup credit'}</p><p>{formatScheduleDate(makeup.date)} · {makeup.teacher}</p></div>
        <p>{moving ? 'Reschedule to:' : 'Schedule makeup to:'}</p>
        {selected ? <><div className={styles.destination}><p>{slotLabel(selected.date, selected.time)}</p><p className={styles.summary}>{selected.teacher}</p></div>{selected.teacher !== makeup.teacher && <StatusBadge status="pending" label="Teacher change" />}</> : <p className={styles.emptySelection}>Select a lesson time</p>}
      </section></SurfacePanel>}
      {!moving && !booking && <label className={styles.checkbox}><input type="checkbox" checked={sameTeacher} onChange={event => onSameTeacher(event.target.checked)} />Same teacher</label>}
      {!moving && !booking && !sameTeacher && <fieldset className={styles.teachers}>
        <legend>Teachers</legend>
        {['', ...teachers.map(item => item.name)].map(name => <label key={name} className={styles.checkbox}><input type="radio" name={`booking-teacher-${makeup.id}`} value={name} checked={teacher === name} onChange={() => onTeacher(name)} />{name || 'Any suitable teacher'}</label>)}
      </fieldset>}
      {!moving && !booking && selected && <p className={styles.summary} aria-live="polite">{formatScheduleDate(selected.date)} · {formatScheduleTime(selected.time)}<br />{selected.teacher}</p>}
      {error && <p role="alert">{error}</p>}
      {!hideConfirm && <div className={moving || booking ? styles.moveAction : undefined}><ConfirmActionButton loadingLabel={moving ? 'Rescheduling lesson' : 'Booking makeup'} disabled={!selected} onClick={onConfirm}>{moving ? 'Reschedule lesson' : 'Book makeup'}</ConfirmActionButton></div>}
      </>}
    </aside>
  </div>
}