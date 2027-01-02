import { teachingMatch } from '@/lib/contact-subscription-rate'
import { availabilityAnswer } from './availability'
import { lessonRatesFor, offeredLengths, serviceHasOwnPrice } from '@/lib/school-setup-content'

type Inputs = Parameters<typeof availabilityAnswer>
type Context = { kind: 'inquiry'; service: string; weekday: string; time: string; duration: number; semi: boolean; after: boolean; level?: string; starter?: boolean; afternoon?: boolean }
const days = ['sunday','monday','tuesday','wednesday','thursday','friday','saturday']

export function inquiry(school: Inputs[0], calendar: Inputs[1], workspace: Inputs[2], question: string, prior?: Context, now = new Date()) {
  const ask = (answer: string) => ({ status: 'clarify', question, answer })
  const q = question.toLowerCase().replace(/\bhalf (?:an )?hour\b/g,'30 minutes').replace(/\b(?:one|an) hour\b/g,'60 minutes').replace(/\bshared lessons?\b/g,'semi-private lessons')
  const previous = prior?.kind === 'inquiry' ? prior : undefined
  const words = q.split(/[^a-z]+/)
  const subjects = school.services.filter(s => (' ' + words.join(' ') + ' ').includes(' ' + s.values.name.toLowerCase() + ' '))
  const service = subjects[0] ?? school.services.find(s => s.id === previous?.service)
  if (!service || subjects.length > 1) return ask('Which instrument should I check?')
  const weekdays = days.filter(day => words.includes(day) || words.includes(day+'s'))
  const weekday = weekdays[0] ?? previous?.weekday
  const times = q.match(/\b(?:1[0-2]|0?[1-9])(?::[0-5]\d)?\s*(?:am|pm)\b/g) ?? []
  const afternoon = !times.length && (/after[ -]school/.test(q) || previous?.afternoon === true)
  const time = times[0] ?? (afternoon ? '3pm' : previous?.time)
  const starter = /never played|first time|beginner|from scratch|no experience/.test(q) || previous?.starter === true
  if (weekdays.length > 1 || times.length > 1 || /\b(before|between|until|today|tomorrow|group|trial|once|send|book|enroll|confirm|except|earlier|later|not)\b|\d[-/]\d/.test(q))
    return ask('Which weekday and start time should I check for weekly lessons? Include AM or PM.')
  const semi = /semi[ -]?private/.test(q) || (!words.includes('private') && previous?.semi === true)
  const format = semi ? 'semi' : 'private'
  const lengths = offeredLengths(service.values, format)
  const duration = Number(q.match(/\b(\d+)\s*-?\s*min(?:ute)?s?\b/)?.[1] ?? previous?.duration ?? lengths[0])
  if (!lengths.includes(duration)) return ask('Which lesson length should I check? Options are ' + lengths.join(' or ') + ' minutes.')
  const after = afternoon ? false : times.length ? words.includes('after') : previous?.after === true
  const requests = [...q.matchAll(/\blevel\s*(\d+)\b/g)]
  const unclear = requests.length > 1 || /\b(?:intermediate|advanced|novice)\b/.test(q) ||
    (/\blevels?\b/.test(q) && !requests.length)
  const level = unclear ? 'unknown' : requests.length ? 'level' + requests[0][1] :
    previous?.service === service.id ? previous.level : undefined
  const schedule = { kind: 'inquiry', service: service.id, weekday, time, after, semi, duration, level, starter, afternoon }
  const candidates = school.teachers.filter(t => t.instruments.includes(service.values.name))
  const offered = JSON.parse(service.values.levelIds || '[]')
  const allowed = (school.levels ?? []).filter(l => Array.isArray(offered) && offered.includes(l.id))
  const selected = allowed.find(l => l.id === level)
  if (level !== undefined && !selected)
    return { status: 'answered', question, schedule, answer: 'I need a school level offered for ' + service.values.name + '. ' + allowed.map(l => l.name).join(', ') }
  const qualified = selected ? candidates.filter(t => teachingMatch(workspace.setup, t.id,
    { service: service.id, level: selected.id, minutes: duration, plan: '' }) === true) : candidates
  if (!qualified.length) return { status: 'answered', question, schedule, answer: 'I couldn’t verify a teacher for ' + service.values.name + (selected ? ' at ' + selected.name : '') + '. Check staff assignments.' }
  const ids = JSON.parse(service.values.planIds || '[]')
  const plans = (workspace.setup.plans ?? []).filter(p => Array.isArray(ids) && ids.includes(p.id) &&
    p.values.kind === 'Subscription' && p.values.basis === 'Per scheduled lesson' && p.values.cadence === 'Monthly')
  const rates = plans.length === 1 ? lessonRatesFor(serviceHasOwnPrice(service.values) ? service.values : plans[0].values, format).filter(r => r.minutes === duration) : []
  const subject = duration + '-minute ' + (semi ? 'semi-private ' : 'private ') + service.values.name
  const price = rates.length === 1 && /^\d+(\.\d{1,2})?$/.test(rates[0].price) ?
    '$' + rates[0].price + ' per scheduled lesson, billed monthly.' : ''
  if (!weekday || !days.includes(weekday) || typeof time !== 'string' || !/^(?:1[0-2]|0?[1-9])(?::[0-5]\d)?\s*(am|pm)$/.test(time)) {
    const missing = !weekday && !time ? 'weekday and start time' : !weekday ? 'weekday' : 'start time'
    return { status:'answered', question, schedule, answer: subject + ' · ' + (price || 'Verify pricing in school setup.') +
      '\n\nDraft reply\nThanks for asking about ' + subject + ' lessons! ' + (price ? 'The rate is ' + price + ' ' : '') + 'What ' + missing + ' would work for you?' }
  }
  const matches: { start: string; line: string }[] = []
  const minutes = (label: string) => Number(label.split(':')[0]) % 12 * 60 + Number(label.split(':')[1].slice(0,2)) + (label.endsWith('PM') ? 720 : 0)
  let through = ''
  const possible = new Set<string>()
  for (const teacher of qualified) {
    const probe = (day: string) => availabilityAnswer(school, calendar, workspace,
      day + ' ' + (after ? 'after ' : 'at ') + time,
      { teacher: teacher.id, service: service.id, day: '', duration, after: 0 }, now, undefined, semi)
    const first = probe(weekday)
    if (!('schedule' in first)) return ask(first.answer)
    const start = Date.parse(first.schedule.day)
    let slots = first.openings?.slots ?? []
    for (let week = 1; week < 8 && slots.length; week++) {
      const date = new Date(start + week * 604800000).toISOString().slice(0,10)
      const next = probe(date)
      if (!('schedule' in next)) return ask(next.answer)
      slots = slots.filter(slot => next.openings?.slots.some(s => s.start === slot.start))
    }
    if (slots.length) through = new Date(start + 7 * 604800000).toISOString().slice(0,10)
    slots.forEach(slot => possible.add(slot.start))
    if (slots.length) matches.push({ start: slots[0].start, line: teacher.name + ' · ' + slots.map(s => s.start).join(', ') })
  }
  const day = weekday[0].toUpperCase() + weekday.slice(1)
  const result = matches.length ? 'Possible ' + day + ' times across eight weeks through ' + through + '\n' + matches.sort((a,b) => minutes(a.start) - minutes(b.start)).map(m => m.line).join('\n') :
    'No consistent time found among the first three openings per teacher. Try a different start time.'
  const draft = 'Thanks for asking about ' + subject + ' lessons! ' + (price ? 'The rate is ' + price + ' ' : '') +
    (matches.length ? 'Would ' + day + ' at ' + new Intl.ListFormat('en-US', {type:'disjunction'}).format([...possible].sort((a,b) => minutes(a) - minutes(b)).slice(0,3)) + ' work for you? I’ll confirm availability once we check the fit. ' : 'Could another day work for you? ') +
    (selected || starter ? '' : 'Has your child played before?')
  return { status: 'answered', question, schedule, answer: subject + ' · ' + (price || 'Verify pricing in school setup.') + '\n' + (afternoon ? 'Searching from 3 PM for after-school options.\n' : '') + result +
    (selected ? '\n' + selected.name + ' teacher qualifications verified.' + (semi ? ' Check partner fit.' : '') : '\nCheck student level' + (semi ? ' and partner fit' : '') + ' before offering a time.') + '\n\nDraft reply\n' + draft }
}
