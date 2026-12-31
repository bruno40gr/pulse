import { invoiceOutstanding, invoiceTotal } from './academy-family-preview'
import { formatScheduleDate, formatScheduleTime, shiftDate, weekStart } from './academy-enrollment-schedule'
import { previewMoney, previewStudentName } from './academy-student-preview'
import type { PortalRecords } from './parent-portal-records'

export type AskContext = { invoices?: string[]; students?: string[] }
export type AskDestination = {
  section: 'account' | 'billing' | 'lessons' | 'notes' | 'makeups' | 'home'
  student?: string
  invoice?: string
  label: string
}

export type FamilyAnswer = {
  context?: AskContext
  destination?: AskDestination
  title: string
  scope?: string
  lines?: { text: string; details?: string[] }[]
}

const money = (n: number) => previewMoney(n, 'USD')
const date = (day: string) => formatScheduleDate(day, { dateStyle: 'medium' })
function zoneLabel(zone: string | undefined, now: Date) {
  if (!zone) return ''
  return new Intl.DateTimeFormat('en-US', { timeZone: zone, timeZoneName: 'longGeneric' })
    .formatToParts(now).find(part => part.type === 'timeZoneName')?.value || zone
}
const normalize = (s: string) => s.toLowerCase().replace(/[\u2019']/g, '').replace(/[?!.]+$/g, '').trim().replace(/\s+/g, ' ')

export function familyBalance(family: PortalRecords) {
  const open = family.data.invoices.filter(i => i.status === 'Open').sort((a,b) => a.due.localeCompare(b.due))
  const sum = (items: typeof open) => items.reduce((amount, i) => amount + invoiceOutstanding(i), 0)
  const late = open.filter(i => i.due < family.today)
  return { open, late, due: sum(open), overdue: sum(late) }
}

function invoiceEvidence(invoice: PortalRecords['data']['invoices'][number]) {
  const details = invoice.lines.map(line =>
    [line.program, line.quantity > 1 && line.quantity + ' × ' + money(line.unitMinor),
      money(line.quantity * line.unitMinor)].filter(Boolean).join(' · '))
  if (invoice.paidMinor) details.push(money(invoice.paidMinor) + ' applied')
  if (invoiceOutstanding(invoice)) details.push(money(invoiceOutstanding(invoice)) + ' due ' + date(invoice.due))
  return { text: 'Invoice issued ' + date(invoice.date) + ' · ' + money(invoiceTotal(invoice)), details }
}

function billingReport(family: PortalRecords, overdue: boolean): FamilyAnswer {
  if (!family.billingComplete) return { title: 'The balance is unavailable because some invoices have no verified recipient.' }
  const balance = familyBalance(family)
  const rows = overdue ? balance.late : balance.open
  return {
    title: money(overdue ? balance.overdue : balance.due) + (overdue ? ' overdue' : ' due'),
    scope: ['Account · ' + family.account.holderName, overdue ? 'Past due invoices' : 'All unpaid invoices', date(family.today)].join(' · '),
    context: { invoices: rows.map(i => i.id) },
    lines: rows.map(invoiceEvidence),
  }
}

function issuedReport(family: PortalRecords, period: string): FamilyAnswer {
  const months = 'january february march april may june july august september october november december'.split(' ')
  let prefix: string
  if (period === 'this month' || period === 'last month') {
    const first = family.today.slice(0, 8) + '01'
    prefix = (period === 'this month' ? first : shiftDate(first, -1)).slice(0, 7)
  } else {
    const [month, year] = period.split(' ')
    if (!months.includes(month) || !year) return { title: 'Which month and year? Try “Invoices for February 2028”.' }
    prefix = year + '-' + String(months.indexOf(month) + 1).padStart(2, '0')
  }
  const scope = family.account.holderName + ' · Issued ' + formatScheduleDate(prefix + '-01', { month: 'long', year: 'numeric' })
  const invoices = family.data.invoices.filter(i => i.date.startsWith(prefix + '-'))
  if (!family.billingComplete || !invoices.length) {
    return { title: 'I can’t verify a total for that month.', scope }
  }
  return {
    title: money(invoices.reduce((n, i) => n + invoiceTotal(i), 0)) + ' invoiced',
    scope,
    context: { invoices: invoices.map(i => i.id) },
    lines: invoices.map(invoiceEvidence),
  }
}

function lessonReport(family: PortalRecords, student: string, period: string, now: Date): FamilyAnswer {
  const rows = family.lessons.filter(l => !student || l.student.id === student)
  const name = family.children.find(c => c.id === student)?.name || 'All students'
  const zones = new Set((rows.length ? rows : family.lessons).map(l => l.timezone))
  let start = '', end = ''
  if (period) {
    const zone = [...zones][0]
    if (!zone || zones.size !== 1) return { title: 'I can’t verify one school time zone for this period.' }
    const today = new Intl.DateTimeFormat('sv-SE', { timeZone: zone }).format(now)
    if (period.endsWith('week')) {
      start = shiftDate(weekStart(today), period === 'next week' ? 7 : 0)
      end = shiftDate(start, 6)
    } else if (period.endsWith('month')) {
      const first = today.slice(0, 8) + '01'
      start = period === 'this month' ? first : shiftDate(first, 32).slice(0, 8) + '01'
      end = shiftDate(shiftDate(start, 32).slice(0, 8) + '01', -1)
    } else {
      start = end = period === 'tomorrow' ? shiftDate(today, 1) : today
    }
  }
  const matches = rows.filter(l => !start || (l.date >= start && l.date <= end))
  const next = period === ''
  const visible = next ? matches.filter(l => l.date === matches[0].date && l.time === matches[0].time) : matches
  return {
    title: !visible.length ? 'No upcoming lessons found' : next && visible.length === 1 ? 'Next lesson' :
      visible.length + ' upcoming lesson' + (visible.length === 1 ? '' : 's'),
    scope: [name, start ? (start === end ? date(start) : date(start) + ' – ' + date(end)) : period || 'Next scheduled time',
      zones.size === 1 ? zoneLabel([...zones][0], now) : ''].filter(Boolean).join(' · '),
    context: { students: [...new Set(visible.map(l => l.student.id))] },
    lines: visible.map(l => ({ text: [previewStudentName(l.student).trim(), l.program, date(l.date), formatScheduleTime(l.time),
      zones.size > 1 && zoneLabel(l.timezone, now), l.teacher, l.room].filter(Boolean).join(' · ') })),
  }
}

// Only explicit requests can offer navigation. Match against the current
// projection even when a previous answer supplied the reference.
export function requestedRecord(family: PortalRecords, text: string, previous: AskContext = {}): FamilyAnswer | undefined {
  const intent = normalize(text.trim()).match(/^(?:please )?(?:(?:can|could|would) you )?(open|view|go to|take me to|show me|show|let me see|can i see|can i open) (.+)$/)
  if (!intent || text.length > 200) return
  const target = intent[2].replace(/^(?:the |my )/, '')
  const sections = ['account', 'billing', 'lessons', 'notes', 'makeups', 'home'] as const
  const section = sections.find(key => key === target)
  if (section) {
    const title = section[0].toUpperCase() + section.slice(1)
    return { title, destination: { section, label: 'Open ' + title } }
  }

  const account = target.match(/^(.+?)s (?:account|profile|contact details)$/)?.[1] ??
    target.match(/^(?:account|profile|contact details) for (.+)$/)?.[1]
  const followStudent = /^(?:(?:that|this) (?:person|student|child)s|their|his|her) (?:account|profile|contact details)$/.test(target)
  if (account || followStudent) {
    const children = family.children.filter(child => followStudent
      ? previous.students?.length === 1 && previous.students[0] === child.id
      : [child.name, child.firstName].some(name => name && normalize(name) === account))
    if (children.length !== 1) return { title: 'Which student? Include their full name in the request.' }
    const child = children[0]
    return { title: child.name, scope: 'Family contact details', context: { students: [child.id] },
      destination: { section: 'account', student: child.id, label: 'Open ' + child.firstName + '’s account' } }
  }

  const followInvoice = /^(?:this|that) invoice$/.test(target)
  const invoice = target.match(/^invoice(?: (?:from |for |issued |dated |#)?(.+))?$/) ??
    target.match(/^([a-z]+ \d{4}) invoice$/)
  if (!invoice && !followInvoice) return
  const hint = invoice?.[1]
  const ids = followInvoice || !hint ? previous.invoices : undefined
  const rows = family.data.invoices.filter(row => {
    if (ids) return ids.length === 1 && ids[0] === row.id
    if (!hint) return !followInvoice
    return [row.id, row.date, date(row.date), formatScheduleDate(row.date, { dateStyle: 'long' }),
      formatScheduleDate(row.date, { year: 'numeric', month: 'long' })]
      .some(value => normalize(value).replace(',', '') === hint.replace(',', ''))
  })
  if (rows.length !== 1) {
    return { title: 'Which invoice? Include the issue date or invoice number.' }
  }
  const row = rows[0]
  return { title: 'Invoice issued ' + date(row.date), scope: money(invoiceTotal(row)) + ' · ' + row.status,
    destination: { section: 'billing', invoice: row.id, label: 'View invoice' }, context: { invoices: [row.id] } }
}

// Only a complete, supported question can select a report. Never infer a different
// student, discard an unknown qualifier or interpret a command as permission.
export function answerFamilyQuestion(family: PortalRecords, question: string, now = new Date()): FamilyAnswer {
  let q = normalize(question.trim()).replace(/^(?:please )?(?:(?:can|could) you )?(?:please )?/, '')
    .replace(/^(?:show me |show |list |tell me )/, '')
  const clarify = { title: 'Try asking about a balance, upcoming lessons, makeup credits or subscriptions. I can only look up records.' }
  if (!q || q.length > 200) return clarify
  const issued = q.match(/^(?:(?:my |our )?invoices|(?:how much|what) (?:was i|were we) billed) (?:for |in )?([a-z]+(?: \d{4}| month)?)$/)
  if (issued) return issuedReport(family, issued[1])
  const balanceQuestions = [
    /^(why is|what makes up|explain) (my |our |the )?(balance|amount due)( (of )?\$?\d+(\.\d{1,2})?)?$/,
    /^(how much|what) (do (i|we) (still )?owe|is (due|outstanding))( today| now)?$/,
    /^(?:(?:whats|what is|how much is) )?(?:my |our |the )?(?:current |outstanding )?(?:balance|amount due)( today)?$/,
    /^(?:my |our )?(?:open|outstanding|unpaid) invoices$/,
    /^(what|which) invoices (are (still )?(open|outstanding|unpaid)|do (i|we) (still )?owe)$/,
  ]
  if (balanceQuestions.some(pattern => pattern.test(q))) return billingReport(family, false)
  if (/^(?:(?:whats|what is|how much is|which invoices are) )?(?:my |our )?(?:overdue|past due)(?: invoices| balance)?$/.test(q)) return billingReport(family, true)
  const period = q.match(/ (today|tomorrow|(?:this|next) (?:week|month))$/)?.[1] || ''
  if (period) q = q.slice(0, -period.length - 1)
  let student = ''
  if (/\b(?:all students|all children|everyone)\b/.test(q)) {
    q = q.replace(/(?: for )?\b(?:all students|all children|everyone)\b/, '').trim()
  }
  const matches = family.children.filter(c => [c.name,c.firstName].some(n => {
    const key = normalize(n || '')
    return key && ((' ' + q + ' ').includes(' ' + key + 's ') || q.endsWith(' for ' + key) || q.includes('does ' + key + ' have'))
  }))
  if (matches.length > 1) return { title: 'Which student? Include their full name in the question.' }
  if (matches.length) {
    const child = matches[0]
    student = child.id
    for (const name of [child.name, child.firstName]) {
      const key = normalize(name || '')
      if (!key) continue
      if (q.endsWith(' for ' + key)) q = q.slice(0, -(' for ' + key).length)
      q = (' ' + q + ' ').replace(' ' + key + 's ', ' my ').replace(' does ' + key + ' have ', ' do i have ').trim()
    }
  }
  if (/^(when|where) (do (i|we) have (a |our |my )?lesson|is (my |our )?next (class|lesson))$/.test(q))
    return lessonReport(family, student, period, now)
  if (/^(?:(?:when is|whens|what time is|where is|whats|what is|what are|how many|do i have|do we have) )?(?:my |our |the |any )?(?:next |upcoming )?(?:lessons?|classes|class|schedule)(?: do (?:i|we) have)?$/.test(q)) {
    if (!period && !/\bnext\b/.test(q) && /lessons|classes|schedule|how many/.test(q)) return { title: 'Which period? Try “lessons this week” or “lessons next month”.' }
    return lessonReport(family, student, period, now)
  }
  if (period) return clarify
  const children = family.children.filter(c => !student || c.id === student)
  const scope = (student ? children[0].name : 'All students') + ' · ' + date(family.today)
  if (/^(?:when do )?(?:(?:how many|what are|do i have|do we have) )?(?:my |our |any )?(?:available |unused )?make[ -]?ups?(?: credits?)?(?: do (?:i|we) have)?(?: available| left| expire)?$/.test(q)) {
    const credits = family.credits.filter(c => children.some(child => child.id === c.studentId))
    return { title: credits.length + ' available makeup credit' + (credits.length === 1 ? '' : 's'), scope,
      context: { students: [...new Set(credits.map(c => c.studentId))] },
      lines: credits.map(c => ({ text: [children.find(child => child.id === c.studentId)?.name, c.program,
        c.duration + ' min', c.expires ? 'Expires ' + date(c.expires) : 'No expiry listed'].join(' · ') })),
    }
  }
  if (/^(?:(?:what are )?(?:my |our )?(?:current )?subscriptions|what (?:am i|are we) subscribed to)$/.test(q)) {
    const lines = children.flatMap(c => c.subscriptions.map(p => ({ text: [c.name, p.program, money(p.rate),
      p.perLesson ? 'Per scheduled lesson' : p.cadence, 'From ' + date(p.starts), p.ends && 'Through ' + date(p.ends)].filter(Boolean).join(' · ') })))
    return { context: { students: children.filter(c => c.subscriptions.length).map(c => c.id) },
      title: lines.length ? 'Current and upcoming subscriptions' : 'No subscriptions listed', scope, lines }
  }
  if (/\b(pay|paid|refunds?|payments?|transactions?)\b/.test(q)) return {
    title: 'I can’t verify a complete payment history. Only transactions linked to verified invoices are available.',
  }
  return clarify
}
