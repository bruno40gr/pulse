type EnrollmentLike = {
  service_type?: string | null
  plan_name?: string | null
  session_name?: string | null
  instrument?: string | null
  lesson_day?: string | null
  lesson_time?: string | null
  custom_fields?: Record<string, unknown> | null
}

function norm(value: unknown): string {
  return String(value ?? '').trim().toLowerCase()
}

function isALaCarteText(value: string): boolean {
  return /(?:^|[\s_-])[aà][\s_-]?la[\s_-]?carte(?:$|[\s_-])|(?:^|[\s_-])single[\s_-]?visit(?:$|[\s_-])/.test(value)
}

/** A one-off lesson/visit is not a subscription, even while its enrollment is still open. */
export function isALaCarteEnrollment(enrollment?: EnrollmentLike | null): boolean {
  if (!enrollment) return false
  const values = [
    enrollment.custom_fields?.service_name,
    enrollment.custom_fields?.source_plan_name,
    enrollment.custom_fields?.source_service_name,
    enrollment.plan_name,
    enrollment.session_name,
    enrollment.custom_fields?.plan_name,
    enrollment.custom_fields?.session_name,
  ]
  return values.some(value => isALaCarteText(norm(value)))
}

export function isNonStudentBooking(enrollment?: EnrollmentLike | null): boolean {
  if (!enrollment) return false

  const instructor = norm(enrollment.custom_fields?.instructor)
  const planName = norm(enrollment.plan_name ?? enrollment.custom_fields?.plan_name)
  const sessionName = norm(enrollment.session_name ?? enrollment.custom_fields?.session_name)
  const serviceType = norm(enrollment.service_type ?? enrollment.custom_fields?.service_type)
  const instrument = norm(enrollment.instrument ?? enrollment.custom_fields?.instrument)
  const lessonDay = norm(enrollment.lesson_day ?? enrollment.custom_fields?.lesson_day)
  const lessonTime = norm(enrollment.lesson_time ?? enrollment.custom_fields?.lesson_time)
  const combined = [planName, sessionName, serviceType, instrument].filter(Boolean).join(' ')

  if (/(rehearsal|rehearse|room rental|room booking|studio rental|studio booking|booking)/.test(combined)) {
    return true
  }

  // Admin-staff band records are room/service relationships, not student lessons,
  // even when the enrollment column says "band" rather than "private".
  return instructor === 'admin staff'
    && !planName
    && !!sessionName
    && !lessonDay
    && !lessonTime
    && instrument === 'band'
    && ['band', 'private', ''].includes(serviceType)
}
