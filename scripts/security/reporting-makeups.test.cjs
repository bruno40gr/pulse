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
const loadMakeups = () => loadTs('lib/reporting-makeups.ts')

test('ODE-107: distinguishes attendance states, booking removes credit from owed, honors reinstatements, preserves recorded policy, and prevents double counting', () => {
  const { buildMakeupsReport, evaluateMakeupsKpiValue, exportMakeupsReportCsv } = loadMakeups()

  const occurrences = [
    // 1. Excused absence with still-owed credit (also reinstated after earlier cancel)
    {
      tenantId: TENANT,
      occurrenceId: 'occ-1',
      enrollmentId: 'enr-1',
      accountId: 'acc-1',
      accountName: 'Elena Morales',
      holders: [{ id: 'p-elena', name: 'Elena Morales', isPrimary: true }],
      studentId: 'stu-lucas',
      studentName: 'Lucas Morales',
      instrument: 'Piano',
      programName: 'Private Piano 30m',
      instructorName: 'Maya Brooks',
      lessonDate: '2026-12-10',
      occurrenceStatus: 'confirmed',
      attendanceStatus: 'Excused absence',
      credit: {
        id: 'cred-1',
        status: 'available',
        reason: '24h notice given — school policy award',
        policySource: 'policy',
        noticeHours: 36,
        earnedAt: '2026-12-09T18:00:00Z',
        expiresAt: '2027-06-10T23:59:59Z',
        bookedOccurrenceId: null,
        reinstated: true,
        reinstatedAt: '2026-12-18T18:00:00Z',
      },
    },
    // 2. Canceled lesson whose credit is BOOKED -> MUST NOT count in owed!
    {
      tenantId: TENANT,
      occurrenceId: 'occ-2',
      enrollmentId: 'enr-2',
      accountId: 'acc-2',
      accountName: 'Marcus Chen',
      holders: [{ id: 'p-marcus', name: 'Marcus Chen', isPrimary: true }],
      studentId: 'stu-mia',
      studentName: 'Mia Chen',
      instrument: 'Guitar',
      programName: 'Private Guitar 45m',
      instructorName: 'Alex Rivera',
      lessonDate: '2026-12-12',
      occurrenceStatus: 'cancelled',
      attendanceStatus: null,
      credit: {
        id: 'cred-2',
        status: 'booked',
        reason: 'Timely cancellation',
        policySource: 'policy',
        noticeHours: 48,
        earnedAt: '2026-12-10T18:00:00Z',
        expiresAt: '2027-06-12T23:59:59Z',
        bookedOccurrenceId: 'occ-makeup-2',
        bookedLessonDate: '2027-01-05',
      },
    },
    // 3. Used makeup credit
    {
      tenantId: TENANT,
      occurrenceId: 'occ-3',
      enrollmentId: 'enr-3',
      accountId: 'acc-3',
      accountName: 'Daniel Brooks',
      holders: [{ id: 'p-daniel', name: 'Daniel Brooks', isPrimary: true }],
      studentId: 'stu-chloe',
      studentName: 'Chloe Brooks',
      instrument: 'Voice',
      programName: 'Voice 30m',
      instructorName: 'Hannah Lee',
      lessonDate: '2026-12-04',
      occurrenceStatus: 'confirmed',
      attendanceStatus: 'Excused absence',
      credit: {
        id: 'cred-3',
        status: 'used',
        reason: 'Completed makeup lesson',
        policySource: 'default',
        noticeHours: 24,
        earnedAt: '2026-12-03T18:00:00Z',
        bookedOccurrenceId: 'occ-makeup-3',
        bookedLessonDate: '2026-12-15',
      },
    },
    // 4. Expired credit (recorded expiresAt in past)
    {
      tenantId: TENANT,
      occurrenceId: 'occ-4',
      enrollmentId: 'enr-4',
      accountId: 'acc-4',
      accountName: 'Sarah Jenkins',
      holders: [{ id: 'p-sarah', name: 'Sarah Jenkins', isPrimary: true }],
      studentId: 'stu-noah',
      studentName: 'Noah Jenkins',
      instrument: 'Drums',
      programName: 'Drums 30m',
      instructorName: 'Devon Grant',
      lessonDate: '2026-12-02',
      occurrenceStatus: 'confirmed',
      attendanceStatus: 'No-show',
      credit: {
        id: 'cred-4',
        status: 'available',
        reason: 'Short expiry credit',
        policySource: 'policy',
        noticeHours: 24,
        earnedAt: '2026-12-01T18:00:00Z',
        expiresAt: '2026-12-20T23:59:59Z',
      },
    },
    // 5. Attended lesson (no makeup)
    {
      tenantId: TENANT,
      occurrenceId: 'occ-5',
      enrollmentId: 'enr-1',
      accountId: 'acc-1',
      accountName: 'Elena Morales',
      holders: [{ id: 'p-elena', name: 'Elena Morales', isPrimary: true }],
      studentId: 'stu-lucas',
      studentName: 'Lucas Morales',
      instrument: 'Piano',
      programName: 'Private Piano 30m',
      instructorName: 'Maya Brooks',
      lessonDate: '2026-12-17',
      occurrenceStatus: 'confirmed',
      attendanceStatus: 'Present',
      credit: null,
    },
    // 6. Unmarked confirmed lesson
    {
      tenantId: TENANT,
      occurrenceId: 'occ-6',
      enrollmentId: 'enr-2',
      accountId: 'acc-2',
      accountName: 'Marcus Chen',
      holders: [{ id: 'p-marcus', name: 'Marcus Chen', isPrimary: true }],
      studentId: 'stu-mia',
      studentName: 'Mia Chen',
      instrument: 'Guitar',
      programName: 'Private Guitar 45m',
      instructorName: 'Alex Rivera',
      lessonDate: '2026-12-21',
      occurrenceStatus: 'confirmed',
      attendanceStatus: null,
      credit: null,
    },
    // 7. Unknown credit status stays unknown
    {
      tenantId: TENANT,
      occurrenceId: 'occ-7',
      enrollmentId: 'enr-4',
      accountId: 'acc-4',
      accountName: 'Sarah Jenkins',
      holders: [{ id: 'p-sarah', name: 'Sarah Jenkins', isPrimary: true }],
      studentId: 'stu-noah',
      studentName: 'Noah Jenkins',
      instrument: 'Drums',
      programName: 'Drums 30m',
      instructorName: 'Devon Grant',
      lessonDate: '2026-12-22',
      occurrenceStatus: 'cancelled',
      attendanceStatus: null,
      credit: {
        id: 'cred-unknown',
        status: 'unverified_import',
      },
    },
    // Foreign tenant must be ignored
    {
      tenantId: OTHER_TENANT,
      occurrenceId: 'occ-f',
      enrollmentId: 'enr-f',
      accountId: 'acc-f',
      accountName: 'Foreign',
      holders: [{ id: 'pf', name: 'Foreign', isPrimary: true }],
      studentId: 'sf',
      studentName: 'Foreign',
      instrument: 'Piano',
      programName: 'Piano',
      lessonDate: '2026-12-10',
      occurrenceStatus: 'cancelled',
      credit: { id: 'cf', status: 'available' },
    },
  ]

  const report = buildMakeupsReport(occurrences, {
    tenantId: TENANT,
    period: { preset: 'this-month' },
    today: '2026-12-30',
    timeZone: 'America/Los_Angeles',
  })

  assert.equal(report.summary.totalLessons, 7)
  assert.equal(report.summary.attendedCount, 1)
  assert.equal(report.summary.missedCount, 3) // 2 excused + 1 no-show
  assert.equal(report.summary.canceledCount, 2)
  assert.equal(report.summary.unmarkedCount, 1)
  assert.equal(report.summary.attendanceRatePercent, 25) // 1 / (1 + 3)

  // Mutually exclusive credit buckets — booked is NOT counted in owed!
  assert.equal(report.summary.owedCount, 1)
  assert.equal(report.summary.bookedCount, 1)
  assert.equal(report.summary.usedCount, 1)
  assert.equal(report.summary.expiredCount, 1)
  assert.equal(report.summary.unknownCreditCount, 1)

  const reinstatedRow = report.rows.find(r => r.occurrenceId === 'occ-1')
  assert.equal(reinstatedRow.reinstated, true)
  assert.equal(reinstatedRow.policySource, 'School policy')
  assert.equal(reinstatedRow.noticeHours, 36)

  // Custom KPI card: Piano makeups owed = 1; Guitar makeups owed = 0.
  assert.equal(evaluateMakeupsKpiValue(report.rows, {
    id: 'k1', metricId: 'makeupsOwed', label: 'Piano owed', filterKey: 'instrument', filterValue: 'Piano',
  }), 1)
  assert.equal(evaluateMakeupsKpiValue(report.rows, {
    id: 'k2', metricId: 'makeupsOwed', label: 'Guitar owed', filterKey: 'instrument', filterValue: 'Guitar',
  }), 0)

  const csv = exportMakeupsReportCsv(report, 'detail')
  assert.match(csv, /lessons only/i)
  assert.match(csv, /cred-1/)
  assert.doesNotMatch(csv, /USD/)
})

test('Makeups API enforces auth, custom KPIs, CSV export, and SQL & UI guardrails', async () => {
  const contract = loadContract()
  const kpi = loadKpi()
  const makeups = loadMakeups()
  const loadRoute = deps => loadTs('app/api/reporting/makeups/route.ts', deps)

  const baseDeps = {
    '@/lib/permissions': { PERMISSIONS: { billingRead: 'billing.read', contactsRead: 'contacts.read' } },
    '@/lib/account-data-review': { accountDataReviewEnabled: () => false },
    '@/lib/reporting-contract': contract,
    '@/lib/reporting-kpi-cards': kpi,
    '@/lib/reporting-makeups': makeups,
  }

  const forbidden = loadRoute({
    ...baseDeps,
    '@/lib/tenant-request': { authorizeTenantRequest: async () => ({ ok: false, status: 403, error: 'Forbidden' }) },
    '@/lib/supabase/admin': { supabaseAdmin: { rpc: async () => { throw new Error('must not query') } } },
  })
  assert.equal(forbidden.POST, undefined)
  const r403 = await forbidden.GET(new Request(`https://app.example/api/reporting/makeups?tenant=${TENANT}`))
  assert.equal(r403.status, 403)

  const sql = read('supabase/migrations/202612300004_reporting_makeups_read.sql')
  assert.match(sql, /create or replace function public\.read_reporting_makeups/i)
  assert.match(sql, /security definer/i)
  assert.match(sql, /set search_path = ''/i)
  assert.match(sql, /revoke all on function public\.read_reporting_makeups\(uuid\) from public, anon, authenticated;/i)
  assert.match(sql, /grant execute on function public\.read_reporting_makeups\(uuid\) to service_role;/i)
  assert.match(sql, /makeup_credits/i)
  assert.match(sql, /operational_lesson_attendance/i)

  const viewSrc = read('components/reporting/MakeupsReportView.tsx')
  assert.match(viewSrc, /ReportKpiStrip/)
  assert.match(viewSrc, /LoadingSkeleton/)
  assert.match(viewSrc, /RichDataTable/)
  assert.doesNotMatch(viewSrc, /setInterval/)
})
