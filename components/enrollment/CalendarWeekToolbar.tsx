'use client'

import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { formatScheduleDate, shiftDate } from '@/lib/enrollment/academy-enrollment-schedule'
import styles from './enrollment.module.css'

/** Shared navigation for availability selection and booked-lesson calendars. */
export function CalendarWeekToolbar({ week, lastDate, onWeek, children, actions, controlSize, previousDisabled, nextDisabled, flush = false }: { week: string; lastDate: string; onWeek: (date: string) => void; children?: React.ReactNode; actions?: React.ReactNode; controlSize?: 'toolbar'; previousDisabled?: boolean; nextDisabled?: boolean; flush?: boolean }) {
  return <div className={styles.weekToolbar} data-calendar-week-toolbar="" style={{ flexWrap: 'wrap', marginBottom: flush ? 0 : undefined }}>
    <Button size={controlSize} type="button" variant="secondary" disabled={previousDisabled} aria-label="Previous week" onClick={() => onWeek(shiftDate(week, -7))}><ChevronLeft size={17} aria-hidden="true" /></Button>
    <strong aria-live="polite">{formatScheduleDate(week)}–{formatScheduleDate(lastDate, { day: 'numeric', month: 'short', year: 'numeric' })}</strong>
    <Button size={controlSize} type="button" variant="secondary" disabled={nextDisabled} aria-label="Next week" onClick={() => onWeek(shiftDate(week, 7))}><ChevronRight size={17} aria-hidden="true" /></Button>
    {children}
    {actions && <div className={styles.weekToolbarActions}>{actions}</div>}
  </div>
}