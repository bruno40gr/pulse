'use client'

import EnrollmentEditor, { type StaffEnrollmentProps } from '@/components/enrollment/StaffEnrollment'
import { useCalendarEnrollment } from '@/beta-source/app/odeon-demo/CalendarEnrollmentContext'

export { PersonPicker } from '@/components/enrollment/StaffEnrollment'

/** Beta supplies fictional context to the one main-app enrollment editor. */
export default function StaffEnrollment(props: StaffEnrollmentProps = {}) {
  const calendar = useCalendarEnrollment()
  return <EnrollmentEditor {...props} services={props.services ?? calendar?.services} />
}
