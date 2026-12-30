'use client'

import { useEffect, useState } from 'react'
import { ParentLogin, signOutParent } from './ParentLogin'
import { PrivateMakeups } from '@/components/academy/PrivateMakeups'
import { Button, DenseSectionPanel } from '@/components/academy/ui'
import { LoadingSkeleton } from '@/components/ui/LoadingSkeleton'
import { LessonsIntro, NoLessons, PortalHeader, PortalHome, PortalLesson, type PortalChild } from '@/components/academy/content-studio-prototype/students/ParentPortalSections'
import styles from '@/components/academy/content-studio-prototype/students/ParentPortal.module.css'
import { formatScheduleDate } from '@/lib/academy/academy-enrollment-schedule'
import { typography } from '@/lib/academy/tokens'

type Lesson = {
  id: string; studentId: string; program: string | null; date: string; time: string
  duration: number; teacher: string; room: string | null; makeup: boolean
}
type Family = { emailSession?: boolean; familyOnly: boolean; holderName: string; students: PortalChild[]; lessons: Lesson[] }

export function FamilySchedule({ tenant, makeups: bookingEnabled, emailCodes = false }: { tenant: string; makeups: boolean; emailCodes?: boolean }) {
  const [login, setLogin] = useState(false)
  const [signOutFailed, setSignOutFailed] = useState(false)
  const [family, setFamily] = useState<Family | null>()
  const [revision, setRevision] = useState(0)
  const [section, setSection] = useState<'home' | 'lessons' | 'makeups'>('home')
  const [student, setStudent] = useState('')
  const [limit, setLimit] = useState(16)
  function refresh() {
    setFamily(undefined)
    setRevision(n => n + 1)
  }
  useEffect(() => {
    if (login) return
    const controller = new AbortController()
    const { signal } = controller
    function hide() { controller.abort(); setFamily(undefined) }
    function visibility() { if (document.hidden) hide(); else refresh() }
    function restore(event: PageTransitionEvent) { if (event.persisted) refresh() }
    window.addEventListener('pagehide', hide)
    window.addEventListener('pageshow', restore)
    document.addEventListener('visibilitychange', visibility)
    fetch('/api/academy/parent-portal?tenant=' + encodeURIComponent(tenant), { signal, cache: 'no-store' })
      .then(async response => {
        if (emailCodes && !signal.aborted && (response.status === 401 || response.status === 403)) {
          setFamily(undefined)
          setLogin(true)
          return
        }
        if (!response.ok) throw Error()
        const data: Family = await response.json()
        if (!Array.isArray(data?.students) || !Array.isArray(data.lessons)) throw Error()
        if (!signal.aborted) setFamily(data)
      }).catch(() => { if (!signal.aborted) setFamily(null) })
    return () => {
      controller.abort()
      window.removeEventListener('pagehide', hide)
      window.removeEventListener('pageshow', restore)
      document.removeEventListener('visibilitychange', visibility)
    }
  }, [tenant, revision, login, emailCodes])

  function navigate(next: typeof section, id = '') {
    setSection(next)
    setStudent(id)
    setLimit(16)
    document.querySelector('[data-parent-portal]')?.scrollTo({ top: 0 })
  }

  if (login) return <ParentLogin tenant={tenant} onSuccess={() => {
    setSection('home')
    setStudent('')
    setLimit(16)
    setLogin(false)
  }} />
  if (family === undefined) return <LoadingSkeleton label="Loading family schedule" variant="cards" />
  if (!family) return <main className={styles.content}><p role="alert">We couldn’t verify your family schedule.</p>
    <Button onClick={refresh}>Retry</Button></main>

  // The makeup gateway currently requires a personal school membership.
  const makeups = bookingEnabled && family.familyOnly === false
  const names = new Map(family.students.map(child => [child.id, child.name]))
  const lessons = family.lessons.filter(item => names.has(item.studentId)).map(item => ({
    ...item, program: item.program || 'Lesson', status: 'Scheduled',
  }))
  const filtered = lessons.filter(item => !student || item.studentId === student)
  const students = family.students.map(child => {
    const next = lessons.find(item => item.studentId === child.id)
    return { ...child, programs: next ? [{ ...next, day: formatScheduleDate(next.date, { weekday: 'short', month: 'short', day: 'numeric' }) }] : [] }
  })
  function rows(count: number) {
    return filtered.length ? filtered.slice(0, count).map(lesson =>
      <PortalLesson key={lesson.id + lesson.studentId} name={names.get(lesson.studentId) ?? ''} lesson={lesson} />) : <NoLessons />
  }
  return <div className={styles.portal} data-parent-portal="" style={{ fontFamily: typography.fontSans }}>
    <PortalHeader holderName={family.holderName}>
      <nav className={styles.nav} aria-label="Parent portal navigation">
        {(['home', 'lessons'] as const).map(key => {
          const selected = section === key || (section === 'makeups' && key === 'lessons')
          return <Button key={key} variant={selected ? 'primary' : 'ghost'} aria-current={selected ? 'page' : undefined}
            onClick={() => navigate(key)}>{key === 'home' ? 'Home' : 'Lessons'}</Button>
        })}
      </nav>
      {family.emailSession && <Button size="sm" variant="secondary" onClick={async () => {
        if (!await signOutParent(tenant)) { setSignOutFailed(true); return }
        setSignOutFailed(false)
        setFamily(undefined)
        setLogin(true)
      }}>Sign out</Button>}
    </PortalHeader>
    <main className={styles.content} aria-label="Parent portal">
      {signOutFailed && <p role="alert">Couldn’t sign out. Please try again.</p>}
      {section === 'home' ? <PortalHome holderName={family.holderName} students={students} upcoming={rows(4)}
        onLessons={id => navigate('lessons', id)}>
        {makeups && <DenseSectionPanel title="Makeup credits" headingLevel="h2"
          actions={<Button variant="secondary" size="sm" onClick={() => navigate('makeups')}>View credits</Button>}>
          <p className={styles.muted}>Choose a time that works for you. Credits stay with the student they were issued to.</p>
        </DenseSectionPanel>}
      </PortalHome> : section === 'lessons' ? <>
        <LessonsIntro students={students} selected={student} onSelect={id => navigate('lessons', id)} makeups={makeups} />
        {makeups && <div className={styles.lessonToolbar}><Button onClick={() => navigate('makeups')}>Schedule a makeup</Button></div>}
        <DenseSectionPanel title="Upcoming lessons" headingLevel="h2" actions={filtered.length > limit
          ? <Button variant="secondary" size="sm" onClick={() => setLimit(value => value + 16)}>Show more lessons</Button> : undefined}>
          {rows(limit)}
        </DenseSectionPanel>
      </> : makeups && <DenseSectionPanel title="Makeup credits"><PrivateMakeups tenant={tenant} view="self" onChanged={refresh} /></DenseSectionPanel>}
    </main>
  </div>
}
