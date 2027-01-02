type AttendanceRecordRow = {
  session_date: string
  status: string
}

export function computeAttendanceSignals(value: unknown, now = Date.now()) {
  const records: AttendanceRecordRow[] = (Array.isArray(value) ? value : []).flatMap((r) => {
    if (!r || typeof r !== 'object') return []
    const rec = r as Record<string, unknown>
    if (typeof rec.session_date === 'string' && typeof rec.status === 'string') {
      return [{ session_date: rec.session_date, status: rec.status }]
    }
    return []
  })


  const fourWeeksAgo = now - 28 * 24 * 60 * 60 * 1000
  const isAttended = (s: string) => s === 'attended' || s === 'late'

  const sorted = records.filter(r => Date.parse(r.session_date) <= now && !/cancel/i.test(r.status))
    .sort((a,b) => Date.parse(b.session_date) - Date.parse(a.session_date))

  let attended4 = 0
  let sessions4 = 0
  for (const r of sorted) {
    const t = new Date(r.session_date).getTime()
    if (t >= fourWeeksAgo && (isAttended(r.status) || r.status === 'no_show')) {
      sessions4++
      if (isAttended(r.status)) attended4++
    }
  }

  let consecutiveMissed = 0
  for (const r of sorted) {
    if (r.status !== 'no_show') break
    consecutiveMissed++
  }

  let streak = 0
  for (const r of sorted) {
    if (isAttended(r.status)) streak++
    else break
  }

  return {
    latest_session: sorted[0]?.session_date.slice(0,10) ?? null,
    last_4_weeks: sessions4 > 0 ? `${attended4}/${sessions4}` : null,
    rate_percent: sessions4 > 0 ? Math.round((attended4 / sessions4) * 100) : null,
    consecutive_missed: consecutiveMissed,
    streak,
  }
}
