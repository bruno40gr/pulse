/* eslint-disable @typescript-eslint/no-require-imports */
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const ts = require('typescript')

const root = path.resolve(__dirname, '..', '..')
const read = rel => fs.readFileSync(path.join(root, rel), 'utf8')

function loadTs(rel, deps = {}) {
  const source = read(rel)
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
    fileName: path.join(root, rel),
  })
  const mod = { exports: {} }
  const sandbox = {
    module: mod,
    exports: mod.exports,
    require: id => {
      if (id in deps) return deps[id]
      if (id.startsWith('./') || id.startsWith('../')) {
        const resolved = path.relative(root, path.resolve(path.dirname(path.join(root, rel)), `${id}.ts`))
        if (fs.existsSync(path.join(root, resolved))) return loadTs(resolved, deps)
      }
      return require(id)
    },
    URL,
    URLSearchParams,
    Request,
    Response,
    Headers,
    Intl,
    Date,
    Math,
    Number,
    String,
    Boolean,
    Array,
    Object,
    Set,
    Map,
    JSON,
    RegExp,
    Error,
    process,
    console,
  }
  vm.runInNewContext(outputText, sandbox, { filename: rel })
  return mod.exports
}

const TENANT = '11111111-1111-4111-8111-111111111111'
const loadPayroll = () => loadTs('lib/reporting-payroll.ts')
const loadMargin = () => loadTs('lib/reporting-margin.ts')
const loadAsk = () => loadTs('lib/reporting-ask.ts')

test('ODE-108: multi-student class never multiplies hours, covers require approval, missing rates & duplicates stay separate, compensation hidden without permission', () => {
  const { buildPayrollReport, exportPayrollReportCsv } = loadPayroll()

  const occurrences = [
    // Multi-student band class (60 min, roster 5) appearing twice for same occurrence & teacher -> counts 60 min ONCE!
    { tenantId: TENANT, occurrenceId: 'occ-band-1', lessonDate: '2026-12-10', durationMinutes: 60, programName: 'Rock Band', assignedTeacherId: 't-alex', assignedTeacherName: 'Alex Rivera', actualTeacherId: 't-alex', actualTeacherName: 'Alex Rivera', occurrenceStatus: 'confirmed', rosterSize: 5 },
    { tenantId: TENANT, occurrenceId: 'occ-band-1', lessonDate: '2026-12-10', durationMinutes: 60, programName: 'Rock Band', assignedTeacherId: 't-alex', assignedTeacherName: 'Alex Rivera', actualTeacherId: 't-alex', actualTeacherName: 'Alex Rivera', occurrenceStatus: 'confirmed', rosterSize: 5 },
    // Approved cover (Maya covered Alex's 30m lesson) -> credits Maya, distinguishes assigned vs actual
    { tenantId: TENANT, occurrenceId: 'occ-cover-ok', lessonDate: '2026-12-12', durationMinutes: 30, programName: 'Private Piano', assignedTeacherId: 't-alex', assignedTeacherName: 'Alex Rivera', actualTeacherId: 't-maya', actualTeacherName: 'Maya Brooks', coverApproved: true, occurrenceStatus: 'confirmed' },
    // Unapproved cover -> unconfirmed_coverage exception, excluded from confirmed hours & pay
    { tenantId: TENANT, occurrenceId: 'occ-cover-unapproved', lessonDate: '2026-12-14', durationMinutes: 30, programName: 'Private Piano', assignedTeacherId: 't-alex', assignedTeacherName: 'Alex Rivera', actualTeacherId: 't-maya', actualTeacherName: 'Maya Brooks', coverApproved: false, occurrenceStatus: 'confirmed' },
    // Missing pay rate (Devon has no pay term) -> missing_rate exception, never $0 pay
    { tenantId: TENANT, occurrenceId: 'occ-no-rate', lessonDate: '2026-12-15', durationMinutes: 45, programName: 'Drums', assignedTeacherId: 't-devon', assignedTeacherName: 'Devon Grant', actualTeacherId: 't-devon', actualTeacherName: 'Devon Grant', occurrenceStatus: 'confirmed' },
    // Duplicate claim: two teachers claiming the exact same occurrence
    { tenantId: TENANT, occurrenceId: 'occ-dup', lessonDate: '2026-12-16', durationMinutes: 30, programName: 'Voice', assignedTeacherId: 't-alex', assignedTeacherName: 'Alex Rivera', actualTeacherId: 't-alex', actualTeacherName: 'Alex Rivera', occurrenceStatus: 'confirmed' },
    { tenantId: TENANT, occurrenceId: 'occ-dup', lessonDate: '2026-12-16', durationMinutes: 30, programName: 'Voice', assignedTeacherId: 't-alex', assignedTeacherName: 'Alex Rivera', actualTeacherId: 't-maya', actualTeacherName: 'Maya Brooks', coverApproved: true, occurrenceStatus: 'confirmed' },
  ]

  const payTerms = [
    { id: 'pt-1', teacherPersonId: 't-alex', effectiveFrom: '2026-01-01', basis: 'hourly', rateCents: 6000 },
    { id: 'pt-2', teacherPersonId: 't-maya', effectiveFrom: '2026-01-01', basis: 'hourly', rateCents: 5000 },
  ]

  const full = buildPayrollReport(occurrences, payTerms, {
    tenantId: TENANT,
    includeCompensation: true,
    period: { preset: 'this-month' },
    today: '2026-12-30',
    timeZone: 'America/Los_Angeles',
  })

  const alex = full.rows.find(r => r.teacherId === 't-alex')
  const maya = full.rows.find(r => r.teacherId === 't-maya')
  const devon = full.rows.find(r => r.teacherId === 't-devon')

  // Alex: 60m Rock Band counted ONCE ($60) + 1 duplicate claim excluded
  assert.equal(alex.confirmedMinutes, 60)
  assert.equal(alex.confirmedPayCents, 6000)
  assert.equal(alex.duplicateClaimCount, 1)

  // Maya: 30m approved cover ($25) + 1 unconfirmed cover + 1 duplicate claim
  assert.equal(maya.confirmedMinutes, 30)
  assert.equal(maya.confirmedPayCents, 2500)
  assert.equal(maya.unconfirmedCoverageCount, 1)
  assert.equal(maya.duplicateClaimCount, 1)

  // Devon: 45m missing rate -> pay stays null (Unavailable), never $0
  assert.equal(devon.confirmedMinutes, 45)
  assert.equal(devon.confirmedPayCents, null)
  assert.equal(devon.missingRateCount, 1)

  // Without compensation permission, all pay fields MUST be null and omitted from CSV
  const restricted = buildPayrollReport(occurrences, payTerms, {
    tenantId: TENANT,
    includeCompensation: false,
    period: { preset: 'this-month' },
    today: '2026-12-30',
    timeZone: 'America/Los_Angeles',
  })
  assert.equal(restricted.summary.confirmedPayCents, null)
  assert.equal(restricted.rows.every(r => r.confirmedPayCents === null), true)
  const restrictedCsv = exportPayrollReportCsv(restricted, 'summary')
  assert.doesNotMatch(restrictedCsv, /Confirmed Pay/)
})

test('ODE-108 admin hours: merges paid admin duty shifts, includes admin-only staff, ignores cancelled shifts, and keeps Payroll UI free of Needs review noise', () => {
  const { buildPayrollReport, evaluatePayrollKpiValue, exportPayrollReportCsv } = loadPayroll()

  const teaching = [
    { tenantId: TENANT, occurrenceId: 'occ-1', lessonDate: '2026-12-10', durationMinutes: 60, programName: 'Guitar', assignedTeacherId: 't-isaias', assignedTeacherName: 'Isaias Pallib', actualTeacherId: 't-isaias', actualTeacherName: 'Isaias Pallib', occurrenceStatus: 'confirmed' },
  ]
  const adminShifts = [
    // Admin-only staff member (Cohen)
    { tenantId: TENANT, occurrenceId: 'admin:a1:2026-12-10', shiftDate: '2026-12-10', durationMinutes: 210, responsibilityName: 'Front desk', staffPersonId: 't-cohen', staffName: 'Cohen Roden', occurrenceStatus: 'confirmed' },
    // Duplicate occurrence ID -> counted once
    { tenantId: TENANT, occurrenceId: 'admin:a1:2026-12-10', shiftDate: '2026-12-10', durationMinutes: 210, responsibilityName: 'Front desk', staffPersonId: 't-cohen', staffName: 'Cohen Roden', occurrenceStatus: 'confirmed' },
    // Cancelled shift -> excluded
    { tenantId: TENANT, occurrenceId: 'admin:a2:2026-12-11', shiftDate: '2026-12-11', durationMinutes: 120, responsibilityName: 'Meetings', staffPersonId: 't-cohen', staffName: 'Cohen Roden', occurrenceStatus: 'cancelled' },
    // Teacher with both teaching and admin hours (Isaias)
    { tenantId: TENANT, occurrenceId: 'admin:a3:2026-12-12', shiftDate: '2026-12-12', durationMinutes: 90, responsibilityName: 'Closing', staffPersonId: 't-isaias', staffName: 'Isaias Pallib', occurrenceStatus: 'confirmed' },
  ]

  const report = buildPayrollReport(teaching, [], {
    tenantId: TENANT,
    includeCompensation: false,
    adminOccurrences: adminShifts,
    period: { preset: 'this-month' },
    today: '2026-12-30',
    timeZone: 'America/Los_Angeles',
  })

  assert.equal(report.rows.length, 2)
  assert.equal(report.rows[0].teacherName, 'Cohen Roden', 'Default sorts by total hours descending')
  assert.equal(report.rows[0].confirmedHours, 0)
  assert.equal(report.rows[0].adminHours, 3.5)
  assert.equal(report.rows[0].totalHours, 3.5)
  assert.equal(report.rows[0].adminShiftCount, 1)

  const isaias = report.rows.find(r => r.teacherId === 't-isaias')
  assert.equal(isaias.confirmedHours, 1)
  assert.equal(isaias.adminHours, 1.5)
  assert.equal(isaias.totalHours, 2.5)

  assert.equal(evaluatePayrollKpiValue(report, { id: 'k1', metricId: 'totalHours', label: 'Total hours' }), 6)
  assert.equal(evaluatePayrollKpiValue(report, { id: 'k2', metricId: 'confirmedHours', label: 'Teaching hours' }), 1)
  assert.equal(evaluatePayrollKpiValue(report, { id: 'k3', metricId: 'adminHours', label: 'Admin hours' }), 5)

  const detailCsv = exportPayrollReportCsv(report, 'detail')
  assert.match(detailCsv, /Admin,2026-12-10,Cohen Roden,,Front desk,210/)
  assert.match(detailCsv, /Lesson,2026-12-10,Isaias Pallib,Isaias Pallib,Guitar,60/)

  const sql = read('supabase/migrations/202612300006_reporting_payroll_admin_hours.sql')
  assert.match(sql, /operational_admin_assignments/i)
  assert.match(sql, /operational_admin_occurrences/i)
  assert.match(sql, /security definer/i)
  assert.match(sql, /set search_path = ''/i)
  assert.match(sql, /revoke all on function public\.read_reporting_payroll\(uuid\) from public, anon, authenticated;/i)

  const payrollView = read('components/reporting/PayrollReportView.tsx')
  assert.doesNotMatch(payrollView, /Needs review/, 'Payroll UI omits red Needs review noise')
  assert.match(payrollView, /header: 'Admin hours'/)
  assert.match(payrollView, /header: 'Total hours'/)

  const makeupsPrefs = read('lib/reporting-makeups-preferences.ts')
  assert.doesNotMatch(makeupsPrefs, /'makeupStatus'/, 'Makeups omits redundant makeupStatus column')
})

test('ODE-112: estimates contribution separately from actual collections, counts shared class cost once, and refuses definitive margin when cost is missing', () => {
  const { buildProgramMarginReport, exportProgramMarginCsv } = loadMargin()

  const subscriptions = [
    { tenantId: TENANT, enrollmentId: 'e1', accountId: 'a1', accountName: 'Family 1', holders: [{ id: 'p1', name: 'Elena', isPrimary: true }], studentId: 's1', studentName: 'Lucas', programName: 'Rock Band', startsOn: '2026-09-01', terms: [{ startsOn: '2026-09-01', cadence: 'Monthly', rateCents: 20000 }], historyComplete: true },
    { tenantId: TENANT, enrollmentId: 'e2', accountId: 'a2', accountName: 'Family 2', holders: [{ id: 'p2', name: 'Marcus', isPrimary: true }], studentId: 's2', studentName: 'Mia', programName: 'Rock Band', startsOn: '2026-09-01', terms: [{ startsOn: '2026-09-01', cadence: 'Monthly', rateCents: 20000 }], historyComplete: true },
    { tenantId: TENANT, enrollmentId: 'e3', accountId: 'a3', accountName: 'Family 3', holders: [{ id: 'p3', name: 'Priya', isPrimary: true }], studentId: 's3', studentName: 'Aarav', programName: 'Drums', startsOn: '2026-09-01', terms: [{ startsOn: '2026-09-01', cadence: 'Monthly', rateCents: 24000 }], historyComplete: true },
  ]

  // Shared Rock Band class appears twice for two students; cost must be counted ONCE ($60). Drums has missing rate.
  const scheduled = [
    { tenantId: TENANT, occurrenceId: 'band-w1', lessonDate: '2026-12-07', durationMinutes: 60, programName: 'Rock Band', assignedTeacherId: 't-alex', assignedTeacherName: 'Alex', actualTeacherId: 't-alex', actualTeacherName: 'Alex', occurrenceStatus: 'confirmed', rosterSize: 2 },
    { tenantId: TENANT, occurrenceId: 'band-w1', lessonDate: '2026-12-07', durationMinutes: 60, programName: 'Rock Band', assignedTeacherId: 't-alex', assignedTeacherName: 'Alex', actualTeacherId: 't-alex', actualTeacherName: 'Alex', occurrenceStatus: 'confirmed', rosterSize: 2 },
    { tenantId: TENANT, occurrenceId: 'drums-w1', lessonDate: '2026-12-08', durationMinutes: 30, programName: 'Drums', assignedTeacherId: 't-devon', assignedTeacherName: 'Devon', actualTeacherId: 't-devon', actualTeacherName: 'Devon', occurrenceStatus: 'confirmed' },
  ]
  const payTerms = [
    { id: 'pt-1', teacherPersonId: 't-alex', effectiveFrom: '2026-01-01', basis: 'hourly', rateCents: 6000 },
  ]

  const report = buildProgramMarginReport(subscriptions, scheduled, payTerms, {
    tenantId: TENANT,
    period: { preset: 'this-month' },
    today: '2026-12-30',
    timeZone: 'America/Los_Angeles',
  })

  const band = report.rows.find(r => r.programName === 'Rock Band')
  const drums = report.rows.find(r => r.programName === 'Drums')

  assert.equal(band.marginDefinitive, true)
  assert.equal(band.directTeachingCostCents, 6000, 'Shared class cost counted once')
  assert.equal(band.estimatedContributionCents, band.projectedTuitionCents - 6000)

  // Missing cost data prevents definitive margin for Drums and for school-wide summary
  assert.equal(drums.marginDefinitive, false)
  assert.equal(drums.estimatedContributionCents, null)
  assert.equal(drums.contributionPercent, null)
  assert.equal(report.summary.allCostsVerified, false)
  assert.equal(report.summary.estimatedContributionCents, null)

  const csv = exportProgramMarginCsv(report)
  assert.match(csv, /Estimated Contribution/)
  assert.doesNotMatch(csv, /Net Profit/i)
})

test('ODE-113: plain-language questions trace to identical saved report calculations, ask for clarification when ambiguous, and pause/resume scheduled summaries', () => {
  const { answerReportingQuestion, setScheduledSummaryState } = loadAsk()

  // Ambiguous question -> asks for clarification rather than fabricating numbers
  const vague = answerReportingQuestion('how are things going?', {}, { tenantId: TENANT, today: '2026-12-30', timeZone: 'America/Los_Angeles' })
  assert.equal(vague.status, 'clarify')
  assert.ok(vague.suggestions.length > 0)

  // Concrete overdue question matches buildPaymentsReport exactly
  const answered = answerReportingQuestion('How much is overdue right now?', {
    paymentsAccounts: [{
      tenantId: TENANT,
      accountId: 'acc-1',
      accountName: 'Elena Morales',
      holders: [{ id: 'p1', name: 'Elena Morales', isPrimary: true }],
      students: [{ id: 's1', name: 'Lucas Morales' }],
      charges: [{ id: 'c1', student: 's1', description: 'Tuition', cents: 27000, credit: 0, paid: 0, due: '2026-11-01', draft: false }],
      transactions: [],
    }],
  }, { tenantId: TENANT, today: '2026-12-30', timeZone: 'America/Los_Angeles' })

  assert.equal(answered.status, 'answered')
  assert.equal(answered.reportId, 'payments')
  assert.equal(answered.reportHref, '/dashboard/reporting/payments')
  assert.equal(answered.interpretedPeriod.timeZone, 'America/Los_Angeles')
  assert.match(answered.answer, /\$270\.00/)

  // Scheduled summary pause / resume keeps deliveryChannel undecided
  const paused = setScheduledSummaryState({
    id: 'sched-1',
    name: 'Weekly overdue summary',
    reportId: 'payments',
    period: { preset: 'last-30-days' },
    filters: { show: 'overdue' },
    cadence: 'weekly',
    timeZone: 'America/Los_Angeles',
    status: 'active',
    deliveryChannel: 'undecided',
    updatedAt: '',
  }, 'paused')
  assert.equal(paused.status, 'paused')
  assert.equal(paused.deliveryChannel, 'undecided')

  // Verify SQL migration security invariants
  const sql = read('supabase/migrations/202612300005_reporting_payroll_read.sql')
  assert.match(sql, /create or replace function public\.read_reporting_payroll/i)
  assert.match(sql, /security definer/i)
  assert.match(sql, /set search_path = ''/i)
  assert.match(sql, /revoke all on function public\.read_reporting_payroll\(uuid\) from public, anon, authenticated;/i)
  assert.match(sql, /grant execute on function public\.read_reporting_payroll\(uuid\) to service_role;/i)
})

test('ODE-112 & ODE-113 UI surfaces follow Odeon guardrails and wire cleanly into Reporting views', () => {
  const askSrc = read('components/reporting/AskReportingDrawer.tsx')
  assert.match(askSrc, /\/api\/reporting\/ask/)
  assert.match(askSrc, /SlidePanel/)
  assert.match(askSrc, /LoadingSkeleton/)
  assert.doesNotMatch(askSrc, /setInterval/)
  assert.doesNotMatch(askSrc, /Household/)

  const marginSrc = read('components/reporting/ProgramContributionSection.tsx')
  assert.match(marginSrc, /\/api\/reporting\/margin/)
  assert.match(marginSrc, /Estimated contribution/)
  assert.match(marginSrc, /ResponsiveDataTable/)
  assert.match(marginSrc, /LoadingSkeleton/)
  assert.doesNotMatch(marginSrc, /Net profit/i)
  assert.doesNotMatch(marginSrc, /setInterval/)

  for (const view of [
    'components/reporting/PaymentsReportView.tsx',
    'components/reporting/IncomeReportView.tsx',
    'components/reporting/TuitionReportView.tsx',
    'components/reporting/MakeupsReportView.tsx',
    'components/reporting/PayrollReportView.tsx',
  ]) {
    assert.match(read(view), /AskReportingDrawer/, `${view} wires AskReportingDrawer`)
  }
  assert.match(read('components/reporting/TuitionReportView.tsx'), /ProgramContributionSection/)
})


test('ODE-113: last month keeps the report and method across a school-local year boundary', () => {
  const { interpretReportingQuestion, answerReportingQuestion } = loadAsk()
  const params = new URLSearchParams('report=income&method=Cash&period=this-month&tenant=other&page=2&kpis=bad')
  const question = 'How about last month?'
  const interpreted = interpretReportingQuestion(question, params)
  assert.equal(interpreted.reportId, 'income')
  assert.equal(interpreted.filters.method, 'Cash')
  assert.equal(Object.keys(interpreted.filters).sort().join(','), 'method,view')
  const accounts = [{
    tenantId: TENANT, accountId: 'a', accountName: 'Example', holders: [], students: [], charges: [],
    transactions: [
      { id: 'a', date: '2026-12-05T19:00:00Z', method: 'Cash', sourceStatus: 'Successful', cents: 6000, evidence: 'matched_recorded_cash', recordedPayment: true },
      { id: 'b', date: '2026-12-05T19:00:00Z', method: 'Credit Card', sourceStatus: 'Successful', cents: 17000, receiptEligible: true },
    ],
  }]
  const options = { tenantId: TENANT, now: new Date('2027-02-01T01:00:00Z'), timeZone: 'America/Los_Angeles' }
  const answer = answerReportingQuestion(question, { incomeAccounts: accounts }, { ...options, interpreted })
  assert.equal(answer.interpretedPeriod.from, '2026-12-01')
  assert.equal(answer.interpretedPeriod.to, '2026-12-31')
  assert.equal(answer.metrics[0].value, '$60.00')
  assert.equal(params.get('period'), 'this-month')
  assert.equal(interpretReportingQuestion('How much is overdue?', params).filters.method, undefined)
  assert.equal(interpretReportingQuestion('Why did students leave?', params).kind, 'clarify')
})

test('ODE-113: preserve report-specific filters, custom dates and explicit overrides', () => {
  const { interpretReportingQuestion } = loadAsk()
  for (const [report, key, value] of [
    ['payments', 'show', 'failed'], ['tuition', 'program', 'Piano'],
    ['payroll', 'onlyCovers', 'true'], ['makeups', 'makeupStatus', 'used'],
  ]) {
    const params = new URLSearchParams({ report, [key]: value, search: 'Alex' })
    const result = interpretReportingQuestion('And last month?', params)
    assert.equal(result.reportId, report)
    assert.equal(result.filters[key], value)
    assert.equal(result.filters.search, 'Alex')
    assert.equal(result.period.preset, 'last-month')
  }
  const params = new URLSearchParams('report=payments&show=failed&period=custom&from=2026-10-02&to=2026-10-15')
  const result = interpretReportingQuestion('Which balances are overdue?', params)
  assert.equal(result.period.from, '2026-10-02')
  assert.equal(result.filters.show, 'overdue')
  const bad = new URLSearchParams('report=payments&bucket=invalid')
  assert.equal(interpretReportingQuestion('And last month?', bad).kind, 'clarify')
  params.delete('to')
  assert.equal(interpretReportingQuestion('And last month?', params).kind, 'clarify')
  assert.equal(interpretReportingQuestion('And last month?', new URLSearchParams('report=constructor')).kind, 'clarify')
})

test('ODE-113: contextual follow-ups recheck permissions before reading report data', async () => {
  const permissions = new Set(['billing'])
  const reads = []
  const { GET } = loadTs('app/api/reporting/ask/route.ts', {
    '@/lib/tenant-request': { authorizeTenantRequest: async () => ({
      ok: true, tenantId: TENANT, context: { roleKey: 'staff', permissions },
    }) },
    '@/lib/permissions': { PERMISSIONS: { contactsRead: 'contacts', billingRead: 'billing', staffManage: 'staff' } },
    '@/lib/supabase/admin': { supabaseAdmin: { rpc: async (name, args) => {
      assert.equal(args.p_tenant, TENANT)
      reads.push(name)
      if (name === 'read_reporting_enrollment_links') return { error: { code: 'PGRST202' } }
      if (name === 'read_reporting_tuition') return { data: { subscriptions: [] } }
      return { data: { accounts: [] } }
    } } },
    '@/lib/account-data-review': { accountDataReviewEnabled: () => false },
    '@/lib/reporting-contract': loadTs('lib/reporting-contract.ts'),
    '@/lib/reporting-ask': loadAsk(),
  })
  const ask = question => GET(new Request('https://example.org/api/reporting/ask?report=income&method=Cash&q=' + encodeURIComponent(question)))
  const first = await ask('How about last month?')
  assert.equal(first.status, 200)
  assert.equal((await first.json()).interpretedFilters.method, 'Cash')
  assert.equal((await ask('What about teaching hours?')).status, 403)
  assert.deepEqual(reads, ['read_reporting_income'])
  const impact = await ask('How did enrollments affect revenue last month?')
  assert.equal(impact.status, 200)
  assert.match((await impact.json()).answer, /Enrollment history is unavailable/)
  assert.deepEqual(reads.slice(1), ['read_reporting_income', 'read_reporting_tuition', 'read_reporting_enrollment_links'])
  permissions.clear()
  assert.equal((await ask('And this month?')).status, 403)
  assert.equal((await ask('What about pauses?')).status, 403)
  assert.equal(reads.length, 4)
})

test('ODE-113: explain net collection changes with signed, reconciling contributions', () => {
  const { interpretReportingQuestion, answerReportingQuestion } = loadAsk()
  const account = { tenantId: TENANT, accountId: 'example', accountName: 'Example', holders: [], students: [], charges: [], transactions: [] }
  function sale(month, piano, retail, name) {
    const date = month + '-07'
    const cents = piano + retail
    const id = month + name
    account.charges.push({
      id, cents, paid: cents, credit: 0, due: date, issuedAt: date, draft: false,
      allocations: [
        { id: id + '1', category: 'tuition', offeringName: name, cents: piano },
        { id: id + '2', category: 'retail', offeringName: 'Books', cents: retail },
      ],
    })
    account.transactions.push({
      id: 'tx-' + id, charge: id, date, method: 'Credit Card', sourceStatus: 'Successful', cents, receiptEligible: true,
    })
  }
  sale('2026-11', 21000, 1000, 'Piano')
  sale('2026-12', 11000, 3000, 'Piano')
  const ask = (question, query = '') => {
    const interpreted = interpretReportingQuestion(question, new URLSearchParams('report=income&period=last-month&' + query))
    return answerReportingQuestion(question, { incomeAccounts: [account] }, {
      tenantId: TENANT, today: '2027-01-20', timeZone: 'America/Los_Angeles', interpreted,
    })
  }
  const result = ask('Why did revenue drop last month?')
  assert.match(result.answer, /fell by \$80.00, from \$220.00 to \$140.00/)
  assert.match(result.answer, /2026-11-01 to 2026-11-30/)
  assert.match(result.metrics[0].label, /Piano/)
  assert.equal(result.metrics[0].value, '-$100.00')
  assert.equal(result.metrics[1].value, '+$20.00')
  const filtered = ask('Why did it drop?', 'category=tuition&view=method')
  assert.equal(filtered.metrics[0].value, '-$100.00')
  const methods = ask('By payment method?', 'category=tuition')
  assert.equal(methods.metrics[0].label, 'Credit Card')
  assert.equal(methods.metrics[0].value, '-$100.00')
  assert.equal(ask('Break it down by teacher').interpretedFilters.view, 'instructor')
  assert.match(filtered.answer, /from \$210.00 to \$110.00/)
  assert.match(ask('Why did it drop?', 'category=retail').answer, /rose by \$20.00/)
  assert.match(ask('What changed?', 'compare=prior-year').answer, /2025-12-01 to 2025-12-31/)
  assert.equal(ask('Why?', 'compare=none').status, 'clarify')
  assert.equal(ask('Why?', 'compare=custom').status, 'clarify')
  assert.match(ask('Why?', 'compare=custom&compareFrom=2026-12-01&compareTo=2026-12-31').answer, /held steady/)
  sale('2026-11', 3000, 0, 'Guitar')
  sale('2026-12', 200, 0, 'Drums')
  sale('2026-12', 100, 0, 'Violin')
  const grouped = ask('What changed?')
  assert.equal(grouped.metrics.length, 4)
  assert.equal(grouped.metrics[3].value, '+$3.00')
  assert.match(grouped.answer, /fell by \$107.00/)
})

test('ODE-113: enrollment movements reconcile separately from verified changes in cash receipts', () => {
  const { interpretReportingQuestion, answerReportingQuestion } = loadAsk()
  const term = (rateCents, startsOn = '2026-01-01') => ({ rateCents, startsOn, cadence: 'Monthly' })
  const sub = (id, extra) => ({
    tenantId: TENANT, enrollmentId: id, studentId: id, accountId: 'family', accountName: 'Family',
    studentName: 'Student', holders: [], programName: 'Piano', instructorName: 'Alex',
    startsOn: '2026-01-01', terms: [term(10000)], historyComplete: true, ...extra,
  })
  const tuitionSubscriptions = [
    sub('new', { startsOn: '2026-12-01', terms: [term(18000, '2026-12-01')] }),
    sub('left', { endsOn: '2026-11-30' }),
    sub('pause', { freezes: [{ startsOn: '2026-12-03', returnsOn: '2027-01-04' }] }),
    sub('return', { freezes: [{ startsOn: '2026-11-10', returnsOn: '2026-12-04' }] }),
    sub('price', { terms: [term(10000), term(12000, '2026-12-01')] }),
    sub('gap', { terms: [{ ...term(50000), endsBefore: '2026-12-01' }] }),
    sub('future', { startsOn: '2027-01-04' }),
    sub('other', { tenantId: 'another', startsOn: '2026-12-01' }),
  ]
  const account = { tenantId: TENANT, accountId: 'family', accountName: 'Family', holders: [], students: [], charges: [], transactions: [] }
  const enrollmentLinks = []
  function payment(id, date, cents, category = 'tuition') {
    account.charges.push({ id, cents, paid: cents, due: date, issuedAt: date, credit: 0, draft: false,
      allocations: [{ id: 'claim-' + id, category, offeringName: 'Piano', cents }] })
    account.transactions.push({ id: 'tx:' + id, charge: id, date, cents, method: 'Cash', recordedPayment: true, sourceStatus: 'Successful', receiptEligible: true })
    enrollmentLinks.push({ tenantId: TENANT, accountId: 'family', invoiceId: id, claimId: 'claim-' + id, enrollmentId: id })
  }
  payment('new', '2026-12-08', 9000)
  payment('left', '2026-11-05', 10000)
  payment('retail', '2026-12-09', 2000, 'retail')
  const ask = (question, overrides = {}, filters = '') => {
    const interpreted = interpretReportingQuestion(question, new URLSearchParams('report=income&period=last-month&' + filters))
    return answerReportingQuestion(question, { incomeAccounts: [account], tuitionSubscriptions, enrollmentLinks, ...overrides },
      { tenantId: TENANT, today: '2027-01-03', timeZone: 'America/Los_Angeles', interpreted })
  }
  const result = ask('What did enrollment changes contribute?')
  assert.match(result.answer, /rose by \$10.00/)
  assert.match(result.answer, /monthly tuition rose by \$100.00/)
  const values = Object.fromEntries(result.metrics.map(m => [m.label, m.value]))
  assert.equal(values['New enrollments (1)'], '+$180.00/mo')
  assert.equal(values['Withdrawals (1)'], '-$100.00/mo')
  assert.equal(values['Pauses (1)'], '-$100.00/mo')
  assert.equal(values['Returns (1)'], '+$100.00/mo')
  assert.equal(values['Rate changes (1)'], '+$20.00/mo')
  assert.equal(values['Collected · New enrollments'], '+$90.00')
  assert.equal(values['Collected · Withdrawals'], '-$100.00')
  assert.equal(values['Other collections'], '+$20.00')
  assert.match(result.incompleteData.join(' '), /1 subscription with incomplete/)
  for (const override of [{ tenantId: 'other' }, { accountId: 'other' }, { invoiceId: 'other' }, { claimId: 'unrelated' }]) {
    const unlinked = ask('Why did revenue change?', { enrollmentLinks: enrollmentLinks.map(link => ({ ...link, ...override })) })
    assert.match(unlinked.answer, /No matching invoice links/)
    assert.ok(!unlinked.metrics.some(m => m.label.includes('Collected')))
  }
  assert.match(ask('Did withdrawals affect revenue?', { tuitionSubscriptions: [] }).answer, /unavailable/)
  assert.match(ask('Did pauses affect revenue?', {}, 'category=retail').answer, /excludes tuition/)
  assert.match(ask('What about enrollments?', {}, 'compare=custom&compareFrom=2026-12-01&compareTo=2026-12-20').answer, /non-overlapping/)
})

test('ODE-27: Agent requires its flag, current membership and report permissions on each turn', async t => {
  const tenantFlag = process.env.ODEON_AGENT_PILOT_TENANT
  t.after(() => {
    if (tenantFlag === undefined) delete process.env.ODEON_AGENT_PILOT_TENANT
    else process.env.ODEON_AGENT_PILOT_TENANT = tenantFlag
  })
  const calendarFlag = process.env.ODEON_AGENT_CALENDAR
  const old = process.env.NEXT_PUBLIC_ODEON_AGENT
  t.after(() => {
    if (calendarFlag === undefined) delete process.env.ODEON_AGENT_CALENDAR
    else process.env.ODEON_AGENT_CALENDAR = calendarFlag
    if (old === undefined) delete process.env.NEXT_PUBLIC_ODEON_AGENT
    else process.env.NEXT_PUBLIC_ODEON_AGENT = old
  })
  const context = { roleKey: 'admin', permissions: new Set(['billing']), membershipId: 'current' }
  const reads = []
  const { rosterAnswer } = loadTs('lib/agent/roster.ts')
  const day = '2027-01-02'
  const school = { timezone: 'America/Los_Angeles', starts_on: '2026-12-01', through_date: '2027-05-01' }
  const lesson = { kind: 'lesson', serviceType: 'private', date: day, status: 'Scheduled', studentIds: ['a'], studentNames: [] }
  const calendar = [lesson, { ...lesson, serviceType: 'group', studentIds: ['a', 'b'] },
    { ...lesson, status: 'Cancelled', studentIds: ['c'] }, { ...lesson, kind: 'admin', studentIds: [] }]
  const now = new Date('2027-01-02T02:00:00Z') // Friday evening at school
  const { POST } = loadTs('app/api/reporting/ask/route.ts', {
    '@/lib/agent/calendar-server': { checkCalendar: async (_request, tenant, question, previous, student, roster) => {
      if (roster) return rosterAnswer(school, calendar, question, roster.day, now)
      assert.equal(tenant, TENANT)
      return { status: 'answered', question, answer: student ? 'lesson lookup' : previous ? 'follow-up' : 'first' }
    } },
    '@/lib/tenant-request': { authorizeTenantRequest: async () => ({ ok: true, tenantId: TENANT, context }) },
    '@/lib/permissions': { PERMISSIONS: { contactsRead: 'contacts', billingRead: 'billing', staffManage: 'staff', staffRead: 'staff.read', schedulingManage: 'scheduling.manage' } },
    '@/lib/supabase/admin': { supabaseAdmin: { rpc: async (name, args) => {
      assert.equal(args.p_tenant, TENANT)
      reads.push(name)
      return { data: { accounts: [] } }
    } } },
    '@/lib/account-data-review': { accountDataReviewEnabled: () => false },
    '@/lib/reporting-contract': loadTs('lib/reporting-contract.ts'),
    '@/lib/reporting-ask': loadAsk(),
  })
  const ask = (q, membershipId = 'current', schedule) => POST(new Request('https://example.org/api/reporting/ask?report=income', {
    method: 'POST', body: JSON.stringify({ q, membershipId, schedule }),
  }))
  delete process.env.NEXT_PUBLIC_ODEON_AGENT
  assert.equal((await ask('And last month?')).status, 404)
  process.env.NEXT_PUBLIC_ODEON_AGENT = '1'
  const lookup = 'Is Alex free for piano on Friday?'
  process.env.ODEON_AGENT_CALENDAR = '0'
  assert.equal((await (await ask(lookup)).json()).status, 'unavailable')
  process.env.ODEON_AGENT_CALENDAR = '1'
  assert.equal((await ask(lookup)).status, 403)
  context.roleKey = 'owner'
  assert.equal((await (await ask(lookup)).json()).answer, 'first')
  assert.equal((await (await ask('Looking at 4pm ideally', 'current', { day: '2027-01-15' })).json()).answer, 'follow-up')
  context.roleKey = 'admin'
  assert.equal((await ask('4pm', 'current', { day: '2027-01-15' })).status, 403)
  context.permissions.add('staff.read')
  context.permissions.add('scheduling.manage')
  assert.equal((await ask("Move Sarah's piano lesson to Friday")).status, 403)
  assert.equal((await ask('4pm', 'current', { source: 'lesson' })).status, 403)
  context.permissions.add('calendar.correct')
  for (const q of ["Move Sarah's piano lesson to Friday", 'Does Sarah have a makeup credit?']) {
    assert.equal((await (await ask(q)).json()).answer, 'lesson lookup')
  }
  assert.equal((await (await ask('Does she have a makeup credit?', 'current', { source: 'lesson' })).json()).answer, 'lesson lookup')
  assert.equal((await ask('And last month?', 'previous')).status, 403)
  assert.equal((await ask('')).status, 400)
  assert.equal((await ask('x'.repeat(401))).status, 400)
  assert.equal((await ask('Teaching hours?')).status, 403)
  assert.equal((await (await ask('Refund this payment')).json()).status, 'clarify')
  context.roleKey = 'teacher'
  assert.equal((await ask('And last month?')).status, 403)
  context.roleKey = 'admin'
  assert.equal((await ask('And last month?')).status, 200)
  context.permissions.clear()
  assert.equal((await ask('And this month?')).status, 403)
  assert.deepEqual(reads, ['read_reporting_income'])
  process.env.NEXT_PUBLIC_ODEON_AGENT = 'pilot'
  context.permissions.add('billing')
  process.env.ODEON_AGENT_PILOT_TENANT = TENANT
  assert.equal((await ask(lookup)).status, 403)
  context.roleKey = 'owner'
  delete process.env.ODEON_AGENT_PILOT_TENANT
  assert.equal((await ask(lookup)).status, 403)
  process.env.ODEON_AGENT_PILOT_TENANT = 'another'
  assert.equal((await ask(lookup)).status, 403)
  process.env.ODEON_AGENT_PILOT_TENANT = TENANT
  assert.equal((await ask(lookup)).status, 200)
  const query = 'how many studnets do we have on saturday 02'
  const headcount = await (await ask(query)).json()
  assert.equal(headcount.answer, '2 students are scheduled for Saturday, January 2 across 1 private lesson and 1 group class.')
  assert.deepEqual(headcount.schedule, { kind: 'roster', day })
  const follow = async q => (await ask(q, 'current', headcount.schedule)).json()
  assert.equal((await follow('attendance')).answer, headcount.answer)
  assert.equal((await follow('im asking for students coming in tomorrow saturday')).answer, headcount.answer)
  assert.equal((await (await ask('attendance')).json()).status, 'clarify')
  assert.equal((await follow('what about Sunday?')).schedule.day, '2027-01-03')
  for (const q of ['students coming tomorrow Monday', 'how many students Saturday 09', 'how many students Monday at 4pm']) {
    assert.equal((await follow(q)).status, 'clarify')
  }
  assert.equal((await follow('2028-01-01')).status, 'unavailable')
  calendar.push({ ...lesson, studentIds: [] })
  assert.equal((await follow('attendance')).status, 'unavailable')
  context.roleKey = 'admin'
  assert.equal((await ask(query)).status, 403)
  context.roleKey = 'owner'
  for (const q of ['How much is overdue?', 'Income last month']) {
    const result = await (await ask(q)).json()
    assert.equal(result.status, 'unavailable')
    assert.equal(result.metrics, undefined)
  }
  assert.deepEqual(reads, ['read_reporting_income', 'read_reporting_payments', 'read_reporting_income'])
})

test('ODE-27: conversational routing accepts only verified plans and uses school calculations', async t => {
  const original = { ...process.env }
  const oldFetch = global.fetch
  t.after(() => {
    global.fetch = oldFetch
    for (const key of ['NEXT_PUBLIC_ODEON_AGENT', 'ODEON_AGENT_OPENAI', 'OPENAI_API_KEY']) {
      if (original[key] === undefined) delete process.env[key]
      else process.env[key] = original[key]
    }
  })
  process.env.NEXT_PUBLIC_ODEON_AGENT = '1'
  process.env.OPENAI_API_KEY = 'test-only'
  process.env.ODEON_AGENT_OPENAI = '0'
  const input = []
  let result = { tool: 'collections', period: 'this-month' }
  global.fetch = async (url, options) => {
    assert.equal(url, 'https://api.openai.com/v1/chat/completions')
    input.push(JSON.parse(options.body))
    if (!result) throw new Error('offline')
    return Response.json({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(result) } }] })
  }
  const reads = []
  const actor = { roleKey: 'admin', membershipId: 'example-member', permissions: new Set(['billing']) }
  const { POST } = loadTs('app/api/reporting/ask/route.ts', {
    '@/lib/agent/report-plan.mjs': await import('../../lib/agent/report-plan.mjs'),
    '@/lib/tenant-request': { authorizeTenantRequest: async () => ({ ok: true, tenantId: TENANT, context: actor }) },
    '@/lib/permissions': { PERMISSIONS: { contactsRead: 'contacts', billingRead: 'billing', staffManage: 'staff' } },
    '@/lib/supabase/admin': { supabaseAdmin: { rpc: async name => {
      reads.push(name)
      return { data: { accounts: [{ tenantId: TENANT, accountId: 'a', accountName: 'A', holders: [], students: [], charges: [], transactions: [] }] } }
    } } },
    '@/lib/account-data-review': { accountDataReviewEnabled: () => false },
    '@/lib/reporting-contract': loadTs('lib/reporting-contract.ts'),
    '@/lib/reporting-ask': loadAsk(),
  })
  const ask = q => POST(new Request('https://example.org/api/reporting/ask?report=income&method=Cash&search=PrivateName', {
    method: 'POST', body: JSON.stringify({ q, membershipId: actor.membershipId }),
  }))
  const q = 'How much did we bring in last month?'
  assert.equal((await (await ask(q)).json()).status, 'clarify')
  process.env.ODEON_AGENT_OPENAI = '1'
  await ask('How much did we bring in for Jamie?')
  await ask('Refund this payment')
  assert.equal(input.length, 0)
  const data = await (await ask(q)).json()
  assert.equal(data.question, q)
  assert.equal(data.reportId, 'income')
  assert.equal(data.interpretedPeriod.preset, 'last-month')
  assert.equal(data.interpretedFilters.method, 'Cash')
  assert.equal(data.metrics[data.financial.primary].value, '$0.00')
  assert.equal(data.metrics[data.financial.primary].label, 'Net collected')
  assert.match(data.financial.caption, / – /)
  assert.equal(input.length, 1)
  assert.equal(input[0].store, false)
  assert.doesNotMatch(JSON.stringify(input), /PrivateName|example-member|test-only/)
  assert.equal(JSON.parse(input[0].messages[1].content).previousTool, 'collections')
  result = { tool: 'hours', period: 'keep' }
  assert.equal((await ask('How much did staff work?')).status, 403)
  for (result of [{ tool: 'collections', period: 'keep', amount: 10 }, { tool: 'constructor', period: 'keep' },
    { tool: 'collections', period: 'yesterday' }, { tool: 'refuse', period: 'keep' }, null]) {
    assert.equal((await (await ask(q)).json()).status, 'clarify')
  }
  assert.deepEqual(reads, ['read_reporting_income'])
  actor.permissions.clear()
  assert.equal((await ask(q)).status, 403)
  assert.equal(input.length, 7)
})

test('private desk checks owner and school before model use and forwards only a bounded plan',async t=>{
  const saved = { ...process.env }
  const before = global.fetch
  const flags = {NEXT_PUBLIC_ENABLE_NATIVE_ENROLLMENT:'true', NEXT_PUBLIC_ODEON_AGENT:'pilot', ODEON_AGENT_CALENDAR:'1', ODEON_AGENT_DESK:'1', ODEON_AGENT_PILOT_TENANT:TENANT, OPENAI_API_KEY:'test-only'}
  Object.assign(process.env,flags)
  t.after(()=>{
    global.fetch=before
    for (const key of Object.keys(flags)) {
      if(saved[key]===undefined) delete process.env[key]
      else process.env[key]=saved[key]
    }
  })
  const actor={roleKey:'admin',permissions:new Set(['billing']),membershipId:'sensitive-member'}
  const plans=[]
  global.fetch=async(url,options)=>{
    assert.equal(url,'https://api.openai.com/v1/chat/completions')
    const input=JSON.parse(options.body)
    plans.push(input)
    return Response.json({choices:[{finish_reason:'stop',message:{content:'{"tool":"students"}'}}]})
  }
  const {POST}=loadTs('app/api/reporting/ask/route.ts',{
    '@/lib/agent/calendar-server':{checkCalendar:async(_request,tenant,question,prior,student,_roster,_inquiry,handoff)=>{
      assert.equal(tenant,TENANT)
      assert.equal(student,true)
      assert.equal(prior.source,'original')
      assert.equal(handoff,true)
      return {status:'answered',question,answer:'Calendar review'}
    }},
    '@/lib/agent/inquiry-plan.mjs':await import('../../lib/agent/inquiry-plan.mjs'),
    '@/lib/agent/desk-plan.mjs':await import('../../lib/agent/desk-plan.mjs'),
    '@/lib/agent/desk-server':{readDesk:async(_req,tenant,q,tool,prior)=>({tenant,q,tool,day:prior?.day})},
    '@/lib/tenant-request':{authorizeTenantRequest:async()=>({ok:true,tenantId:TENANT,context:actor})},
    '@/lib/permissions':{PERMISSIONS:{billingRead:'billing'}},
    '@/lib/supabase/admin':{supabaseAdmin:{}},
    '@/lib/account-data-review':{accountDataReviewEnabled:()=>false},
    '@/lib/reporting-contract':loadTs('lib/reporting-contract.ts'),
    '@/lib/reporting-ask':loadAsk(),
  })
  const ask=q=>POST(new Request('https://example.org/api/reporting/ask?search=private',{
    method:'POST',body:JSON.stringify({membershipId:actor.membershipId,q,schedule:{kind:'desk',tool:'students',day:'2027-01-02',secret:'private'}})
  }))
  assert.equal((await ask('How many are in groups?')).status,403)
  actor.roleKey='owner'
  process.env.ODEON_AGENT_PILOT_TENANT='other'
  assert.equal((await ask('How many are in groups?')).status,403)
  assert.equal(plans.length,0)
  process.env.ODEON_AGENT_PILOT_TENANT=TENANT
  const result=await (await ask('How many are in groups?')).json()
  assert.equal(result.tool,'students')
  for (const q of ['Who is the busiest teacher', 'Who is our busiest teacher meaning who has more lessons']) {
    const routed=await (await ask(q)).json()
    assert.equal(routed.tool,'analysis')
    assert.equal(routed.tenant,TENANT)
  }
  assert.equal(result.day,'2027-01-02')
  assert.equal(plans.length,1)
  assert.equal(plans[0].store,false)
  assert.doesNotMatch(JSON.stringify(plans),/sensitive-member|private"|2027-01-02|11111111|test-only/)
  assert.equal((await (await ask('Book a makeup')).json()).status,'clarify')
  assert.equal((await (await ask('Go ahead')).json()).status,'clarify')
  for (const q of ['Book a makeup','Confirm the move','Go ahead','Book it at 4:30pm']) {
    const response = await POST(new Request('https://example.org/api/reporting/ask',{
      method:'POST',body:JSON.stringify({q,membershipId:actor.membershipId,schedule:{source:'original'}})
    }))
    assert.equal((await response.json()).answer,'Calendar review')
  }
  for (const q of ['Confirm enrollment', 'Enroll this student for piano on Thursdays - semiprivate', 'Open enrollment']) {
    const handoff = await (await ask(q)).json()
    assert.equal(handoff.openEnrollment,true)
    assert.equal(handoff.reportId,undefined)
    assert.equal(handoff.schedule,undefined)
  }
  actor.roleKey='admin'
  assert.equal((await ask('Open enrollment')).status,403)
  actor.roleKey='owner'
  process.env.NEXT_PUBLIC_ENABLE_NATIVE_ENROLLMENT='false'
  assert.equal((await (await ask('Confirm enrollment')).json()).status,'unavailable')
  await ask('How many students with Jane Doe?')
  assert.equal(plans.length,1)
})

test('billing lookup rechecks owner, tenant, membership and never sends the family name to the model', async t => {
  const flags={NEXT_PUBLIC_ODEON_AGENT:'pilot',ODEON_AGENT_PILOT_TENANT:TENANT,ODEON_AGENT_CALENDAR:'1',ODEON_AGENT_DESK:'1'}
  const saved={...process.env}
  Object.assign(process.env,flags)
  t.after(()=>{for(const key of Object.keys(flags)) if(saved[key]===undefined) delete process.env[key]; else process.env[key]=saved[key]})
  const actor={roleKey:'admin',membershipId:'m',permissions:new Set()}
  const reads=[]
  const {POST}=loadTs('app/api/reporting/ask/route.ts',{
    '@/lib/tenant-request':{authorizeTenantRequest:async()=>({ok:true,tenantId:TENANT,context:actor})},
    '@/lib/permissions':{PERMISSIONS:{}},'@/lib/account-data-review':{accountDataReviewEnabled:()=>false},
    '@/lib/reporting-contract':loadTs('lib/reporting-contract.ts'),'@/lib/reporting-ask':loadAsk(),
    '@/lib/agent/billing':loadTs('lib/agent/billing.ts'),
    '@/lib/supabase/admin':{supabaseAdmin:{
      rpc:async(name,args)=>{reads.push([name,args.p_tenant]);return {data:{accounts:[],subscriptions:[]}}},
      from:()=>({select:()=>({eq:()=>({maybeSingle:async()=>({data:{state:{setup:{school:[{values:{timezone:'America/Los_Angeles'}}]}}}})})})})
    }}
  })
  const ask=(membershipId='m')=>POST(new Request('https://example.org/api/reporting/ask',{method:'POST',body:JSON.stringify({membershipId,q:'Balance for Alex Lane'})}))
  assert.equal((await ask()).status,403)
  actor.roleKey='owner'
  assert.equal((await ask('stale')).status,403)
  assert.equal(reads.length,0)
  assert.equal((await (await ask()).json()).status,'clarify')
  assert.deepEqual(reads,[['read_reporting_payments',TENANT],['read_reporting_tuition',TENANT]])
})
