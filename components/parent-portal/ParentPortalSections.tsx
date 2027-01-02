import { PageHeader } from '@/components/ui/PageHeader'
import { LessonCard } from '@/components/ui/LessonCard'
import type { FamilyRecords } from '@/lib/academy/parent-portal-records'
import { previewMoney } from '@/lib/academy/academy-student-preview'
import type { ReactNode } from 'react'
import { CalendarDays } from 'lucide-react'
import HeadlinerLogo from '@/components/academy/layout/HeadlinerLogo'
import { Avatar, Button, DenseSectionPanel, FieldRow, FieldValue, EmptyState, Select } from '@/components/academy/ui'
import { formatScheduleDate, formatScheduleTime } from '@/lib/academy/academy-enrollment-schedule'
import { spacing, typography } from '@/lib/academy/tokens'
import { LessonStatus } from '@/components/ui/LessonStatus'
import { Badge } from '@/components/ui/Badge'
import { SubscriptionCard } from '@/components/ui/SubscriptionCard'
import styles from './ParentPortal.module.css'

export type PortalChild = { id: string; firstName: string; name: string }
type Lesson = { date: string; time: string; duration: number; program: string; teacher: string; room?: string | null; makeup: boolean; status: string }

export function PortalHeader({ children }: { children: ReactNode }) {
  return <header className={styles.topbar}><div className={styles.topbarInner}>
    <div className={styles.brand}><HeadlinerLogo height={36} /></div>
    {children}
  </div></header>
}

export function PortalLesson({ name, lesson, children, selectable, selected, onSelect, leading, detailed = false }: { name: string; lesson: Lesson; children?: ReactNode; selectable?: boolean; selected?: boolean; onSelect?: () => void; leading?: ReactNode; detailed?: boolean }) {
  return <LessonCard
    title={name + ' · ' + lesson.program + (lesson.makeup ? ' · Makeup' : '')}
    subtitle={<span className={styles.lessonTime}>
      {formatScheduleDate(lesson.date, { weekday: 'short', month: 'short', day: 'numeric' })} · {formatScheduleTime(lesson.time)} · {lesson.duration} min
    </span>}
    metadata={detailed ? <><Instructor name={lesson.teacher} /><span className={styles.muted}>{lesson.room}</span><LessonStatus status={lesson.status} />{lesson.makeup && <Badge size="sm" variant="info">Makeup lesson</Badge>}</> : <span className={styles.muted}>{[lesson.teacher, lesson.room].filter(Boolean).join(' · ')}</span>}
    leading={leading} selected={selected} onSelect={selectable ? onSelect : undefined} selectLabel={`Select ${name} ${lesson.program} lesson ${lesson.date}`}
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

export type PortalStudent = PortalChild & { subscriptions?: FamilyRecords['subscriptions']; programs: { id: string; enrollmentId?: string; program: string; duration: number; day: string; time: string; teacher: string }[] }

function Instructor({ name }: { name: string }) {
  const [firstName, ...rest] = name.split(' ')
  return <div style={{ display: 'flex', alignItems: 'center', gap: spacing.sm }}><Avatar firstName={firstName} lastName={rest.join(' ')} size={28} />{name}</div>
}

export function PortalStudentPrograms({ student }: { student: PortalStudent }) {
  return <>
    {student.subscriptions?.map(plan => {
      const next = student.programs.find(item => item.enrollmentId === plan.id)
      return <SubscriptionCard key={plan.id} title={plan.program}
        status={plan.status}
        detail={[plan.format, next && `${next.duration} min`].filter(Boolean).join(' · ') || undefined}
        schedule={next && `${next.day} · ${formatScheduleTime(next.time)}`}
        instructor={next?.teacher && <Instructor name={next.teacher} />}
        payment={<>{previewMoney(plan.rate, 'USD')}{plan.perLesson ? ' per lesson' : ''} · {plan.cadence}<div className={styles.muted}>{plan.ends ? `${planDate(plan.starts)} – ${planDate(plan.ends)}` : `From ${planDate(plan.starts)}`}</div></>}
      />
    })}
    {student.programs.filter(item => !student.subscriptions?.some(plan => plan.id === item.enrollmentId)).map(item => <DenseSectionPanel key={item.id} title={item.program}>
      <FieldRow label="Next lesson"><FieldValue>{item.day} · {formatScheduleTime(item.time)} · {item.duration} min</FieldValue></FieldRow>
      {item.teacher && <FieldRow label="Teacher"><FieldValue>{item.teacher}</FieldValue></FieldRow>}
    </DenseSectionPanel>)}
  </>
}

export function PortalHome({ profile, upcoming, onLessons, children }: {
  profile?: ReactNode; upcoming: ReactNode; onLessons: () => void; children?: ReactNode
}) {
  const panel = <section className={styles.stack} aria-label="Upcoming lessons"><div className={styles.lessonToolbar}><h2 style={{ ...typography.h2, margin: 0 }}>Upcoming lessons</h2><Button variant="secondary" size="sm" onClick={onLessons}>View all lessons</Button></div>{upcoming}</section>
  return <>
    <PortalHeading title="Member Portal" />
    <div className={styles.grid}>{panel}<div className={`${styles.stack} ${styles.homeAside}`}>{profile && <div className={styles.homeProfile}>{profile}</div>}{children}</div></div>
  </>
}
