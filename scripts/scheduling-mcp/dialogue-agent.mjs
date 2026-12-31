import { lessons, lessonRange, date, time } from './workspace.mjs'

// A generated turn can suggest a preview or supply prose. Only the UI's
// separate hold gesture can ever provide a confirmation reference.
const hours = [
  'one',
  'two',
  'three',
  'four',
  'five',
  'six',
  'seven',
  'eight',
  'nine',
  'ten',
  'eleven',
  'twelve',
]
const normalize = (text) =>
  text
    .toLowerCase()
    .replace(
      /\b(at|around|by|before|after|until|past|to|near) (one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\b/g,
      (_, prefix, hour) => prefix + ' ' + (hours.indexOf(hour) + 1),
    )
const weekdays = ['Tuesday', 'Wednesday', 'Thursday', 'Friday']
const asClock = (minute) =>
  String(Math.floor(minute / 60)).padStart(2, '0') + ':' + String(minute % 60).padStart(2, '0')
const minutes = (hour, min, period) => {
  let h = Number(hour)
  if (h > 23 || Number(min) > 59 || (period && (h > 12 || h < 1))) return null
  if (period === 'am' && h === 12) h = 0
  if (h < 12 && (period === 'pm' || (!period && h < 9))) h += 12
  return h * 60 + Number(min || 0)
}
const lessonText = (l) =>
  `${l.student}’s ${l.subject.toLowerCase()} lesson with ${l.teacher} on ${date(l.start)}, ${lessonRange(l)}, in the ${l.room} room`
const cannotAct =
  /\b(?:confirmed|rescheduled|cancelled|canceled|booked|sent|reserved|paid|approved|charged|guaranteed|completed|moved|scheduled|refunded)\b/i
const writeRequest =
  /\b(?:draft|write|word|note|message|phrase|rephrase|rewrite|say to|text for|make it shorter|make it warmer|more casual|more friendly|more formal)\b/i
const pending = 'The lesson hasn’t moved. Hold the confirmation button to submit the change.'

export async function converse(school, thread, question, generate) {
  const active = thread.turns.at(-1)
  const offer = active?.offer
  const proposed = offer?.proposed
  const q = normalize(question)
  const names = lessons(school).filter((l) => new RegExp('\\b' + l.student + '\\b', 'i').test(question))
  const student = names[0]?.student ?? thread.context.student
  const current = lessons(school).find((l) => l.student === student)
  const day = weekdays.find((d) => q.includes(d.toLowerCase()))
  const answer = (text) => ({ text })
  const query = (value) => ({ query: value })
  if (names.length > 1) return query(question)
  if (/\b(?:confirm|book it|go ahead|do it|send it|approve it|lock it in)\b/.test(q) && !writeRequest.test(q))
    return answer(offer ? pending : 'Which lesson would you like to change?')
  if (
    /\b(?:weekly|every|recurring|permanent|permanently|next week|sunday|saturday|monday|refund|cancel|tomorrow|today|extra lesson|guitar|different teacher)\b/.test(
      q,
    )
  )
    return query(question)
  if (/\b(?:bill|invoice|next month|credit balance|expire|expiration)\b/.test(q))
    return answer('I can check the cost of this move. I don’t have the family’s billing or credit history.')
  if (offer && current?.student === proposed.student) {
    if (/\b(?:double[- ]check|check with the family|ask the family)\b/.test(q) && !writeRequest.test(q)) {
      const finish = time('2000-01-01T' + asClock(thread.context.at + proposed.minutes))
      return answer(
        `Check that ${student} can arrive by ${time(proposed.start)} and that a ${finish} finish leaves enough time for the next stop.`,
      )
    }
    if (/\b(?:how much time|how long|how many minutes|time left|time between)\b/.test(q)) {
      const target = q.match(/(?:at|by|until|before) (\d{1,2})(?::(\d\d))?\s*(am|pm)?\b/)
      if (target) {
        const end = minutes(...target.slice(1))
        if (end === null) return answer('What time do you need to leave?')
        const gap = end - thread.context.at - proposed.minutes
        return answer(
          gap >= 0
            ? `The lesson would end at ${time('2000-01-01T' + asClock(end - gap))}, leaving ${gap} minutes.`
            : `The lesson would run ${-gap} minutes past that time.`,
        )
      }
    }
    if (/\b(?:earlier|later|sooner|middle|second|first|last)\b/.test(q) && !day && !writeRequest.test(q)) {
      const idx = active.choices.indexOf(time(proposed.start))
      const position = /middle|second/.test(q)
        ? 1
        : /first/.test(q)
          ? 0
          : /last/.test(q)
            ? active.choices.length - 1
            : idx + (/later/.test(q) ? 1 : -1)
      if (!/\d/.test(q) && active.choices[position]) return { choice: active.choices[position] }
    }
  }
  const deadline = q.match(/\b(?:by|before) (\d{1,2})(?::(\d\d))?\s*(am|pm)?\b/)
  if (deadline && !writeRequest.test(q)) {
    const limit = minutes(...deadline.slice(1))
    if (limit === null) return answer('What time does the lesson need to end?')
    const search = q.slice(0, deadline.index)
    const start = search.match(/\b(?:at|around|after|from|near) (\d{1,2})(?::(\d\d))?\s*(am|pm)?\b/)
    const earliest = start ? minutes(...start.slice(1)) : (thread.context.requested ?? 540)
    if (earliest === null) return answer('What time can you arrive?')
    return {
      query: [student, day, asClock(earliest)].filter(Boolean).join(' '),
      by: limit - (deadline[0].startsWith('before') ? 1 : 0),
    }
  }
  if (
    offer &&
    /\b(?:later|earlier|sooner)\b/.test(q) &&
    !day &&
    !/\d/.test(q) &&
    thread.context.finishBy != null &&
    !writeRequest.test(q)
  )
    return answer('That’s the only time I found within your window. Would a different end time work?')
  if (
    !writeRequest.test(q) &&
    (day ||
      /^\d{1,2}(:\d\d)?\s*(am|pm)?$/.test(q) ||
      /\b(?:move|reschedule|when is|makeup|credit|pay|fee|cost|charge|tuition)\b/.test(q))
  )
    return query(q)
  const draft = writeRequest.test(q)
  if (draft && (!proposed || student !== proposed.student))
    return answer('Which lesson and time should the draft cover?')
  const facts = current ? { current: lessonText(current) } : {}
  if (proposed && student === proposed.student)
    Object.assign(facts, {
      proposal: lessonText(proposed),
      scope: 'one lesson only',
      tuition: 'unchanged',
      makeupCredits: 'unchanged',
      requiresStaffReview: offer.action === 'Submit for review',
    })
  const recent = thread.turns
    .slice(-2)
    .map((t) => ({ question: t.prompt.slice(0, 120), answer: t.text.slice(0, 160) }))
  const lastDraft = thread.turns.findLast((t) => t.text?.startsWith('Draft · '))?.text
  const prior =
    proposed && lastDraft?.includes(lessonText(proposed))
      ? lastDraft.slice(8).replace(lessonText(proposed), '[lesson]')
      : undefined
  const result = await generate(
    draft
      ? {
          task: 'Write a short friendly question asking a parent if [lesson] works. Use the literal placeholder [lesson] once. No introduction or signature.',
          prior,
          question,
        }
      : { facts, recent, question },
  )
  const text = result.text.trim()
  const tool = text.match(
    /^FIND (Sarah|Leo) (Tuesday|Wednesday|Thursday|Friday) ([01]\d|2[0-3]):([0-5]\d)\.?$/i,
  )
  const searching =
    /\b(?:slot|come|fit|openings?|available|availability|time instead|another time|switch|look for|find|start|later|sooner|earlier)\b/i.test(
      q,
    )
  if (tool && searching && !draft && student && tool[1].toLowerCase() === student.toLowerCase())
    return query(`${student} ${tool[2]} ${tool[3]}:${tool[4]}`)
  if (draft) {
    const safe =
      text.endsWith('?') &&
      (!/warm|friendlier|casual/i.test(q) || /^(hi|hey|hello)/i.test(text)) &&
      text.split('[lesson]').length === 2 &&
      !/certainly|here.s|your name|draft|dear dad/i.test(text) &&
      !cannotAct.test(text) &&
      !/\d|\$|\b(?:am|pm|will|has been)\b/i.test(text)
    const message = safe
      ? text.replaceAll('[lesson]', lessonText(proposed))
      : /warm|friendlier|casual/i.test(q)
        ? `Hi! Would ${lessonText(proposed)} work for your family?`
        : `Would ${lessonText(proposed)} work for you?`
    return answer('Draft · ' + message)
  }
  if (
    !text ||
    /^FIND\b/i.test(text) ||
    cannotAct.test(text) ||
    /\$|https?:|\[lesson\]/i.test(text) ||
    (text.match(/\d+:\d+|\d+/g) ?? []).some((n) => !JSON.stringify(facts).includes(n))
  )
    return answer(
      offer ? 'The proposed time is still open for review.' : 'Which student and day should I check?',
    )
  return answer(text)
}
