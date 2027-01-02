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

export const displayDate = (date) =>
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

export function amount(value, metric) {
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

// Tool traces are private. The answer contains only selected evidence.
const headings = { teacher: 'Teacher', program: 'Program', room: 'Room', date: 'Date', format: 'Format' }
const methods = {
  lessons: 'Each lesson counts once, including a group class.',
  minutes: 'This adds scheduled durations. Overlapping entries count separately.',
  students: 'Each student counts once within each result.',
  teachers: 'Each teacher counts once within each result.',
  assignments: 'Each scheduled duty counts once.',
  events: 'Each scheduled event counts once.',
}
// The model writes the sentence. Names, quantities, scope and supporting
// comparisons are substituted from verified rows, never copied from prose.
function sentenceParts(sentence, subject, q) {
  if (typeof sentence !== 'string' || sentence.length > 125) return null
  const parts = sentence.split(/(\{subject\}|\{amount\})/)
  if (
    parts.filter((p) => p === '{amount}').length !== 1 ||
    parts.filter((p) => p === '{subject}').length !== Number(!!subject)
  )
    return null
  const prose = parts.filter((_, i) => i % 2 === 0).join(' ')
  if (
    /[^a-zA-Z ’',.?!–-]|\b(?:paid|received|saved|booked|sent|approved|completed|yesterday|today|tomorrow|always|never|first|second|third|zero|one|two|three|four|five|six|seven|eight|nine|ten)\b/i.test(
      prose,
    )
  )
    return null
  if (q.order !== 'most' && /\b(most|highest|busiest|leads)\b/i.test(prose)) return null
  if (q.order !== 'least' && /\b(lowest|least|fewest)\b/i.test(prose)) return null
  return parts
}
export function compose(tables, selection) {
  const { result, other, view, size } = selection
  if (
    !['single', 'list', 'compare', 'explain'].includes(view) ||
    !Number.isInteger(size) ||
    size < 1 ||
    size > 20 ||
    ![result, other].every((i) => Number.isInteger(i) && i >= 0 && tables[i])
  )
    throw Error('Missing evidence')
  const a = tables[result],
    b = tables[other]
  const compare = view === 'compare'
  const sameScope =
    a.read.name === b.read.name &&
    a.focus === b.focus &&
    Object.keys(a.read.args).every((k) => k === 'limit' || a.read.args[k] === b.read.args[k])
  const pair = compare && !sameScope
  const blocks = (pair ? [a, b] : [a]).map((table) => {
    const { rows, query: q, focus, read } = table
    const metric = read.args.metric
    const label =
      metric === 'minutes'
        ? 'Scheduled time'
        : metric === 'students'
          ? 'Distinct students'
          : metric[0].toUpperCase() + metric.slice(1)
    const dates = displayDate(q.from) + (q.through === q.from ? '' : ' – ' + displayDate(q.through))
    const filters = [
      focus,
      read.name === 'lessons'
        ? q.status === 'cancelled'
          ? 'Cancelled'
          : 'Scheduled'
        : read.name === 'events'
          ? 'Events'
          : 'Duties',
      read.args.kind && read.args.kind !== 'all' && read.args.kind,
      q.format !== 'all' && q.format,
      q.program !== 'all' && q.program,
      (q.startHour || q.endHour !== 24) && 'Starts ' + q.startHour + ':00 to before ' + q.endHour + ':00',
    ].filter(Boolean)
    const caption = filters.join(' · ') + ' · ' + dates
    const n = view === 'list' ? size : compare && !pair ? 2 : 1
    const visible = rows.filter(
      (r, i) => i < n || (q.order !== 'chronological' && r.value === rows[n - 1]?.value),
    )
    const first = visible[0]
    const isList = visible.length > 1
    const items = isList
      ? visible
          .slice(0, 20)
          .map((r) => ({
            label: r.label,
            value: metric === 'minutes' ? amount(r.value, metric) : String(r.value),
          }))
      : []
    const title =
      read.name === 'duties' && q.group === 'teacher'
        ? 'Staff'
        : read.name === 'events' && q.group === 'program'
          ? 'Event type'
          : headings[q.group]
    const subject = !first || q.group === 'total' || isList ? '' : first.label
    const summary = !first ? 'No matching ' + read.name + '.' : isList ? '' : amount(first.value, metric)
    const phrase =
      subject && q.group === 'teacher' && table.count > 1
        ? ' has the ' +
          (q.order === 'least' ? (metric === 'minutes' ? 'least' : 'fewest') : 'most') +
          ' ' +
          (metric === 'minutes'
            ? read.name === 'lessons'
              ? 'teaching time'
              : 'duty time'
            : label.toLowerCase()) +
          ' ('
        : ''
    const detail = phrase && metric !== 'minutes' ? String(first.value) : summary
    const parts = !pair && first && !isList && sentenceParts(selection.sentence, subject, q)
    const prose = parts
      ? parts.map((part, i) => ({
          bold: i % 2 === 1,
          text: part === '{amount}' ? summary : part === '{subject}' ? subject : part,
        }))
      : undefined
    const notes = [
      (view === 'explain' || selection.insight === 'method') && methods[metric],
      visible.length > 20 && 'Additional results are tied at the cutoff.',
      q.order === 'least' && q.group !== 'total' && 'Includes only groups with matching entries.',
    ].filter(Boolean)
    if (
      !compare &&
      selection.insight === 'lead' &&
      q.order === 'most' &&
      rows.length >= 2 &&
      first.value > rows[1].value
    )
      notes.push(amount(first.value - rows[1].value, metric) + ' ahead of ' + rows[1].label + '.')
    return { prose, subject, phrase, summary: detail, caption, items, title: title || '', label, notes }
  })
  if (compare && a.rows.length) {
    const x = a.rows[0],
      y = pair ? b.rows[0] : a.rows[1]
    if (y && a.read.args.metric === b.read.args.metric && a.read.name === b.read.name) {
      const gap = Math.abs(x.value - y.value)
      blocks[0].notes.push(gap ? 'Difference of ' + amount(gap, a.read.args.metric) + '.' : 'Both are equal.')
    }
  }
  const answer = blocks
    .map((block) =>
      [
        block.prose
          ? block.prose.map((p) => p.text).join('')
          : block.phrase
            ? block.subject + block.phrase + block.summary + ').'
            : block.subject
              ? [block.subject, block.summary].join(' · ')
              : block.summary,
        ...(block.items.length
          ? [block.title + ' · ' + block.label, ...block.items.map((r) => r.label + ' · ' + r.value)]
          : []),
        block.caption,
        ...block.notes,
      ]
        .filter(Boolean)
        .join('\n'),
    )
    .join('\n\n')
  return { answer, blocks }
}
