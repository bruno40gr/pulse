import { PageHeader } from '@/components/ui/PageHeader'
import { LessonCard } from '@/components/ui/LessonCard'
import type { FamilyRecords } from '@/lib/academy/parent-portal-records'
import { previewMoney } from '@/lib/academy/academy-student-preview'
import type { ReactNode } from 'react'
import { CalendarDays } from 'lucide-react'
import HeadlinerLogo from '@/components/academy/layout/HeadlinerLogo'
import { Button, DenseSectionPanel, EmptyState, Select } from '@/components/academy/ui'
import { formatScheduleDate, formatScheduleTime } from '@/lib/academy/academy-enrollment-schedule'
import { spacing, typography } from '@/lib/academy/tokens'
import styles from './ParentPortal.module.css'

export type PortalChild = { id: string; firstName: string; name: string }
type Lesson = { date: string; time: string; duration: number; program: string; teacher: string; room?: string | null; makeup: boolean; status: string }

export function PortalHeader({ holderName, children }: { holderName: string; children: ReactNode }) {
  return <header className={styles.topbar}><div className={styles.topbarInner}>
    <div className={styles.brand}><HeadlinerLogo height={28} /><div className={styles.identity}>Parent portal · {holderName}</div></div>
    {children}
  </div></header>
}

export function PortalLesson({ name, lesson, children }: { name: string; lesson: Lesson; children?: ReactNode }) {
  return <LessonCard
    title={name + ' · ' + lesson.program + (lesson.makeup ? ' · Makeup' : '')}
    subtitle={<span className={styles.lessonTime}>
      {formatScheduleDate(lesson.date, { weekday: 'short', month: 'short', day: 'numeric' })} · {formatScheduleTime(lesson.time)} · {lesson.duration} min
    </span>}
    metadata={<span className={styles.muted}>{[lesson.teacher, lesson.room].filter(Boolean).join(' · ')}</span>}
    actions={children}
    cancelled={lesson.status === 'Cancelled'}
  />
}

export function NoLessons() {
  return <EmptyState icon={<CalendarDays />} title="No upcoming lessons" />
}

export function PortalHeading({ title, subtitle, right, children }: {
  title: string; subtitle?: string; right?: ReactNode; children?: ReactNode
}) {
  return <div className={styles.heading}>
    <PageHeader title={title} subtitle={subtitle} right={right} density="compact" reserveBreadcrumbSpace={false} />
    {children}
  </div>
}

export function StudentSelector({ students, selected, onSelect, all = true }: {
  students: { id: string; name: string }[]; selected: string; onSelect: (id: string) => void; all?: boolean
}) {
  return <Select aria-label="Student" fullWidth={false}
    wrapperStyle={{ width: 'fit-content', maxWidth: '100%' }}
    value={selected} onChange={event => onSelect(event.target.value)}>
    {all && <option value="">All children</option>}
    {students.map(student => <option value={student.id} key={student.id}>{student.name}</option>)}
  </Select>
}

function planDate(date: string) {
  return formatScheduleDate(date, { month: 'short', day: 'numeric', year: 'numeric' })
}

export function PortalHome({ holderName, students, upcoming, onLessons, children }: {
  holderName: string; students: (PortalChild & { subscriptions?: FamilyRecords['subscriptions']; programs: { id: string; enrollmentId?: string; program: string; duration: number; day: string; time: string; teacher: string }[] })[]
  upcoming: ReactNode; onLessons: (id?: string) => void; children?: ReactNode
}) {
  const panel = <section className={styles.stack}><div className={styles.lessonToolbar}><h2 style={{ ...typography.h2, margin: 0 }}>Upcoming lessons</h2><Button variant="secondary" size="sm" onClick={() => onLessons()}>View all lessons</Button></div>{upcoming}</section>
  return <>
    <PortalHeading title={`Hi, ${holderName.split(' ')[0]}.`} />
    {children ? <div className={styles.grid}>{panel}<div className={styles.stack}>{children}</div></div> : panel}
    <h2 style={{ ...typography.h2, margin: 0 }}>Your children</h2>
    <div className={styles.children}>{students.map(student =>
      <DenseSectionPanel key={student.id} title={student.name} actions={<Button variant="secondary" size="sm" onClick={() => onLessons(student.id)}>View {student.firstName}’s lessons</Button>}>
        {student.subscriptions?.map(plan => {
          const next = student.programs.find(item => item.enrollmentId === plan.id)
          return <div className={styles.rowText} key={plan.id} style={{ marginBottom: spacing.md }}>
            <strong>{plan.program}{next && ` · ${next.duration} min`}</strong>
            <span>{previewMoney(plan.rate, 'USD')}{plan.perLesson ? ' per lesson' : ''} · {plan.cadence}</span>
            <span className={styles.muted}>{plan.ends ? `${planDate(plan.starts)} – ${planDate(plan.ends)}` : `From ${planDate(plan.starts)}`}</span>
            {next && <span className={styles.muted}>{next.day} · {formatScheduleTime(next.time)} · {next.teacher}</span>}
          </div>
        })}
        {student.programs.filter(item => !student.subscriptions?.some(plan => plan.id === item.enrollmentId)).map(item => <div className={styles.rowText} key={item.id} style={{ marginBottom: spacing.md }}>
          <strong>{item.program} · {item.duration} min</strong>
          <span className={styles.muted}>{item.day} · {formatScheduleTime(item.time)} · {item.teacher}</span>
        </div>)}
      </DenseSectionPanel>)}</div>
  </>
}
