'use client'

import { AttendanceChoices } from '@/components/ui/AttendanceChoices'
import { PersonName } from '@/components/ui/PersonName'
import { SectionTitle } from '@/components/ui/SectionTitle'
import { FieldValue } from '@/components/ui/FieldValue'
import { GroupedList, GroupedListRow } from '@/components/ui/GroupedList'
import { LessonStatus } from '@/components/academy/content-studio-prototype/students/LessonStatus'
import { colors, spacing, typography } from '@/lib/tokens'
import { attendanceNeeded } from '@/lib/events/event-seats'
import { studentName, type EventAttendance as AttendanceRecord, type Roster } from './event-api'
import styles from './EventAttendance.module.css'
import { eventTableWidths } from '@/lib/events/event-table-layout'
import { useIsMobile } from '@/lib/useMediaQuery'

export function EventAttendance({ roster, disabled, onOpen, onSave }: {
  roster: Roster; disabled: boolean; onOpen: (studentId: string) => void;
  onSave: (record: AttendanceRecord) => void
}) {
  const mobile = useIsMobile()
  const start = roster.event.starts_at.slice(0, 5)
  const [hour, minute] = start.split(':').map(Number)
  const clock = (total: number) => `${Math.floor(total / 60) % 12 || 12}${total % 60 ? `:${String(total % 60).padStart(2, '0')}` : ''}${total % 1440 >= 720 ? 'pm' : 'am'}`
  const minutes = hour * 60 + minute
  const sessions = roster.sessions ?? []
  return <div style={{ display: 'grid', gap: spacing['3xl'] }}>
    {(roster.dates ?? []).map(date => <section key={date} style={{ display: 'grid', gap: spacing.lg }}>
      <SectionTitle as="h2" variant="card" style={{ fontSize: typography.size15, fontWeight: typography.weightSemibold }}>{new Date(`${date}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' })}</SectionTitle>
      {sessions.map(session => {
        const people = roster.students.filter(person => person.status === 'confirmed' && (!person.session_id || person.session_id === session.id))
        return <GroupedList key={session.id} label={`${session.name} attendance on ${date}`} header={<><span style={{ fontWeight: typography.weightMedium, color: colors.text }}>{session.name}</span><span style={{ fontVariantNumeric: 'tabular-nums' }}>{clock(minutes)}–{clock(minutes + roster.event.duration_minutes)}</span></>}>
          {!people.length && <GroupedListRow><FieldValue style={{ ...typography.bodySmall, color: colors.textSecondary }}>No confirmed participants.</FieldValue></GroupedListRow>}
          {people.map(person => {
            const record = roster.attendance?.find(row => row.student_id === person.student_id && row.session_id === session.id && row.date === date)
            return <GroupedListRow key={person.student_id} className={styles.row} style={mobile ? undefined : { paddingLeft: `calc(${spacing.md} + ${eventTableWidths.seat} + ${spacing.md})` }}>
              <PersonName as="button" onClick={() => onOpen(person.student_id)}>{studentName(person)}</PersonName>
              <div>{attendanceNeeded(date, record?.status, roster.timezone) && <LessonStatus status="Attendance needed" />}</div>
              <div className={styles.controls}>
                <AttendanceChoices joined label={`Attendance for ${studentName(person)} in ${session.name} on ${date}`} value={record?.status ?? ''} disabled={disabled}
                  onChange={status => onSave({ student_id: person.student_id, session_id: session.id, date, status })} />
              </div>
            </GroupedListRow>
          })}
        </GroupedList>
      })}
    </section>)}
    {!roster.dates?.length && <FieldValue>No booked dates.</FieldValue>}
  </div>
}