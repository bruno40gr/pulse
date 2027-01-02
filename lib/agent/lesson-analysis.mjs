// The model can request aggregates and reference positions in their results.
// Only the local executor sees calendar objects, identities and display labels.
const choice = (...values) => ({ type: 'string', enum: values })
const integer = (minimum, maximum) => ({ type: 'integer', minimum, maximum })
export const object = (properties) => ({
  type: 'object',
  additionalProperties: false,
  properties,
  required: Object.keys(properties),
})
export const instruments =
  'piano voice guitar drums violin flute cello bass ukulele saxophone clarinet trumpet'.split(' ')
export const querySchema = object({
  metric: choice('lessons', 'students', 'teachers', 'minutes'),
  group: choice('total', 'teacher', 'room', 'date', 'program', 'format'),
  from: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
  through: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
  status: choice('scheduled', 'cancelled'),
  program: choice('all', ...instruments),
  format: choice('all', 'private', 'group', 'semiprivate'),
  startHour: integer(0, 23),
  endHour: integer(1, 24),
  order: choice('most', 'least', 'chronological'),
  limit: integer(1, 20),
  focus: choice('all', 'previous', 'first'),
  row: integer(1, 20),
})

export const day = (value) =>
  typeof value === 'string' &&
  /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value)) &&
  new Date(value).toISOString().slice(0, 10) === value
export const shift = (date, n) => new Date(Date.parse(date) + n * 86400000).toISOString().slice(0, 10)
export function validQuery(q) {
  return (
    !!q &&
    Object.keys(q).length === querySchema.required.length &&
    Object.entries(querySchema.properties).every(([key, spec]) => {
      const value = q[key]
      if (spec.enum) return spec.enum.includes(value)
      if (spec.type === 'integer')
        return Number.isInteger(value) && value >= spec.minimum && value <= spec.maximum
      return day(value)
    }) &&
    q.from <= q.through &&
    q.through <= shift(q.from, 92) &&
    q.startHour < q.endHour &&
    (q.order !== 'chronological' || q.group === 'date')
  )
}

const displayDate = (date) =>
  new Date(date).toLocaleDateString('en-US', {
    timeZone: 'UTC',
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  })
function dimension(o, group) {
  switch (group) {
    case 'teacher':
      return [o.teacherId, o.teacherName]
    case 'room':
      return [o.roomId || o.room, o.room]
    case 'program':
      return [o.program, o.program]
    case 'format':
      return [o.serviceType, o.serviceType]
    case 'date':
      return [o.date, displayDate(o.date)]
    case 'total':
      return ['total', 'Total']
  }
}
function minutes(value) {
  if (!/^(?:[01]\d|2[0-3]):[0-5]\d$|^24:00$/.test(value)) throw Error('Missing clock')
  return Number(value.slice(0, 2)) * 60 + Number(value.slice(3))
}
function measure(rows, metric) {
  if (metric === 'lessons') return rows.length
  if (metric === 'minutes')
    return rows.reduce((total, row) => {
      const duration = minutes(row.end) - minutes(row.start)
      if (duration <= 0) throw Error('Invalid duration')
      return total + duration
    }, 0)
  const ids = rows.flatMap((row) => {
    if (metric === 'teachers') return [row.teacherId]
    if (!row.studentIds?.length || row.studentNames?.length > row.studentIds.length)
      throw Error('Incomplete roster')
    return row.studentIds
  })
  if (ids.some((id) => !id || id === 'null' || id === 'undefined')) throw Error('Incomplete records')
  return new Set(ids).size
}

export function analyze(q, calendar, policy, source) {
  if (!validQuery(q)) throw Error('Invalid query')
  if (
    !day(policy.commitments_reviewed_from) ||
    !day(policy.commitments_reviewed_through) ||
    q.from < policy.commitments_reviewed_from ||
    q.through > policy.commitments_reviewed_through
  )
    throw RangeError('Outside reviewed dates')
  const focus = q.focus === 'all' ? null : source?.rows[q.row - 1]
  if (q.focus !== 'all' && (!focus || source.query.group === 'total')) throw Error('Invalid focus')
  const groups = new Map()
  if (q.group === 'total') groups.set('total', { label: 'Total', lessons: [] })
  const seen = new Set()
  for (const o of calendar) {
    if (o.kind !== 'lesson') continue
    if (!day(o.date)) throw Error('Missing date')
    if (o.date < q.from || o.date > q.through) continue
    if (!['Scheduled', 'Cancelled'].includes(o.status) || !o.id || seen.has(o.id))
      throw Error('Invalid occurrence')
    seen.add(o.id)
    if (o.status.toLowerCase() !== q.status) continue
    if (focus && dimension(o, source.query.group)[0] !== focus.key) continue
    if (q.program !== 'all' && o.program.toLowerCase() !== q.program) continue
    if (q.format !== 'all' && o.serviceType.toLowerCase().replace(/[ -]/g, '') !== q.format) continue
    if (q.startHour || q.endHour !== 24) {
      const start = minutes(o.start)
      if (start < q.startHour * 60 || start >= q.endHour * 60) continue
    }
    const [key, label] = dimension(o, q.group)
    if (!key || !label || key === 'null' || key === 'undefined') throw Error('Missing group')
    if (!groups.has(key)) groups.set(key, { label, lessons: [] })
    groups.get(key).lessons.push(o)
  }
  const ranked = [...groups].map(([key, { label, lessons }]) => ({
    key,
    label,
    value: measure(lessons, q.metric),
  }))
  ranked.sort((a, b) =>
    q.order === 'chronological'
      ? a.key.localeCompare(b.key)
      : (q.order === 'least' ? a.value - b.value : b.value - a.value) ||
        a.label.localeCompare(b.label) ||
        a.key.localeCompare(b.key),
  )
  const rows = ranked.filter(
    (r, i) => i < q.limit || (q.order !== 'chronological' && r.value === ranked[q.limit - 1].value),
  )
  return { query: q, rows, focus: focus?.label, count: ranked.length }
}

function amount(value, metric) {
  if (metric === 'minutes')
    return [
      Math.floor(value / 60) ? Math.floor(value / 60) + 'h' : '',
      value % 60 || !value ? (value % 60) + 'm' : '',
    ]
      .filter(Boolean)
      .join(' ')
  const unit = metric === 'students' ? 'distinct student' : metric.slice(0, -1)
  return value + ' ' + unit + (value === 1 ? '' : 's')
}
function render({ query: q, rows, focus, count }) {
  const dates = displayDate(q.from) + (q.from === q.through ? '' : ' – ' + displayDate(q.through))
  const scope = [
    focus,
    q.status === 'scheduled' ? 'Scheduled' : 'Cancelled',
    q.format !== 'all' && q.format,
    q.program !== 'all' && q.program,
    'lessons',
    (q.startHour || q.endHour !== 24) &&
      'starting from ' + q.startHour + ':00 to before ' + q.endHour + ':00',
  ].filter(Boolean)
  if (focus) scope[0] += ' ·'
  const details = scope.join(' ') + ' · ' + dates
  if (!rows.length) return 'No matching lessons.\n' + details
  const top = rows
    .slice(0, 20)
    .map((r) => (q.group === 'total' ? '' : r.label + ' · ') + amount(r.value, q.metric))
  if (rows.length > 20) top.push('Plus ' + (rows.length - 20) + ' tied at the cutoff.')
  if (q.order === 'least' && q.group !== 'total') top.push('Includes only groups with matching lessons.')
  if (count > rows.length && rows.length > 1) top.push('Showing ' + rows.length + ' of ' + count + '.')
  return [...top, details].join('\n')
}
export function present(tables, mode) {
  const parts = tables.map(render)
  const [a, b] = tables
  if (
    mode === 'compare' &&
    a &&
    b &&
    a.query.metric === b.query.metric &&
    a.rows.length &&
    b.rows.length &&
    a.query.group === b.query.group &&
    (a.rows[0].key === b.rows[0].key || a.query.group === 'total')
  ) {
    const diff = b.rows[0].value - a.rows[0].value
    const label = b.query.group === 'total' ? 'Change' : b.rows[0].label
    parts.push(
      label +
        ' · ' +
        (diff === 0 ? 'No change' : (diff > 0 ? '+' : '−') + amount(Math.abs(diff), b.query.metric)),
    )
  }
  if (mode === 'compare' && !b && a.rows.length > 1 && a.query.order === 'most') {
    const [first, second] = a.rows
    const diff = first.value - second.value
    if (diff) parts.push(first.label + ' leads by ' + amount(diff, a.query.metric) + '.')
    else parts.push('The top results are tied.')
  }
  if (mode === 'explain')
    parts.push(
      {
        lessons: 'Each lesson counts once, including a group class.',
        students: 'Each student counts once within each result, even with multiple lessons.',
        minutes: 'Lesson lengths are added together. Breaks and admin time are excluded.',
        teachers: 'Each teacher counts once within each result.',
      }[a.query.metric],
    )
  return parts.join('\n\n')
}
