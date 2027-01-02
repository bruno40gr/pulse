import { analyze, object, querySchema, validQuery } from './lesson-analysis.mjs'

const choice = (...values) => ({ type: 'string', enum: values })
const tool = (name, description, parameters) => ({
  type: 'function',
  function: { name, description, parameters, strict: true },
})
const index = { type: 'integer', minimum: 0, maximum: 3 }
const { from, through, order, limit, startHour, endHour } = querySchema.properties
const range = { from, through, startHour, endHour, order, limit }
const tools = [
  tool(
    'lessons',
    'Count classes, distinct students or teachers, or sum scheduled teaching minutes. Group, rank and filter. Each class counts once. Use focus previous or first plus row for drill-down.',
    querySchema,
  ),
  tool(
    'duties',
    'Scheduled front desk and admin assignments or assigned minutes, excluding cancelled duties. Not payroll or actual hours worked.',
    object({
      ...range,
      kind: choice('all', 'admin', 'front-desk'),
      metric: choice('assignments', 'minutes'),
      group: choice('total', 'date', 'teacher', 'format'),
    }),
  ),
  tool(
    'events',
    'Scheduled calendar events or event minutes, excluding lessons. Does not establish band rehearsal attendance.',
    object({
      ...range,
      metric: choice('events', 'minutes'),
      group: choice('total', 'date', 'room', 'program'),
    }),
  ),
  tool(
    'present',
    'Pick the evidence to display. By default show a single result. Only use list for an explicit list, ranking or breakdown. Use compare for two results or the lead over second. Use explain to include counting method. Set other equal to result unless comparing two different results.',
    object({
      result: index,
      other: index,
      view: choice('single', 'list', 'compare', 'explain'),
      size: limit,
      sentence: {
        type: 'string',
        description:
          'Write a concise sentence in the user’s language. Include {subject} and {amount} exactly once for a grouped result, only {amount} for a total. The amount includes units. No names, numbers, dates, actions or unsupported claims. Empty for lists.',
      },
      insight: choice('none', 'method', 'lead'),
    }),
  ),
  tool(
    'clarify',
    'Ask a short, specific question when necessary. Never assert facts or actions.',
    object({ question: { type: 'string' } }),
  ),
  tool(
    'specialist',
    'Return to the existing dedicated workflow for inquiries, reports, family lookups, attendance, coverage, hours, availability, bookings or action requests.',
    object({}),
  ),
]
export const functions = tools
const reads = new Map(tools.slice(0, 3).map((x) => [x.function.name, x.function.parameters]))
export function validRead(name, args) {
  const schema = reads.get(name)
  if (!schema || !args || Object.keys(args).length !== schema.required.length) return false
  if (name === 'lessons') return validQuery(args)
  return (
    Object.entries(schema.properties).every(([key, s]) =>
      s.enum ? s.enum.includes(args[key]) : Object.hasOwn(args, key),
    ) && validQuery(normalize(args))
  )
}
function normalize(q) {
  return {
    from: q.from,
    through: q.through,
    startHour: q.startHour,
    endHour: q.endHour,
    limit: q.limit,
    order: q.order,
    group: q.group,
    metric: q.metric === 'minutes' ? 'minutes' : 'lessons',
    format: 'all',
    program: 'all',
    focus: 'all',
    row: 1,
    status: 'scheduled',
  }
}
export function execute(read, calendar, policy, source) {
  const { name, args } = read
  if (!validRead(name, args)) throw Error('Invalid tool arguments')
  const rows =
    name === 'lessons'
      ? calendar
      : calendar
          .filter((o) =>
            name === 'events'
              ? o.kind === 'event'
              : ['admin', 'front-desk'].includes(o.kind) && (args.kind === 'all' || o.kind === args.kind),
          )
          .map((o) => ({ ...o, kind: 'lesson' }))
  const result = analyze(name === 'lessons' ? args : normalize(args), rows, policy, source)
  return { ...result, read }
}
