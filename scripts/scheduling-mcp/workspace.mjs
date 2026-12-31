// Local browser rehearsal. The date stays fixed, while offers expire in real time.
import { seed, preview, run, teacherBooked } from './move-engine.mjs'

const clock = Date.parse('2027-01-12T12:00Z')
const days = ['Tuesday', 'Wednesday', 'Thursday', 'Friday']
const pad = (n) => String(n).padStart(2, '0')
export const time = (start) => {
  const hour = Number(start.slice(11, 13))
  return (hour % 12 || 12) + start.slice(13) + (hour < 12 ? ' AM' : ' PM')
}
export const date = (start) => days[Number(start.slice(8, 10)) - 12] + ', Jan ' + Number(start.slice(8, 10))
export const lessons = (school) => school.lessons.filter((l) => l.account === 'example')
export const createWorkspace = () => ({ school: seed(Date.now()), threads: [] })

function call(school, input, now) {
  school.origin = now
  return run(school, 'staff', input, now)
}

export function dismiss(school, offer) {
  if (offer) call(school, { tool: 'withdraw_move', reference: offer.reference }, Date.now())
}

export function confirm(school, offer, now = Date.now()) {
  const request = school.requests.find(r => r.reference === offer.reference)
  if (!request || JSON.stringify(request.review.proposed) !== JSON.stringify(offer.proposed) ||
    JSON.stringify(request.review.original) !== JSON.stringify(offer.original))
    return { text: 'The lesson changed. Review the time again.' }
  const result = call(
    school,
    { tool: 'confirm_move', reference: offer.reference, decision: offer.action },
    now,
  )
  if (result.outcome === 'pending')
    return { text: 'Staff review requested. The original time stays booked.' }
  if (result.outcome === 'expired') return { text: 'This time expired. Which time should I check again?' }
  if (result.outcome !== 'approved') return { text: 'The schedule changed. Please check the lesson again.' }
  const l = result.current
  return {
    text: `${l.student}’s lesson with ${l.teacher} moved to ${date(l.start)} at ${time(l.start)}.`,
    saved: true,
  }
}

/** @param {number} [finishBy] Latest permitted end in school minutes after midnight. */
export function respond(school, context, prompt, now = Date.now(), finishBy = undefined) {
  if (school.grants.staff !== true) return { text: 'Staff access is required.' }
  const q = prompt.toLowerCase()
  const named = lessons(school).filter((l) => new RegExp('\\b' + l.student.toLowerCase() + '\\b').test(q))
  if (named.length > 1) return { text: 'Choose one student at a time. Sarah or Leo?', context: {} }
  if (named.length && context.student !== named[0].student)
    context = { ...(context.student ? {} : context), student: named[0].student }
  const l = lessons(school).find((l) => l.student === context.student)
  const mentioned = days.filter((d) => q.includes(d.toLowerCase()))
  if (mentioned.length > 1 && !/\bto\b/.test(q))
    return { text: 'Which day should I try first?', context, choices: mentioned }
  const day = days.indexOf(mentioned.at(-1))
  if (
    /\b(sunday|saturday|monday|next week|weekly|recurring|permanent|every|tomorrow|today|cancel|guitar|refund|charge my|extra lesson|permanently|before|instead of alex|other teacher|different teacher|next month)\b/.test(
      q,
    )
  )
    return { text: 'I can check one-time piano moves for January 12–15 only. No change made.' }
  if (day >= 0) context = { ...context, day }
  if (finishBy !== undefined) context = { ...context, finishBy }
  const answer = (text, extra = {}) => ({ context, text, ...extra })

  if (
    l &&
    /\b(when is|current|scheduled|original|how long|duration|which room)\b/.test(q) &&
    !/move|availability|available/.test(q)
  )
    return answer(
      l.student +
        ' has ' +
        l.minutes +
        ' minutes of piano with ' +
        l.teacher +
        ' on ' +
        date(l.start) +
        ' at ' +
        time(l.start) +
        ' in the ' +
        l.room +
        ' room.',
      { keepOffer: true },
    )
  const credit = /\b(credits?|makeups?)\b/.test(q)
  const cost = /\b(cost|fees?|pay|charge|tuition)\b/.test(q)
  if (credit || cost) {
    return answer(
      [cost && 'This move is free.', credit && 'This move uses no makeup credit.'].filter(Boolean).join(' '),
      { keepOffer: true },
    )
  }

  const match = q.match(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/)
  if (/\b(?:dec(?:ember)?|jan(?:uary)?)\s*\d|\d{1,2}[-/]\d/.test(q))
    return answer('Which day works for you?', { choices: days })
  let at = context.requested ?? 16 * 60
  if (match) {
    let hour = Number(match[1])
    const min = Number(match[2] || 0)
    if (hour > 23 || min > 59 || (match[3] && (hour < 1 || hour > 12)))
      return answer('Please use a time like 4:30 PM.')
    if (match[3] === 'am' && hour === 12) hour = 0
    if (hour < 12 && (match[3] === 'pm' || (!match[3] && hour < 9))) hour += 12
    at = hour * 60 + min
  } else if (/morning|earliest|next avail/.test(q)) at = 9 * 60
  else if (/other times|later/.test(q)) at = (context.at ?? at) + 15
  else if (
    l &&
    context.day != null &&
    !named.length &&
    day < 0 &&
    !/availability|options|move|reschedule|piano|alex/.test(q)
  )
    return answer('Which time would you like to check?', { keepOffer: true })
  if (/\bafter\b/.test(q) && match) at += 15
  if (!l || context.day == null) {
    context = { ...context, requested: at }
    return l
      ? answer('Which day should I check for ' + l.student + '?', { choices: days })
      : answer('Whose piano lesson should I check?', { choices: ['Sarah', 'Leo'] })
  }
  const start = (m) => '2027-01-' + pad(12 + context.day) + 'T' + pad(Math.floor(m / 60)) + ':' + pad(m % 60)
  const slots = []
  for (
    let m = at;
    m + l.minutes <= Math.min(19 * 60, context.finishBy ?? 19 * 60) && slots.length < 3;
    m += 15
  )
    if (preview(school, l, start(m), clock)) slots.push(m)
  if (!slots.length && context.finishBy != null)
    return answer('No opening fits that deadline. What other day or time would work?')
  if (!slots.length)
    return answer(
      'No opening fits from ' +
        time(start(at)) +
        ' on ' +
        days[context.day] +
        '. Try an earlier time or another day.',
    )
  const requested = Boolean(match || context.requested)
  context = { ...context, at: slots[0], requested: at }
  const result = call(
    school,
    { tool: 'preview_move', lesson: l.id, start: start(slots[0]), scope: 'once' },
    now,
  )
  if (result.outcome !== 'preview') return answer(result.message)
  const { original, proposed, action } = result.review
  const conflict = slots[0] !== at && requested
  const reason = !conflict
    ? ''
    : teacherBooked(school, l, start(at))
      ? `${original.teacher} is booked at ${time(start(at))}. `
      : `${time(start(at))} isn’t available. `
  const when = `${days[context.day]} at ${time(proposed.start)}`
  const recommendation = conflict
    ? `The next opening is ${when}.`
    : `${proposed.teacher} can teach ${original.student} on ${when}.`
  return answer(reason + recommendation, {
    offer: { original, proposed, action, reference: result.reference },
    choices: slots.slice(1).map((m) => time(start(m))),
  })
}

export function lessonRange({ start, minutes }) {
  const end = new Date(Date.parse(start + ':00Z') + minutes * 60000).toISOString().slice(0, 16)
  const from = time(start)
  const to = time(end)
  return (from.slice(-2) === to.slice(-2) ? from.slice(0, -3) : from) + '–' + to
}
