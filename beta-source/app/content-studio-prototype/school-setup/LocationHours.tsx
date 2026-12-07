'use client'

import { Checkbox } from '@/components/ui/Checkbox'
import { Input } from '@/components/ui/Input'
import { academyDayNames, parseAcademyHours, type AcademyDay } from '@/lib/school-setup-content'
import styles from './school-setup.module.css'

/** The school week, per location. A close before its open is an overnight window, not an error. */
export default function LocationHours({ value, onChange }: { value?: string; onChange: (value: string) => void }) {
  const days = parseAcademyHours(value)
  const write = (next: { day: number; open: string; close: string; closed: boolean }[]) => onChange(JSON.stringify(next.filter(day => !day.closed).map(({ day, open, close }): AcademyDay => ({ day, open, close }))))
  const update = (day: number, patch: Partial<{ open: string; close: string; closed: boolean }>) => {
    const current = days.find(item => item.day === day)
    if (!current) return
    const next = { ...current, ...patch }
    // Opening a closed day needs a starting window, or the school would open at no time at all.
    if (current.closed && patch.closed === false) return write(days.map(item => item.day === day ? { ...item, closed: false, open: current.open || '12:00', close: current.close || '21:00' } : item))
    return write(days.map(item => item.day === day ? next : item))
  }
  return <section aria-label="Academy hours" className={styles.hoursBlock}>
    <h2 className={styles.hoursTitle}>Academy hours</h2>
    <p className={styles.hoursHint}>When this location is open. A closing time earlier than its opening is treated as the next morning.</p>
    <div className={styles.hoursRows}>
      {days.map(day => <div key={day.day} className={styles.hoursRow} data-closed={day.closed ? 'true' : undefined}>
        <span className={styles.hoursDay}>{academyDayNames[day.day]}</span>
        <Input aria-label={`${academyDayNames[day.day]} opening`} type="time" value={day.open || '12:00'} disabled={day.closed} onChange={event => update(day.day, { open: event.target.value })} />
        <span aria-hidden="true" className={styles.hoursDash}>–</span>
        <Input aria-label={`${academyDayNames[day.day]} closing`} type="time" value={day.close || '21:00'} disabled={day.closed} onChange={event => update(day.day, { close: event.target.value })} />
        <Checkbox compact label="Closed" checked={day.closed} onChange={event => update(day.day, { closed: event.target.checked })} />
      </div>)}
    </div>
  </section>
}
