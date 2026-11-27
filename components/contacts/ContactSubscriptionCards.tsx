'use client'

import { useEffect, useState } from 'react'
import type { Contact } from '@/app/dashboard/contacts/page'
import { SubscriptionCard } from '@/beta-source/app/content-studio-prototype/students/SubscriptionCard'
import { LessonSummary } from '@/components/ui/LessonSummary'
import { Avatar, Button, DetailField, Notice } from '@/components/ui'
import { LoadingSkeleton } from '@/components/ui/LoadingSkeleton'
import { ControlButton } from '@/components/ui/ControlButton'
import { Modal, ModalBody, ModalHeader } from '@/components/ui/Modal'
import OperationalCalendar from '@/components/calendar/OperationalCalendar'
import { ProvisionSubscriptionSchedule } from '@/components/calendar/ProvisionSubscriptionSchedule'
import { subscriptionScheduleEvent, validSubscriptionSchedules, type SubscriptionSchedules } from '@/lib/contact-subscription-schedule'
import { colors, spacing } from '@/lib/tokens'

/** Every account/student caller uses the same cards and operational projection.
 * Native billing/enrollment terms are never synthesized from a calendar move. */
export function ContactSubscriptionCards({ student, tenantId, simulated, onOpenTeacher, onUnavailable }: {
  student: Contact; tenantId: string; simulated: boolean; onOpenTeacher?: (id: string) => void; onUnavailable: () => void
}) {
  const enabled = !simulated && process.env.NEXT_PUBLIC_ENABLE_OPERATIONAL_CALENDAR === 'true'
  const [loaded, setLoaded] = useState<{ key: string; body: SubscriptionSchedules } | null>(null)
  const [error, setError] = useState('')
  const [reload, setReload] = useState(0)
  const [editing, setEditing] = useState<string | null>(null)
  const [provisioning, setProvisioning] = useState<NonNullable<Contact['profile_enrollments']>[number] | null>(null)
  const key = `${tenantId}:${student.id}:${reload}`
  useEffect(() => {
    if (!enabled) return
    const controller = new AbortController()
    setError('')
    void fetch(`/api/contacts/${encodeURIComponent(student.id)}/subscription-schedules?tenant=${encodeURIComponent(tenantId)}`, { cache: 'no-store', signal: controller.signal }).then(async response => {
      if (!response.headers.get('content-type')?.includes('application/json')) throw new Error('Sign in again, then reload subscription schedules.')
      const body = await response.json()
      // Other roles keep subscription cards but cannot open the owner correction UI.
      if (response.status === 403) return { can_manage: false, schedules: [] }
      if (!response.ok || !validSubscriptionSchedules(body)) throw new Error('Operational subscription schedules are unavailable. Saved subscription details below are not a verified calendar.')
      return body
    }).then(body => { if (!controller.signal.aborted) setLoaded({ key, body }) }).catch(e => { if (!controller.signal.aborted) setError(e instanceof Error ? e.message : 'Could not load subscription schedules.') })
    return () => controller.abort()
  }, [enabled, tenantId, student.id, key])
  useEffect(() => {
    if (!enabled) return
    const refresh = () => { if (document.visibilityState === 'visible') setReload(v => v + 1) }
    const changed = (event: Event) => { if ((event as CustomEvent).detail?.tenantId === tenantId) setReload(v => v + 1) }
    const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(subscriptionScheduleEvent) : null
    if (channel) channel.onmessage = event => { if (event.data?.tenantId === tenantId) setReload(v => v + 1) }
    window.addEventListener('focus', refresh); document.addEventListener('visibilitychange', refresh); window.addEventListener(subscriptionScheduleEvent, changed)
    return () => { channel?.close(); window.removeEventListener('focus', refresh); document.removeEventListener('visibilitychange', refresh); window.removeEventListener(subscriptionScheduleEvent, changed) }
  }, [enabled, tenantId])
  const body = loaded?.key === key ? loaded.body : null
  const loading = enabled && !body && !error
  const weekdays = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
  return <>
    {error && <Notice variant="warning">{error} <Button variant="secondary" size="sm" onClick={() => { setError(''); setReload(v => v + 1) }}>Reload subscription schedules</Button></Notice>}
    {loading ? <LoadingSkeleton label={`Loading ${student.first_name || 'student'} subscription schedules`} rows={2} /> : (student.profile_enrollments || []).map(enrollment => {
      const schedule = body?.schedules.find(s => s.enrollment_id === enrollment.id)
      const plan = enrollment.plan_name || enrollment.session_name
      const label = enrollment.instrument || 'Subscription'
      const teacher = enrollment.instructor?.trim()
      return <SubscriptionCard key={enrollment.id}
        title={<LessonSummary part="identity" instrument={label} level={enrollment.level} plan={plan} />}
        actions={{ label: `${student.first_name} ${student.last_name} ${label} subscription actions`, onManage: () => { if (schedule && body?.can_manage) setEditing(schedule.series_id); else if (body?.can_manage && !schedule && enrollment.service_type === 'private' && process.env.NEXT_PUBLIC_ENABLE_OPERATIONAL_CALENDAR_PROVISIONING === 'true') setProvisioning(enrollment); else onUnavailable() } }}
        detail={<LessonSummary part="details" format={enrollment.service_type} duration={enrollment.duration} plan={plan} />}
        schedule={schedule ? <div style={{ display: 'grid', gap: spacing.sm }} aria-label={`${label} operational schedule`}>
          <strong>Reviewed calendar · revision {schedule.revision}</strong>
          <span>Times in {schedule.timezone} · populated through {schedule.through_date}</span>
          {schedule.segments.map(s => <span key={s.effective_from}>From {s.effective_from}: {weekdays[s.weekday]} at {s.time} · {s.duration} min · {s.teacher || 'Teacher needs verification'} · {s.location} / {s.room}</span>)}
          <strong>Upcoming lessons</strong>
          {schedule.upcoming.length ? schedule.upcoming.map(o => <span key={`${o.date}:${o.time}`}>{o.date} at {o.time} · {o.duration} min · {o.teacher || 'Teacher needs verification'} · {o.location} / {o.room}{o.exception ? ' · changed occurrence' : ''}</span>) : <span>No upcoming confirmed lessons within the populated horizon.</span>}
          {schedule.cancelled_occurrences > 0 && <span>{schedule.cancelled_occurrences} cancelled occurrence{schedule.cancelled_occurrences === 1 ? '' : 's'} in the populated schedule</span>}
          {schedule.cancel_from && <span>Schedule cancelled from {schedule.cancel_from.replace('T', ' ')}. Subscription lifecycle and billing are unchanged.</span>}
        </div> : <span>{enabled ? 'Saved subscription details · no verified operational schedule shown. ' : ''}{[enrollment.lesson_day, enrollment.lesson_time].filter(Boolean).join(' at ')}</span>}
        instructor={!schedule && (teacher ? <div style={{ display: 'flex', alignItems: 'center', gap: spacing.sm }}><Avatar firstName={teacher.split(' ')[0]} lastName={teacher.split(' ').slice(1).join(' ')} size={28} />{enrollment.instructor_person_id && onOpenTeacher ? <ControlButton kind="name" onClick={() => onOpenTeacher(enrollment.instructor_person_id!)}>{teacher}</ControlButton> : teacher}</div> : <div style={{ color: colors.textSecondary }}>Current teacher needs verification</div>)}
        payment={<DetailField label="Payment method" value="Coming soon" />} />
    })}
    {!loading && !student.profile_enrollments?.length && <div style={{ color: colors.textSecondary }}>No current subscriptions</div>}
    {editing && <Modal isOpen size="wide" layout="fixed" ariaLabel="Manage subscription schedule" onClose={() => setEditing(null)} style={{ height: '90dvh' }}>
      <ModalHeader title="Manage subscription schedule" onClose={() => setEditing(null)} />
      <ModalBody><Notice>Calendar changes do not change subscription pricing, payment, attendance or enrollment status.</Notice><OperationalCalendar key={`${tenantId}:${editing}`} tenantId={tenantId} initialSeriesId={editing} /></ModalBody>
    </Modal>}
    {provisioning && <Modal isOpen size="wide" layout="fixed" ariaLabel="Create subscription schedule" onClose={() => setProvisioning(null)} style={{ height: '90dvh' }}>
      <ModalHeader title="Create subscription schedule" onClose={() => setProvisioning(null)} />
      <ModalBody><ProvisionSubscriptionSchedule key={`${tenantId}:${student.id}:${provisioning.id}`} tenantId={tenantId} personId={student.id} enrollment={provisioning} onSaved={() => { setProvisioning(null); setReload(v => v + 1) }} /></ModalBody>
    </Modal>}
  </>
}