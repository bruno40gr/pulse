'use client'
import { useState } from 'react'
import { Badge } from '@/components/ui/Badge'
import { ResponsiveDataTable } from '@/components/ui/DataGridTable'
import { Button, FieldGrid, Input } from '@/components/academy/ui'
import { useIsMobile } from '@/lib/useMediaQuery'
import { formatScheduleDate, formatScheduleTime } from '@/lib/academy/academy-enrollment-schedule'
import type { PastLesson } from '@/lib/academy/parent-portal-records'
import styles from './ParentPortal.module.css'

const label = { Present: 'Attended', 'No-show': 'Absent', 'Excused absence': 'Excused absence', Cancelled: 'Cancelled', 'Not recorded': 'Not recorded' }
function Status({ status }: { status: PastLesson['status'] }) {
  return <Badge size="sm" variant={status === 'Present' ? 'success' : status === 'No-show' ? 'warning' : 'neutral'}>{label[status]}</Badge>
}
export function ParentAttendance({ records, students, studentId }: { records: PastLesson[] | null; students: { id: string; name: string }[]; studentId: string }) {
  const compact = useIsMobile(760)
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [limit, setLimit] = useState(20)
  const name = (id: string) => students.find(row => row.id === id)?.name || ''
  const rows = (records || []).filter(row => (!studentId || studentId === row.studentId) && (!from || row.date >= from) && (!to || row.date <= to))
    .sort((a,b) => (b.date + b.time).localeCompare(a.date + a.time))
  const date = (row: PastLesson) => formatScheduleDate(row.date, { dateStyle: 'medium' })
  const lesson = (row: PastLesson) => row.program + (row.makeup ? ' · Makeup' : '') + ' · ' + row.duration + ' min'
  if (records === null) return <p role="status">Attendance history is currently unavailable.</p>
  return <section aria-label="Past lessons" className={styles.stack}>
    <FieldGrid columns={2}>
      <Input type="date" label="From" value={from} max={to || undefined} onChange={event => { setFrom(event.target.value); setLimit(20) }} />
      <Input type="date" label="To" value={to} min={from || undefined} onChange={event => { setTo(event.target.value); setLimit(20) }} />
    </FieldGrid>
    {from && to && from > to && <p role="alert">Choose an end date on or after the start date.</p>}
    <ResponsiveDataTable ariaLabel="Attendance history" minDesktopWidth="100%" stickyHeader={false} rows={rows.slice(0, limit)}
      getRowKey={row => row.id + ':' + row.studentId} emptyContent="No past lessons for this selection."
      columns={compact ? [
        { id: 'lesson', header: 'Lesson', width: '1.4fr', render: row => <div><strong>{name(row.studentId)}</strong><div>{lesson(row)}</div><div className={styles.muted}>{date(row)} · {formatScheduleTime(row.time)}<br />{row.teacher}</div></div> },
        { id: 'attendance', header: 'Attendance', width: '1fr', render: row => <Status status={row.status} /> },
      ] : [
        { id: 'date', header: 'Date', width: '1.1fr', render: row => <div>{date(row)}<div className={styles.muted}>{formatScheduleTime(row.time)}</div></div> },
        { id: 'student', header: 'Student', width: '1fr', render: row => name(row.studentId) },
        { id: 'lesson', header: 'Lesson', width: '1.3fr', render: row => lesson(row) },
        { id: 'teacher', header: 'Teacher', width: '1fr', render: row => row.teacher },
        { id: 'attendance', header: 'Attendance', width: '1fr', render: row => <Status status={row.status} /> },
      ]} />
    {rows.length > limit && <Button variant="secondary" size="sm" onClick={() => setLimit(value => value + 20)}>Show more lessons</Button>}
  </section>
}
