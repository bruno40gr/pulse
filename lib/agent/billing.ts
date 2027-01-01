import { remaining } from '../contact-billing'
import { buildPaymentsReport, type PaymentsSourceAccount } from '../reporting-payments'
import { buildTuitionReport, type TuitionSourceSubscription } from '../reporting-tuition'
import { isIsoDay } from '../reporting-contract'

export type BillingContext = { kind: 'billing'; name: string; account: string }
const money = (cents: number | null) => cents === null ? 'Unavailable' : (cents / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD' })
const clean = (s: string) => s.trim().toLowerCase().replace(/’/g,"'").replace(/\s+/g,' ')

export function billingRequest(question: string, prior?: BillingContext) {
  const q = clean(question).replace(/[?.!]+$/, '')
  const invoice = q.match(/^(?:explain|show|break down) invoice #?([\w-]+)$/)
  if (invoice) return { topic:'invoice', reference:invoice[1] }
  const follow = q.match(/^(?:and |what about |show |explain |how much will they pay )?(?:the |their )?(balance|invoices?|applied credits?|tuition(?: next month)?|next month)$/)
  if (prior?.kind === 'billing' && follow && typeof prior.name === 'string' && typeof prior.account === 'string')
    return { topic:follow[1], name:prior.name, account:prior.account }
  const named = q.match(/^(?:what(?:'s| is) |show |explain |check )?(?:the )?(balance|outstanding balance|invoices?|applied credits?|tuition(?: next month)?) for (.+)$/)
  const owner = q.match(/^(?:what(?:'s| is) |show |explain |check )?(.+)'s (balance|outstanding balance|invoices?|applied credits?|tuition(?: next month)?)$/)
  const owes = q.match(/^how much (?:does|will) (.+) (owe|pay next month)$/)
  if (named || owner || owes) return { topic:named?.[1] || owner?.[2] || owes?.[2] || '', name:named?.[2] || owner?.[1] || owes?.[1] }
  return null
}

export function billingAnswer(question: string, request: NonNullable<ReturnType<typeof billingRequest>>,
  tenantId: string, today: string, payments: PaymentsSourceAccount[], tuition: TuitionSourceSubscription[]) {
  const unavailable = (answer: string) => ({ status:'unavailable', question, answer })
  const clarify = (answer: string) => ({ status:'clarify', question, answer })
  const accounts = payments.filter(a => a.tenantId === tenantId && a.source !== 'opus1')
  const subs = tuition.filter(s => s.tenantId === tenantId)
  const name = request.name
  const reference = request.reference
  const issued = accounts.flatMap(a => a.charges.filter(c => !c.draft && c.sourceStatus !== 'Voided' && c.source !== 'opus1')
    .map(c => ({a,c})))
  const match = (n: string) => !!name && clean(n) === name
  const ids = new Set<string | null>()
  if (reference) {
    const hits = issued.filter(({c}) => clean(c.reference || c.id.slice(0,8)) === reference || clean(c.id) === reference)
    if (hits.length !== 1) return clarify('I couldn’t identify one issued invoice. Check the invoice reference in Billing.')
    ids.add(hits[0].a.accountId)
  } else {
    if (!name || !name.includes(' ')) return clarify('What is the student or account holder’s full name?')
    for (const a of accounts) if ([...a.holders,...a.students].some(p => match(p.name))) ids.add(a.accountId)
    for (const s of subs) if (match(s.studentName) || s.holders.some(p => match(p.name))) ids.add(s.accountId)
  }
  const [id] = ids
  if (!id || ids.size !== 1 || (request.account && request.account !== id))
    return clarify('I couldn’t verify one billing account. Try the account holder’s full name.')
  const schedule = name ? {kind:'billing',name,account:id} : undefined
  const respond = (answer: string) => ({status:'answered',question,answer,schedule})
  if (/tuition|next month/.test(request.topic)) {
    const day = request.topic.includes('next month') ? new Date(Date.UTC(+today.slice(0,4),+today.slice(5,7),1)).toISOString().slice(0,10) : today
    const rows = buildTuitionReport(subs.filter(s => s.accountId === id),{tenantId,today,period:{preset:'custom',from:day,to:day}}).rows
    if (!rows.length) return unavailable('No verified tuition records for this account.')
    return respond(['Account tuition as of ' + day + ' · Monthly equivalents. The final invoice may vary.',
      ...rows.map(r => r.studentName + ' · ' + r.programName + ' · ' + (r.closingStatus === 'unknown' ? 'Rate unavailable' :
        r.closingStatus !== 'active' ? r.closingStatus : r.closingMonthlyCents === null ? 'Rate unavailable' : money(r.closingMonthlyCents)))].join('\n'))
  }
  const account = accounts.find(a => a.accountId === id)
  if (!account || account.balancesVerified === false || !account.charges.length || account.charges.some(c => c.source === 'opus1'))
    return unavailable('I couldn’t verify issued invoices for this account. Check Billing for the current balance.')
  const charges = issued.filter(({a,c}) => a === account && (!reference || clean(c.reference || c.id.slice(0,8)) === reference || clean(c.id) === reference)).map(({c})=>c)
  if (!charges.length || charges.some(c => c.totalUnavailable || remaining(c) === null || ![c.paid,c.credit,c.cents,c.discount ?? 0].every(Number.isSafeInteger)))
    return unavailable('The issued invoice amounts are incomplete. Check Billing before quoting a balance.')
  if (/balance|owe/.test(request.topic)) {
    const row = buildPaymentsReport([account],{tenantId,today,filters:{show:'all'}}).rows[0]
    if (!row || row.totalOutstandingCents === null) return unavailable('Account balance unavailable.')
    return respond(row.holderName + ' · ' + money(row.totalOutstandingCents) + ' outstanding as of ' + today +
      (row.hasUnknownDueDate || row.overdueCents === null ? '. Overdue amount unavailable.' : ' · ' + money(row.overdueCents) + ' overdue.'))
  }
  if (request.topic.includes('credit')) {
    const credited = charges.filter(c => c.credit > 0)
    return respond(credited.length ? ['Credits applied to issued invoices', ...credited.map(c =>
      (c.reference || c.id.slice(0,8).toUpperCase()) + ' · ' + money(c.credit))].join('\n') :
      'No credits applied to the issued invoices on this account.')
  }
  const lines = charges.map(c => (c.reference || c.id.slice(0,8).toUpperCase()) + ' · ' + c.description +
    (isIsoDay(c.due) ? ' · due ' + c.due : '') + ' · ' + money(c.cents) + ' billed' +
    (c.discount ? ', ' + money(c.discount) + ' discount' : '') + ', ' + money(c.credit) + ' credit applied, ' +
    money(c.paid) + ' paid, ' + money(remaining(c)) + ' remaining.')
  return respond(lines.join('\n'))
}
