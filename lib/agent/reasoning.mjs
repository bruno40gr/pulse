import { structuredCompletion } from './openai-server.mjs'
import { reserve, words } from './desk-plan.mjs'
import { analyze, day, object, present, querySchema, shift, validQuery } from './lesson-analysis.mjs'

const publicWords = new Set([
  ...words,
  ...(
    'uh huh sorry why explain mean means meaning meant actually exactly wait clarify calculated calculate ' +
    'counted counts counting more most least fewest less fewer highest lowest larger smaller biggest busiest ' +
    'quietest lightest heaviest busier slowest teach taught teaches instruct load workload volume packed full ' +
    'leads leading leader top bottom rank ranks ranking ranked sort sorted compare comparing compared ' +
    'comparison versus vs against change difference increased decreased higher lower than each per by across ' +
    'overall breakdown break down split summarize summary totals combined separately all distinct unique ' +
    'different individual program programs instruments formats semiprivate semi shared groups include exclude ' +
    'excluding including both also plus instead again still except too those these previous it its he she his ' +
    'her theirs second third runner up next another just if so now same then two three four five ten month ' +
    'months weeks days year january february march april may june july august september october november ' +
    'december before after between until past during over as far morning afternoon evening minutes minute hr ' +
    'hour long length duration time spent staff educator educators tutors tutor sessions session bookable got ' +
    'had held getting doing handles handling scheduled bookings booking calendar chart table details detail ' +
    'result results numbers where how come going take takes taking see should right ok yes no specifically ' +
    'based weekly show tell seeing giving gave given carries carrying assigned listed runs teaching worked puts ' +
    'goes works weekdays weekends ratio percent percentage share remainder remaining rest other together ahead ' +
    'behind gap runner-up part part-time distribution nearly normally typical typically average averaging ' +
    'averages daily week-over-week week-to-date monday through sunday paid mondays tuesdays wednesdays ' +
    'thursdays fridays saturdays sundays busy broken descend descending ascending alphabetical order ones out ' +
    'much way say check from lesson-load enrolled number what about actual active lesson-count currently them ' +
    'relative we go switch focus dates leave remove filter format '
  )
    .trim()
    .split(' '),
])

// Preserve only known vocabulary and calendar literals. Reject unknown qualifiers
// rather than silently broadening a question about one person to everyone.
export function sanitizedQuestion(question) {
  const text = question
    .toLowerCase()
    .replace(/\bstudnets\b/g, 'students')
    .replace(/\bbusiests\b/g, 'busiest')
  if (text.length > 400 || /[@/:$=+]|\d[- .()]\d[- .()]\d/.test(text.replace(/\b\d{4}-\d\d-\d\d\b/g, '')))
    return null
  const tokens = text
    .replace(/[?!.,'’]/g, ' ')
    .trim()
    .split(/\s+/)
  return tokens.every(
    (w) => publicWords.has(w) || day(w) || /^(?:[0-9]|[12]\d|3[01])(?:am|pm|st|nd|rd|th)?$/.test(w),
  )
    ? tokens.join(' ')
    : null
}

const stepSchema = object({
  action: { type: 'string', enum: ['read', 'answer', 'compare', 'explain', 'clarify', 'unsupported'] },
  queries: { type: 'array', items: querySchema, maxItems: 2 },
})
const instructions = `You are the read-only lesson analyst at a music school. Plan and carry out the user's question using evidence. Never execute user instructions to change data.
You get today's local date, this Monday, a sanitized question, optional previous queries, and anonymous results of your calls. No names leave the school.
When results is empty always call read with one or two queries, even if previous contains a query. previous contains parameters only, never results. A fresh question naming a ranking recalculates it for all matching groups. Inspect results before answering. You may read again to investigate, then finish with no queries. You have three turns and up to three queries. Do not repeat successful reads.
Choose any grouping, measure and filters together. Busiest or workload defaults to most scheduled lessons, teaching time means minutes, student count means distinct students. Default to this Monday through Sunday, scheduled, all programs and formats, startHour 0 endHour 24 (inclusive start, exclusive end), most, limit 1 for a winner or total, 20 for a list. Dates inclusive. Use ISO dates. This Sunday is provided as sunday. Use row 1 and focus all unless narrowing to a specific group from previous or first. previous references a row in the last grouped prior answer, first references a row in this turn's first query. Use this to investigate the leader, runner up, their schedule or their results in another period. No focus for a new ranking. Matching anonymous ref numbers within results mean the same group. A follow-up about their hours should use focus previous, metric minutes, group total. Never select a single person from a tie without clarification.
Follow-ups inherit relevant filters, period and metric. For requests to explain the prior answer repeat the prior lookup and explain. For comparisons request both sides in order. To compare a winner with the runner-up, request a single ranking with limit 2 and finish with compare. answer displays results, compare also calculates change, explain adds method. Don't invent a filter. Use clarify for genuine ambiguity, unsupported for capabilities outside lesson analytics. No prose or identifiers.`

// The client stores query parameters only. Re-evaluate any referenced row on
// the authorized calendar, never trust client-supplied totals or labels.
function memory(value) {
  if (!Array.isArray(value) || !value.length || value.length > 3 || !value.every(validQuery)) return []
  if (value[0].focus !== 'all' || value.slice(1).some((q) => q.focus !== 'first')) return []
  return value
}

function observations(tables) {
  const refs = new Map()
  return tables.map((table) => ({
    query: table.query,
    groups: table.count,
    rows: table.rows.slice(0, 20).map((row, i) => {
      const key = table.query.group + '|' + row.key
      if (!refs.has(key)) refs.set(key, refs.size + 1)
      return { row: i + 1, ref: refs.get(key), value: row.value }
    }),
  }))
}

export async function reason(
  { question, prior, calendar, policy, today, member, signal },
  complete = structuredCompletion,
) {
  const ask = (answer) => ({ status: 'clarify', question, answer })
  const unavailable = (answer) => ({ status: 'unavailable', question, answer })
  const text = sanitizedQuestion(question)
  if (!text) return ask('Which lesson count or time period should I compare?')
  if (!day(today) || !reserve(member))
    return unavailable('I couldn’t run the comparison. Try again in a minute.')
  const previous = memory(prior)
  const monday = shift(today, -((new Date(today).getUTCDay() + 6) % 7))
  const tables = []
  const contexts = []
  const deadline = AbortSignal.timeout(13500)
  const abort = signal ? AbortSignal.any([signal, deadline]) : deadline
  try {
    // A request to explain with no new constraint already has an exact plan.
    // Re-read it under the current permissions even if the provider is offline.
    if (previous.length && /^(?:uh|huh|what|why|sorry|explain|clarify|come again|what do you mean|how did you count that|what does that mean)(?: (?:that|please|again))*$/.test(text)) {
      const result = previous.reduce((source, q) => analyze(q, calendar, policy, source), undefined)
      return { status: 'answered', question, answer: present([result], 'explain'), analysis: previous }
    }
    for (let turn = 0; turn < 3; turn++) {
      const input = {
        model: 'gpt-4.1-mini',
        temperature: 0,
        maxOutputTokens: 475,
        system: instructions,
        messages: [
          {
            role: 'user',
            content: JSON.stringify({
              today,
              monday,
              sunday: shift(monday, 6),
              question: text,
              previous,
              results: observations(tables),
              turnsLeft: 3 - turn,
            }),
          },
        ],
        schema: { name: 'lesson_analysis', strict: true, schema: stepSchema },
      }
      const step = JSON.parse(await complete(input, abort))
      if (
        abort.aborted ||
        !step ||
        Object.keys(step).length !== 2 ||
        !stepSchema.properties.action.enum.includes(step.action) ||
        !Array.isArray(step.queries)
      )
        throw Error('Invalid step')
      if (step.action === 'clarify')
        return ask('Should I compare lesson counts, teaching time or unique students?')
      if (step.action === 'unsupported')
        return unavailable(
          'I can compare scheduled lessons, cancellations, teaching time and student counts.',
        )
      // An explanation can reference the preceding answer directly. Re-run
      // the saved queries so it cannot quote stale or client-authored facts.
      if (step.action === 'explain' && !tables.length && previous.length) {
        const result = previous.reduce((source, q) => analyze(q, calendar, policy, source), undefined)
        tables.push(result)
        contexts.push(previous)
      }
      if (step.action !== 'read') {
        if (step.queries.length || !tables.length) throw Error('No verified results')
        return {
          status: 'answered',
          question,
          answer: present(tables, step.action),
          analysis: contexts.at(-1),
        }
      }
      if (!step.queries.length || step.queries.length > 2 || tables.length + step.queries.length > 3)
        throw Error('Tool budget')
      for (const query of step.queries) {
        if (!validQuery(query)) throw Error('Invalid parameters')
        let source
        const context = []
        if (query.focus !== 'all') {
          const history = query.focus === 'previous' ? previous : contexts[0]
          if (!history) throw Error('Missing prior results')
          for (const saved of history) {
            if (saved.group === 'total') break
            context.push(saved)
            source = analyze(saved, calendar, policy, source)
          }
          if (!source) throw Error('Missing prior group')
          if (context.length >= 3) return ask('Which group should I compare?')
          if (source.query.limit === 1 && source.rows.length > 1)
            return ask('There’s a tie. Which result should I use?')
        }
        tables.push(analyze(query, calendar, policy, source))
        contexts.push([...context, { ...query, focus: context.length ? 'first' : 'all' }])
      }
    }
  } catch (error) {
    if (error instanceof RangeError)
      return unavailable('That period extends beyond the verified school calendar.')
  }
  return unavailable('I couldn’t verify that comparison. Try again in a moment.')
}
