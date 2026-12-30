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
const OTHER_TENANT = '22222222-2222-4222-8222-222222222222'

const loadContract = () => loadTs('lib/reporting-contract.ts')
const loadKpi = () => loadTs('lib/reporting-kpi-cards.ts')
const loadTuition = () => loadTs('lib/reporting-tuition.ts')

test('ODE-106: opening-to-closing reconciliation, unique student retention cohort, returning subscriptions counted once, future separation, and incomplete history flagging', () => {
  const { buildTuitionReport, evaluateTuitionKpiValue } = loadTuition()

  const subscriptions = [
    // Student 1 (Lucas) has TWO subscriptions: ongoing Piano ($240) + newly started Guitar ($180)
    {
      tenantId: TENANT,
      enrollmentId: 'enr-1',
      accountId: 'acc-1',
      accountName: 'Elena Morales',
      holders: [{ id: 'p-elena', name: 'Elena Morales', isPrimary: true }],
      studentId: 'stu-lucas',
      studentName: 'Lucas Morales',
      programName: 'Private Piano 30m',
      instrument: 'Piano',
      instructorName: 'Maya Brooks',
      startsOn: '2026-09-01',
      endsOn: null,
      freezes: [],
      terms: [{ startsOn: '2026-09-01', cadence: 'Monthly', rateCents: 24000 }],
      historyComplete: true,
    },
    {
      tenantId: TENANT,
      enrollmentId: 'enr-2',
      accountId: 'acc-1',
      accountName: 'Elena Morales',
      holders: [{ id: 'p-elena', name: 'Elena Morales', isPrimary: true }],
      studentId: 'stu-lucas',
      studentName: 'Lucas Morales',
      programName: 'Guitar Ensemble',
      instrument: 'Guitar',
      instructorName: 'Alex Rivera',
      startsOn: '2026-12-05',
      endsOn: null,
      freezes: [],
      terms: [{ startsOn: '2026-12-05', cadence: 'Monthly', rateCents: 18000 }],
      historyComplete: true,
    },
    // Student 2 (Mia): price change from $270 to $300 on Dec 15
    {
      tenantId: TENANT,
      enrollmentId: 'enr-3',
      accountId: 'acc-2',
      accountName: 'Marcus Chen',
      holders: [{ id: 'p-marcus', name: 'Marcus Chen', isPrimary: true }],
      studentId: 'stu-mia',
      studentName: 'Mia Chen',
      programName: 'Private Guitar 45m',
      instrument: 'Guitar',
      instructorName: 'Alex Rivera',
      startsOn: '2026-08-01',
      endsOn: null,
      freezes: [],
      terms: [
        { startsOn: '2026-08-01', endsBefore: '2026-12-15', cadence: 'Monthly', rateCents: 27000 },
        { startsOn: '2026-12-15', cadence: 'Monthly', rateCents: 30000 },
      ],
      historyComplete: true,
    },
    // Student 3 (Noah): paused on Dec 10, returns Jan 12
    {
      tenantId: TENANT,
      enrollmentId: 'enr-4',
      accountId: 'acc-3',
      accountName: 'Sarah Jenkins',
      holders: [{ id: 'p-sarah', name: 'Sarah Jenkins', isPrimary: true }],
      studentId: 'stu-noah',
      studentName: 'Noah Jenkins',
      programName: 'Private Drums 30m',
      instrument: 'Drums',
      instructorName: 'Devon Grant',
      startsOn: '2026-07-01',
      endsOn: null,
      freezes: [{ startsOn: '2026-12-10', returnsOn: '2027-01-12', reason: 'Holiday travel' }],
      terms: [{ startsOn: '2026-07-01', cadence: 'Monthly', rateCents: 24000 }],
      historyComplete: true,
    },
    // Student 4 (Aarav): paused in Nov, returned on Dec 8 -> counts as returned ONCE
    {
      tenantId: TENANT,
      enrollmentId: 'enr-5',
      accountId: 'acc-4',
      accountName: 'Priya Patel',
      holders: [{ id: 'p-priya', name: 'Priya Patel', isPrimary: true }],
      studentId: 'stu-aarav',
      studentName: 'Aarav Patel',
      programName: 'Private Piano 30m',
      instrument: 'Piano',
      instructorName: 'Maya Brooks',
      startsOn: '2026-06-01',
      endsOn: null,
      freezes: [{ startsOn: '2026-11-15', returnsOn: '2026-12-08', reason: 'Break' }],
      terms: [{ startsOn: '2026-06-01', cadence: 'Monthly', rateCents: 24000 }],
      historyComplete: true,
    },
    // Student 5 (Chloe): ended Dec 15
    {
      tenantId: TENANT,
      enrollmentId: 'enr-6',
      accountId: 'acc-5',
      accountName: 'Daniel Brooks',
      holders: [{ id: 'p-daniel', name: 'Daniel Brooks', isPrimary: true }],
      studentId: 'stu-chloe',
      studentName: 'Chloe Brooks',
      programName: 'Voice Coaching 30m',
      instrument: 'Voice',
      instructorName: 'Hannah Lee',
      startsOn: '2026-05-01',
      endsOn: '2026-12-15',
      freezes: [],
      terms: [{ startsOn: '2026-05-01', cadence: 'Monthly', rateCents: 24000 }],
      historyComplete: true,
    },
    // Scheduled future start (Jan 10, 2027): must stay separate from Dec closing recurring tuition
    {
      tenantId: TENANT,
      enrollmentId: 'enr-future',
      accountId: 'acc-6',
      accountName: 'Olivia Torres',
      holders: [{ id: 'p-olivia', name: 'Olivia Torres', isPrimary: true }],
      studentId: 'stu-mateo',
      studentName: 'Mateo Torres',
      programName: 'Private Piano 30m',
      instrument: 'Piano',
      instructorName: 'Maya Brooks',
      startsOn: '2027-01-10',
      endsOn: null,
      freezes: [],
      terms: [{ startsOn: '2027-01-10', cadence: 'Monthly', rateCents: 24000 }],
      historyComplete: true,
    },
    // Incomplete history: missing verified terms -> flagged explicitly, never inferred as canceled
    {
      tenantId: TENANT,
      enrollmentId: 'enr-incomplete',
      accountId: 'acc-7',
      accountName: 'Legacy Family',
      holders: [{ id: 'p-leg', name: 'Legacy Family', isPrimary: true }],
      studentId: 'stu-leg',
      studentName: 'Sam Legacy',
      programName: 'Piano',
      instrument: 'Piano',
      startsOn: null,
      endsOn: null,
      terms: [],
      historyComplete: false,
    },
    // Foreign tenant must be ignored
    {
      tenantId: OTHER_TENANT,
      enrollmentId: 'enr-foreign',
      accountId: 'acc-f',
      accountName: 'Foreign',
      holders: [{ id: 'pf', name: 'Foreign', isPrimary: true }],
      studentId: 'sf',
      studentName: 'Foreign',
      programName: 'Piano',
      startsOn: '2026-01-01',
      terms: [{ startsOn: '2026-01-01', cadence: 'Monthly', rateCents: 99900 }],
      historyComplete: true,
    },
  ]

  const report = buildTuitionReport(subscriptions, {
    tenantId: TENANT,
    period: { preset: 'this-month' },
    today: '2026-12-30',
    timeZone: 'America/Los_Angeles',
  })

  const r = report.summary.reconciliation
  // Opening active on Dec 1: enr-1 ($240), enr-3 ($270), enr-4 ($240), enr-6 ($240) = 4 subs, $990
  assert.equal(r.openingSubscriptions, 4)
  assert.equal(r.openingMonthlyCents, 99000)
  // Movements: +1 start ($180), +1 return ($240), +$30 price change, -1 pause ($240), -1 end ($240)
  assert.equal(r.startedSubscriptions, 1)
  assert.equal(r.returnedSubscriptions, 1)
  assert.equal(r.pausedSubscriptions, 1)
  assert.equal(r.endedSubscriptions, 1)
  assert.equal(r.priceChangeDeltaCents, 3000)
  // Exact bridge identity: opening + started + returned - paused - ended === closing
  assert.equal(
    r.openingSubscriptions + r.startedSubscriptions + r.returnedSubscriptions - r.pausedSubscriptions - r.endedSubscriptions,
    r.closingSubscriptions,
  )
  assert.equal(
    r.openingMonthlyCents + r.startedMonthlyCents + r.returnedMonthlyCents + r.priceChangeDeltaCents - r.pausedMonthlyCents - r.endedMonthlyCents,
    r.closingMonthlyCents,
  )
  assert.equal(r.closingSubscriptions, 4)
  assert.equal(r.closingMonthlyCents, 96000)
  assert.equal(r.netMonthlyChangeCents, -3000)

  // Unique students separate from subscriptions: Lucas has 2 active subs at close (enr-1 + enr-2), counts ONCE!
  // Closing unique students: Lucas, Mia, Aarav = 3 unique students (4 subscriptions).
  // Opening cohort: Lucas, Mia, Noah, Chloe = 4 unique students; retained: Lucas, Mia = 2 -> 50%.
  assert.equal(report.summary.cohort.openingUniqueStudents, 4)
  assert.equal(report.summary.cohort.retainedUniqueStudents, 2)
  assert.equal(report.summary.cohort.closingUniqueStudents, 3)
  assert.equal(report.summary.cohort.retentionPercent, 50)

  // Future scheduled start ($240) + Noah's future return stay separate from actual closing recurring tuition.
  assert.equal(report.summary.scheduledFutureMonthlyCents, 24000)
  assert.equal(report.summary.incompleteHistoryCount, 1)
  assert.ok(report.incompleteData.some(m => /incomplete lifecycle/i.test(m)))

  // Admin-manufactured custom KPI card: Piano monthly recurring tuition = Lucas ($240) + Aarav ($240) = $480.
  const pianoMrr = evaluateTuitionKpiValue(report.rows, {
    id: 'custom-piano',
    metricId: 'monthlyRecurringTuition',
    label: 'Piano MRR',
    filterKey: 'instrument',
    filterValue: 'Piano',
  })
  assert.equal(pianoMrr, 48000)

  const guitarStarts = evaluateTuitionKpiValue(report.rows, {
    id: 'custom-guitar-starts',
    metricId: 'starts',
    label: 'Guitar starts',
    filterKey: 'instrument',
    filterValue: 'Guitar',
  })
  assert.equal(guitarStarts, 1)
})

test('Tuition API enforces auth, evaluates custom KPIs over full set before pagination, exports CSV, and satisfies SQL & UI guardrails', async () => {
  const contract = loadContract()
  const kpi = loadKpi()
  const tuition = loadTuition()
  const loadRoute = deps => loadTs('app/api/reporting/tuition/route.ts', deps)

  const baseDeps = {
    '@/lib/permissions': { PERMISSIONS: { billingRead: 'billing.read', contactsRead: 'contacts.read' } },
    '@/lib/account-data-review': { accountDataReviewEnabled: () => false },
    '@/lib/reporting-contract': contract,
    '@/lib/reporting-kpi-cards': kpi,
    '@/lib/reporting-tuition': tuition,
  }

  const forbidden = loadRoute({
    ...baseDeps,
    '@/lib/tenant-request': { authorizeTenantRequest: async () => ({ ok: false, status: 403, error: 'Forbidden' }) },
    '@/lib/supabase/admin': { supabaseAdmin: { rpc: async () => { throw new Error('must not query') } } },
  })
  assert.equal(forbidden.POST, undefined)
  const r403 = await forbidden.GET(new Request(`https://app.example/api/reporting/tuition?tenant=${TENANT}`))
  assert.equal(r403.status, 403)

  const live = loadRoute({
    ...baseDeps,
    '@/lib/tenant-request': {
      authorizeTenantRequest: async () => ({
        ok: true,
        tenantId: TENANT,
        context: { roleKey: 'owner', membershipId: 'm1', permissions: new Set(['billing.read', 'contacts.read']) },
      }),
    },
    '@/lib/supabase/admin': {
      supabaseAdmin: {
        rpc: async () => ({
          data: {
            subscriptions: [
              { tenantId: TENANT, enrollmentId: 'e1', accountId: 'a1', accountName: 'Elena', holders: [{ id: 'p1', name: 'Elena', isPrimary: true }], studentId: 's1', studentName: 'Lucas', programName: 'Piano', instrument: 'Piano', startsOn: '2026-09-01', terms: [{ startsOn: '2026-09-01', cadence: 'Monthly', rateCents: 24000 }], historyComplete: true },
              { tenantId: TENANT, enrollmentId: 'e2', accountId: 'a2', accountName: 'Marcus', holders: [{ id: 'p2', name: 'Marcus', isPrimary: true }], studentId: 's2', studentName: 'Mia', programName: 'Guitar', instrument: 'Guitar', startsOn: '2026-09-01', terms: [{ startsOn: '2026-09-01', cadence: 'Monthly', rateCents: 30000 }], historyComplete: true },
            ],
          },
          error: null,
        }),
        from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }) }),
      },
    },
  })

  const customKpis = encodeURIComponent(JSON.stringify([
    { id: 'c1', metricId: 'monthlyRecurringTuition', label: 'Piano MRR', filterKey: 'instrument', filterValue: 'Piano' },
  ]))
  const res = await live.GET(new Request(`https://app.example/api/reporting/tuition?tenant=${TENANT}&period=this-month&page=1&pageSize=1&kpis=${customKpis}`))
  assert.equal(res.status, 200)
  const json = await res.json()
  assert.equal(json.kpiValues.c1, 24000)

  const resCsv = await live.GET(new Request(`https://app.example/api/reporting/tuition?tenant=${TENANT}&period=this-month&format=csv&export=summary`))
  assert.equal(resCsv.status, 200)
  assert.match(await resCsv.text(), /Closing recurring tuition/)

  const sql = read('supabase/migrations/202612300003_reporting_tuition_read.sql')
  assert.match(sql, /create or replace function public\.read_reporting_tuition/i)
  assert.match(sql, /security definer/i)
  assert.match(sql, /set search_path = ''/i)
  assert.match(sql, /revoke all on function public\.read_reporting_tuition\(uuid\) from public, anon, authenticated;/i)
  assert.match(sql, /grant execute on function public\.read_reporting_tuition\(uuid\) to service_role;/i)

  const viewSrc = read('components/reporting/TuitionReportView.tsx')
  assert.match(viewSrc, /ReportKpiStrip/)
  assert.match(viewSrc, /LoadingSkeleton/)
  assert.match(viewSrc, /RichDataTable/)
  assert.doesNotMatch(viewSrc, /setInterval/)
})
