import { authorizeTenantRequest } from '@/lib/tenant-request'
import { PERMISSIONS } from '@/lib/permissions'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { accountDataReviewEnabled } from '@/lib/account-data-review'
import { isIsoDay } from '@/lib/reporting-contract'
import type { EnrollmentLink } from '@/lib/reporting-enrollment-impact'
import { answerReportingQuestion, interpretReportingQuestion, asksForEnrollmentImpact } from '@/lib/reporting-ask'
import type { IncomeSourceAccount } from '@/lib/reporting-income'
import type { MakeupSourceOccurrence } from '@/lib/reporting-makeups'
import type { PaymentsSourceAccount } from '@/lib/reporting-payments'
import type { PayrollSourceOccurrence, TeacherPayTerm } from '@/lib/reporting-payroll'
import type { TuitionSourceSubscription } from '@/lib/reporting-tuition'

const reply = (body: unknown, status = 200) => Response.json(body, {
  status,
  headers: {
    'Cache-Control': 'private, no-store',
    Vary: 'Cookie, Authorization',
  },
})

async function resolveSchoolTimeZone(tenantId: string): Promise<string | null> {
  try {
    const { data, error } = await supabaseAdmin
      .from('academy_workspaces')
      .select('state')
      .eq('tenant_id', tenantId)
      .maybeSingle()
    if (error || !data || typeof data.state !== 'object' || data.state === null) return null
    const setup = (data.state as Record<string, unknown>).setup
    if (!setup || typeof setup !== 'object') return null
    const profile = (setup as Record<string, unknown>).profile
    if (!profile || typeof profile !== 'object') return null
    const tz = (profile as Record<string, unknown>).timezone
    return typeof tz === 'string' && tz.trim() ? tz.trim() : null
  } catch {
    return null
  }
}

export async function GET(request: Request) {
  return answer(request, false)
}

export async function POST(request: Request) {
  if (process.env.NEXT_PUBLIC_ODEON_AGENT !== '1' && process.env.NEXT_PUBLIC_ODEON_AGENT !== 'pilot') return reply({ error: 'Agent is unavailable.' }, 404)
  return answer(request, true)
}

async function answer(request: Request, agent: boolean) {
  // Recheck school, role, and report-level permissions on every question run (ODE-113).
  const access = await authorizeTenantRequest(request, {
    permission: PERMISSIONS.contactsRead,
    allowDemo: false,
  })
  if (!access.ok) return reply({ error: access.error }, access.status)

  const actor = access.context
  if (!actor) return reply({ error: 'Reporting access required.' }, 403)
  const owner = actor.roleKey === 'owner'
  const pilot = agent && process.env.NEXT_PUBLIC_ODEON_AGENT === 'pilot'
  if (pilot && (!owner || !process.env.ODEON_AGENT_PILOT_TENANT || access.tenantId !== process.env.ODEON_AGENT_PILOT_TENANT)) {
    return reply({ error: 'Agent is unavailable.' }, 403)
  }
  const canReadBilling = owner || actor.permissions.has(PERMISSIONS.billingRead)
  const canReadPayroll = owner || actor.permissions.has(PERMISSIONS.staffManage)
  const includePayrollCompensation = owner
    || (actor.permissions.has(PERMISSIONS.staffManage) && actor.permissions.has(PERMISSIONS.billingRead))

  const url = new URL(request.url)
  let question = (url.searchParams.get('q') || '').trim()
  if (agent) {
    const body = await request.json().catch(() => null)
    if ((!owner && (actor.roleKey !== 'admin' || !canReadBilling)) ||
        !body?.membershipId || body.membershipId !== actor.membershipId) {
      return reply({ error: 'Check your school and account access.' }, 403)
    }
    question = typeof body.q === 'string' ? body.q.trim() : ''
    const limit = pilot ? 6000 : 400
    if (!question || question.length > limit) return reply({ error: 'Enter a question up to ' + limit + ' characters.' }, 400)
    // Enrollment owns student and payer selection, final checks and confirmation.
    const enrollmentRequest = /^(?:(?:please|can you|could you|let['’]s|i want to|how do i)\s+)*(?:enroll(?:ing)?\b|(?:open|start|prepare|confirm|finish|continue|review|complete|create)\s+(?:(?:the|an?|this|their|her|his|new|with)\s+)*enroll?ment\b)/i
    if (pilot && enrollmentRequest.test(question)) {
      if (process.env.NEXT_PUBLIC_ENABLE_NATIVE_ENROLLMENT !== 'true' || accountDataReviewEnabled())
        return reply({ status: 'unavailable', question, answer: 'Enrollment is unavailable in this workspace.' })
      const fromInquiry = body.schedule?.kind === 'inquiry'
      return reply({
        status: 'answered', question, openEnrollment: true,
        answer: fromInquiry
          ? 'Use the options above as a starting point. Choose the student and payer in Enrollment, then verify the full schedule and tuition before confirming.'
          : 'In Enrollment, open an existing draft or choose Add booking. Review the student, payer, schedule and tuition there before confirming.',
      })
    }
    if (pilot && process.env.ODEON_AGENT_DESK === '1' && process.env.ODEON_AGENT_CALENDAR === '1' && !accountDataReviewEnabled()) {
      if (body.schedule?.kind === 'billing' || /\b(?:balance|invoices?|credits?|tuition|owe|pay next month)\b/i.test(question)) {
        const { billingRequest, billingAnswer } = await import('@/lib/agent/billing')
        const lookup = billingRequest(question, body.schedule)
        if (lookup) {
          const unavailable = () => reply({status:'unavailable', question, answer:'I couldn’t verify the billing records for this request.'})
          try {
            const [payments, tuition, workspace] = await Promise.all([
              supabaseAdmin.rpc('read_reporting_payments', {p_tenant:access.tenantId,p_as_of:null}),
              supabaseAdmin.rpc('read_reporting_tuition', {p_tenant:access.tenantId}),
              supabaseAdmin.from('academy_workspaces').select('state').eq('tenant_id',access.tenantId).maybeSingle(),
            ])
            const zone = workspace.data?.state?.setup?.school?.[0]?.values?.timezone
            if (payments.error || tuition.error || workspace.error || !zone || !Array.isArray(payments.data?.accounts) ||
                !Array.isArray(tuition.data?.subscriptions)) return unavailable()
            const today = new Intl.DateTimeFormat('sv-SE',{timeZone:zone}).format(new Date())
            return reply(billingAnswer(question,lookup,access.tenantId,today,payments.data.accounts,tuition.data.subscriptions))
          } catch { return unavailable() }
        }
      }
      const { shouldAnalyzeLessons } = await import('@/lib/agent/desk-plan.mjs')
      if (shouldAnalyzeLessons(question, body.analysis, body.schedule)) {
        const { readDesk } = await import('@/lib/agent/desk-server')
        const result = await readDesk(request, access.tenantId, question, 'analysis', undefined, {
          member: actor.membershipId, previous: body.analysis, history: body.history,
        })
        if (result.status !== 'specialist') return reply(result)
      }
      const { interpretInquiry } = await import('@/lib/agent/inquiry-plan.mjs')
      const intent = await interpretInquiry(question, body.schedule?.kind === 'inquiry', actor.membershipId, request.signal)
      if (intent === 'inquiry' || intent === 'continue') {
        const { checkCalendar } = await import('@/lib/agent/calendar-server')
        return reply(await checkCalendar(request, access.tenantId, question, intent === 'continue' ? body.schedule : undefined, false, undefined, true))
      }
      if (intent === 'clarify' || question.length > 400)
        return reply({ status: 'clarify', question, answer: 'Which lesson and weekly schedule should I check?' })
    }
    const followUp = body.schedule && /^(?:(?:and|what about|how about|at|around|ideally|looking at|for)\s+)*(?:\d{1,2}(?::\d\d)?\s*(?:am|pm)|\d+[- ]?min(?:ute)?s?|tomorrow|today|(?:mon|tues|wednes|thurs|fri|satur|sun)day|\d{4}-\d\d-\d\d)(?:\s+ideally)?[?.!]*$/i.test(question)
    const calendarRequest = pilot && /^(?:please )?(?:go ahead|proceed|open calendar|(?:confirm|book|schedule|reschedule|move)(?: (?:the |this |that |a )?(?:it|one|lesson|change|move|reschedule|make[ -]?up|booking|slot))?(?: (?:at |for |to )?\d{1,2}(?::\d\d)?\s*(?:am|pm))?)[.!?]*$/i.test(question)
    if (calendarRequest && !body.schedule?.source)
      return reply({ status: 'clarify', question, answer: 'Which student and lesson should I check?' })
    const studentFollowUp = body.schedule?.source && (calendarRequest || followUp ||
      /^(?:(?:and|what about|how about|on)\s+)?(?:(?:mon|tues|wednes|thurs|fri|satur|sun)day|today|tomorrow|\d{4}-\d\d-\d\d) (?:at )?\d{1,2}(?::\d\d)?\s*(?:am|pm)[?.!]*$/i.test(question) ||
      /^(?:is (?:this|that) a (?:makeup or (?:a )?reschedule|reschedule or (?:a )?makeup)|when does (?:it|the makeup|the credit|her makeup|his makeup) expire|does (?:she|he|the student) have (?:a )?makeup(?: credit)?|what about a makeup)[?.!]*$/i.test(question))
    const student = Boolean(studentFollowUp || /\b(?:move|reschedule)\b.*\blesson\b/i.test(question) ||
      /\b(?:make[ -]?ups?|credits?)\b/i.test(question) && /['’]s\b|\b(?:does|for|extra|add|schedule|book|expir\w*)\b/i.test(question))
    // The existing owner and tenant gate above runs before interpretation or data access.
    if (pilot && process.env.ODEON_AGENT_DESK === '1' && process.env.ODEON_AGENT_CALENDAR === '1' &&
        !accountDataReviewEnabled() && !student && !(followUp && body.schedule?.teacher) &&
        !/\b(?:available|availability|slots?|openings?)\b/i.test(question.replace(/rooms? (?:are )?available/i, ''))) {
      const { deskPlan } = await import('@/lib/agent/desk-plan.mjs')
      const prior = body.schedule?.kind === 'desk' ? body.schedule : undefined
      const plan = await deskPlan(question, prior?.tool, actor.membershipId, request.signal)
      if (plan) {
        const { readDesk } = await import('@/lib/agent/desk-server')
        return reply(await readDesk(request, access.tenantId, question, plan.tool, prior))
      }
    }
    const priorRoster = body.schedule?.kind === 'roster'
    const roster = !student && (
      (/\b(students?|studnets|kids|people)\b/i.test(question) && /\b(how many|coming|scheduled|expected|headcount|count|roster|number of)\b/i.test(question) &&
        !/\b(balance|payments?|tuition|overdue|enrolled|withdrawn|missed|absent|attended)\b/i.test(question)) ||
      /^(?:(?:what is|what's|show me|expected) )?(?:the )?(?:attendance|headcount|roster)\b(?!.*\b(?:missed|unmarked|last month|makeups?)\b)/i.test(question) ||
      (priorRoster && (followUp || /^(?:and |what about |how about )?(?:today|tomorrow|(?:mon|tues|wednes|thurs|fri|satur|sun)day)\b/i.test(question))))
    if (student || roster || followUp || (/\b(?:availability|available|openings?|free|slots?)\b/i.test(question) && !/\b(?:makeups?|credits?|balance|tuition|income|payment[s]?)\b/i.test(question))) {
      if (process.env.ODEON_AGENT_CALENDAR !== '1' || accountDataReviewEnabled())
        return reply({ status: 'unavailable', question, answer: 'Calendar lookup is unavailable here.' })
      if (!owner && (!actor.permissions.has(PERMISSIONS.staffRead) || !actor.permissions.has(PERMISSIONS.schedulingManage)))
        return reply({ error: 'Scheduling access required.' }, 403)
      if (student && !owner && !actor.permissions.has('calendar.correct')) return reply({ error: 'Calendar access required.' }, 403)
      const { checkCalendar } = await import('@/lib/agent/calendar-server')
      return reply(await checkCalendar(request, access.tenantId, question, !priorRoster && (studentFollowUp || followUp) ? body.schedule : undefined, student,
        roster ? { day: priorRoster ? body.schedule.day : undefined } : undefined, false, calendarRequest))
    }
    if (/^(?:(?:please|can you|could you|would you)\s+)*(?:charge|refund|send|cancel|move|reschedule|book|create|delete|apply|update|change|issue|pay|add)\b/i.test(question)) {
      return reply({ status: 'clarify', question, answer: 'Agent can look up reports. Use the relevant workspace to make changes.' })
    }
  }
  const original = question
  let interpreted = interpretReportingQuestion(question, url.searchParams)
  if (agent && !pilot && interpreted.kind === 'clarify' && interpreted.suggestions.length > 0 &&
      !accountDataReviewEnabled() && process.env.ODEON_AGENT_OPENAI === '1' && process.env.OPENAI_API_KEY) {
    const { planReport } = await import('@/lib/agent/report-plan.mjs')
    const plan = await planReport(question, url.searchParams, actor.membershipId, request.signal)
    if (plan) {
      const context = new URLSearchParams(url.searchParams)
      const dates = interpretReportingQuestion('Income ' + question)
      const explicit = dates.kind === 'resolved' && (dates.period.preset !== 'last-30-days' || /last 30 days/i.test(question))
      const selected = explicit ? dates.period.preset : plan.period === 'keep' ? context.get('period') : plan.period
      const target = interpretReportingQuestion(plan.query)
      if (target.kind === 'resolved') {
        if (target.reportId !== context.get('report')) {
          for (const key of [...context.keys()]) if (!['from', 'to', 'period'].includes(key)) context.delete(key)
          context.set('report', target.reportId)
        }
        if (selected) context.set('period', selected)
        if (plan.view) context.set('view', plan.view)
        question = plan.query
        interpreted = interpretReportingQuestion(question, context)
      }
    }
  }
  const calculate = (...args: Parameters<typeof answerReportingQuestion>) => ({
    ...answerReportingQuestion(...args), question: original,
  })

  if (interpreted.kind === 'clarify') {
    return reply({
      status: 'clarify',
      question: original,
      answer: agent && interpreted.suggestions.length
        ? 'Which report should I check? I can look up payments, income, tuition, makeups or staff hours.'
        : interpreted.prompt,
      suggestions: interpreted.suggestions,
    })
  }

  if (interpreted.reportId === 'payroll' && !canReadPayroll) {
    return reply({ error: 'Payroll review permission required.' }, 403)
  }
  if (interpreted.reportId !== 'payroll' && !canReadBilling) {
    return reply({ error: 'Billing access required.' }, 403)
  }

  if (accountDataReviewEnabled()) {
    return reply(calculate(question, {}, { interpreted, tenantId: access.tenantId }))
  }

  const timeZone = await resolveSchoolTimeZone(access.tenantId)
  const sourceTenant = process.env.OPUS_BILLING_READ_TENANT
  const sourceDate = process.env.OPUS_BILLING_READ_AS_OF
  const useOpusSnapshot = !pilot && sourceTenant === access.tenantId && isIsoDay(sourceDate)

  if (interpreted.reportId === 'payments') {
    const { data, error } = await supabaseAdmin.rpc('read_reporting_payments', {
      p_tenant: access.tenantId,
      p_as_of: useOpusSnapshot ? sourceDate : null,
    })
    if (error?.code === 'PGRST202') {
      return reply(calculate(question, {}, { interpreted, tenantId: access.tenantId, timeZone }))
    }
    if (error || !data) return reply({ error: 'Payments report is unavailable. Try again.' }, 503)
    const accounts = Array.isArray((data as { accounts?: unknown }).accounts)
      ? (data as { accounts: PaymentsSourceAccount[] }).accounts
      : []
    if (agent && !accounts.length) {
      return reply(calculate(question, {}, { interpreted, tenantId: access.tenantId, timeZone }))
    }
    return reply(calculate(question, { paymentsAccounts: accounts }, {
      interpreted, tenantId: access.tenantId,
      today: useOpusSnapshot ? sourceDate : undefined,
      timeZone,
    }))
  }

  if (interpreted.reportId === 'income') {
    const { data, error } = await supabaseAdmin.rpc('read_reporting_income', {
      p_tenant: access.tenantId,
      p_as_of: useOpusSnapshot ? sourceDate : null,
    })
    if (error?.code === 'PGRST202') {
      return reply(calculate(question, {}, { interpreted, tenantId: access.tenantId, timeZone }))
    }
    if (error || !data) return reply({ error: 'Income report is unavailable. Try again.' }, 503)
    const accounts = Array.isArray((data as { accounts?: unknown }).accounts)
      ? (data as { accounts: IncomeSourceAccount[] }).accounts
      : []
    if (agent && !accounts.length) {
      return reply(calculate(question, {}, { interpreted, tenantId: access.tenantId, timeZone }))
    }
    let tuitionSubscriptions: TuitionSourceSubscription[] | undefined
    let enrollmentLinks: EnrollmentLink[] | undefined
    if (asksForEnrollmentImpact(question)) {
      const [tuition, links] = await Promise.all([
        supabaseAdmin.rpc('read_reporting_tuition', { p_tenant: access.tenantId }),
        useOpusSnapshot ? null : supabaseAdmin.rpc('read_reporting_enrollment_links', { p_tenant: access.tenantId }),
      ])
      if (!tuition.error && Array.isArray(tuition.data?.subscriptions)) tuitionSubscriptions = tuition.data.subscriptions
      if (links && !links.error && Array.isArray(links.data)) enrollmentLinks = links.data
    }
    return reply(calculate(question, { incomeAccounts: accounts, tuitionSubscriptions, enrollmentLinks }, {
      interpreted, tenantId: access.tenantId,
      today: useOpusSnapshot ? sourceDate : undefined,
      timeZone,
    }))
  }

  if (interpreted.reportId === 'tuition') {
    const { data, error } = await supabaseAdmin.rpc('read_reporting_tuition', { p_tenant: access.tenantId })
    if (error?.code === 'PGRST202') {
      return reply(calculate(question, {}, { interpreted, tenantId: access.tenantId, timeZone }))
    }
    if (error || !data) return reply({ error: 'Tuition report is unavailable. Try again.' }, 503)
    const subs = Array.isArray((data as { subscriptions?: unknown }).subscriptions)
      ? (data as { subscriptions: TuitionSourceSubscription[] }).subscriptions
      : []
    return reply(calculate(question, { tuitionSubscriptions: subs }, {
      interpreted, tenantId: access.tenantId,
      timeZone,
    }))
  }

  if (interpreted.reportId === 'makeups') {
    const { data, error } = await supabaseAdmin.rpc('read_reporting_makeups', { p_tenant: access.tenantId })
    if (error?.code === 'PGRST202') {
      return reply(calculate(question, {}, { interpreted, tenantId: access.tenantId, timeZone }))
    }
    if (error || !data) return reply({ error: 'Makeups report is unavailable. Try again.' }, 503)
    const occs = Array.isArray((data as { occurrences?: unknown }).occurrences)
      ? (data as { occurrences: MakeupSourceOccurrence[] }).occurrences
      : []
    return reply(calculate(question, { makeupOccurrences: occs }, {
      interpreted, tenantId: access.tenantId,
      timeZone,
    }))
  }

  const { data, error } = await supabaseAdmin.rpc('read_reporting_payroll', { p_tenant: access.tenantId })
  if (error?.code === 'PGRST202') {
    return reply(calculate(question, {}, { interpreted, tenantId: access.tenantId, timeZone }))
  }
  if (error || !data) return reply({ error: 'Payroll report is unavailable. Try again.' }, 503)
  const payload = data as { occurrences?: unknown; payTerms?: unknown }
  const occs = Array.isArray(payload.occurrences) ? payload.occurrences as PayrollSourceOccurrence[] : []
  const payTerms = includePayrollCompensation && Array.isArray(payload.payTerms) ? payload.payTerms as TeacherPayTerm[] : []
  return reply(calculate(question, {
    payrollOccurrences: occs,
    payrollTerms: payTerms,
    includePayrollCompensation,
  }, {
    interpreted, tenantId: access.tenantId,
    timeZone,
  }))
}
