/** Format date-only values in UTC so the school date never shifts with the browser zone. */
export function eventDateRange(start: string, end = start) {
  const format = (value: string, year = true) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return value || 'Date to be assigned'
    const date = new Date(`${value}T00:00:00Z`)
    if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) return value
    const day = date.getUTCDate()
    const suffix = day % 100 >= 11 && day % 100 <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' }[day % 10] || 'th')
    return `${date.toLocaleDateString('en-US', { month: 'long', timeZone: 'UTC' })} ${day}${suffix}${year ? `, ${date.getUTCFullYear()}` : ''}`
  }
  return !end || start === end ? format(start) : `${format(start, start.slice(0, 4) !== end.slice(0, 4))} through ${format(end)}`
}

export function eventTimeRange(start: string, duration: number) {
  const minutes = Number(start.slice(0, 2)) * 60 + Number(start.slice(3, 5))
  const format = (total: number) => {
    const hour = Math.floor(total / 60) % 24
    const minute = total % 60
    return `${hour % 12 || 12}${minute ? `:${String(minute).padStart(2, '0')}` : ''} ${hour < 12 ? 'AM' : 'PM'}`
  }
  return `${format(minutes)} until ${format(minutes + duration)}`
}

export function eventWhere(school: string | undefined, location: string | undefined, rooms: string[]) {
  return [...new Set([school, location, ...rooms].filter(value => value?.trim()))].join(' · ') || 'To be assigned'
}

/** Preserve distinct session restrictions rather than inventing a combined age range. */
export function eventAgeRange(sessions: { name: string; ages: string }[]) {
  const labels = sessions.map(session => session.ages.trim() || 'All ages')
  return new Set(labels).size <= 1 ? labels[0] || 'All ages'
    : sessions.map((session, index) => `${session.name.trim() || `Session ${index + 1}`}: ${labels[index]}`).join(' · ')
}

export function eventCapacity(sessions: { name: string; capacity: number }[], fallback: number) {
  const label = (capacity: number) => `${capacity} ${capacity === 1 ? 'participant' : 'participants'}`
  return new Set(sessions.map(session => session.capacity)).size <= 1 ? label(sessions[0]?.capacity ?? fallback)
    : sessions.map((session, index) => `${session.name.trim() || `Session ${index + 1}`}: ${label(session.capacity)}`).join(' · ')
}