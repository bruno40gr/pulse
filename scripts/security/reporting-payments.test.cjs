/* eslint-disable @typescript-eslint/no-require-imports -- Existing synthetic test harness. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { createHarness } = require('./synthetic-harness.cjs')

const root = path.join(__dirname, '../..')
const read = rel => fs.readFileSync(path.join(root, rel), 'utf8')

function loadContract() {
  return createHarness().load('lib/reporting-contract.ts')
}

function loadPayments() {
  return createHarness().load('lib/reporting-payments.ts')
}

function loadNav() {
  return createHarness().load('lib/work-area-navigation.ts')
}

const TENANT = '00000000-0000-4000-8000-000000000001'
const OTHER_TENANT = '00000000-0000-4000-8000-000000000002'

test('ODE-103: rolling periods advance in school timezone while fixed custom dates stay fixed', () => {
  const { resolveReportPeriod, normalizeSavedReportViews, savedReportViewsStorageKey } = loadContract()
  // 2026-12-31T02:00:00Z is Dec 30 in Los Angeles and Dec 30 in New York; 2026-12-31T06:00:00Z is Dec 30 in LA and Dec 31 in NY.
  const boundaryInstant = new Date('2026-12-31T06:00:00Z')
  const la = resolveReportPeriod({ preset: 'last-30-days' }, { now: boundaryInstant, timeZone: 'America/Los_Angeles' })
  const ny = resolveReportPeriod({ preset: 'last-30-days' }, { now: boundaryInstant, timeZone: 'America/New_York' })
  assert.equal(la.today, '2026-12-30')
  assert.equal(la.from, '2026-12-01')
  assert.equal(ny.today, '2026-12-31')
  assert.equal(ny.from, '2026-12-02')

  const fixed = resolveReportPeriod({ preset: 'custom', from: '2026-11-01', to: '2026-11-30' }, { now: boundaryInstant, timeZone: 'America/Los_Angeles' })
  assert.equal(fixed.kind, 'fixed')
  assert.equal(fixed.from, '2026-11-01')
  assert.equal(fixed.to, '2026-11-30')

  const threeMonths = resolveReportPeriod({ preset: 'last-3-months' }, { today: '2026-12-30', timeZone: 'America/Los_Angeles' })
  assert.equal(threeMonths.from, '2026-09-30')
  assert.equal(threeMonths.to, '2026-12-30')

  const saved = normalizeSavedReportViews([
    { id: 'v1', name: 'Monday check', reportId: 'payments', period: { preset: 'last-30-days' }, filters: { show: 'overdue' }, columns: ['account', 'overdue', 'bogus'] },
    { id: 'v2', name: 'Bad dates', reportId: 'payments', period: { preset: 'custom', from: '2026-12-10', to: '2026-12-01' }, filters: {} },
    { id: 'v3', name: 'Other report', reportId: 'income', period: { preset: 'this-month' }, filters: {} },
  ], 'payments', ['account', 'overdue', 'oldestDue'])
  assert.equal(saved.length, 1)
  assert.deepEqual(saved[0].columns, ['account', 'overdue'])
  assert.equal(savedReportViewsStorageKey(TENANT, 'mem-1', 'payments'), `odeon:reporting-views:v1:${TENANT}:mem-1:payments`)
})

test('ODE-102 + ODE-109: tenant isolation, single-counted shared invoices, school-local aging, and pagination-independent totals', () => {
  const { buildPaymentsReport, exportPaymentsReportCsv } = loadPayments()
  const { paginateReportRows } = loadContract()

  const sharedInvoice = {
    id: 'inv-shared',
    student: 'stu-1',
    description: 'September tuition',
    cents: 27000,
    credit: 0,
    paid: 0,
    due: '2026-09-15',
    draft: false,
  }

  const accounts = [
    {
      tenantId: TENANT,
      accountId: 'acc-1',
      accountName: 'Elena Morales',
      holders: [{ id: 'per-1', name: 'Elena Morales', isPrimary: true }],
      students: [{ id: 'stu-1', name: 'Lucas Morales' }, { id: 'stu-2', name: 'Sofia Morales' }],
      charges: [
        sharedInvoice,
        // Draft and voided must be excluded from unpaid totals.
        { id: 'inv-draft', student: 'stu-1', description: 'Draft Jan', cents: 20000, credit: 0, paid: 0, due: '2026-12-01', draft: true },
        { id: 'inv-void', student: 'stu-1', description: 'Voided', cents: 15000, credit: 0, paid: 0, due: '2026-11-01', draft: false, sourceStatus: 'Voided' },
      ],
      transactions: [],
    },
    {
      // Duplicate reference to sharedInvoice on another account row must still be counted once.
      tenantId: TENANT,
      accountId: 'acc-2',
      accountName: 'Rohan Patel',
      holders: [{ id: 'per-2', name: 'Rohan Patel', isPrimary: true }],
      students: [{ id: 'stu-3', name: 'Aarav Patel' }],
      charges: [
        sharedInvoice,
        { id: 'inv-partial', student: 'stu-3', description: 'Oct tuition', cents: 32000, credit: 0, paid: 16000, due: '2026-10-20', draft: false },
      ],
      transactions: [
        { id: 'tx-partial', charge: 'inv-partial', date: '2026-11-12T18:00:00Z', cents: 16000, method: 'Cash', sourceStatus: 'Successful', receiptEligible: true },
      ],
    },
    {
      // Account-only charge with no student, due today (not overdue).
      tenantId: TENANT,
      accountId: 'acc-3',
      accountName: 'Carlos Rivera',
      holders: [{ id: 'per-3', name: 'Carlos Rivera', isPrimary: true }],
      students: [],
      charges: [
        { id: 'inv-today', student: null, description: 'Studio booking', cents: 12000, credit: 0, paid: 0, due: '2026-12-30', draft: false },
      ],
      transactions: [],
    },
    {
      // Missing due date stays unclassified; never fabricated into overdue.
      tenantId: TENANT,
      accountId: 'acc-4',
      accountName: 'David Nolan',
      holders: [{ id: 'per-4', name: 'David Nolan', isPrimary: true }],
      students: [{ id: 'stu-4', name: 'Chloe Nolan' }],
      charges: [
        { id: 'inv-nodate', student: 'stu-4', description: 'Prior balance', cents: 14000, credit: 0, paid: 0, due: '', draft: false },
      ],
      transactions: [],
    },
    {
      // Foreign tenant record must never appear.
      tenantId: OTHER_TENANT,
      accountId: 'acc-foreign',
      accountName: 'Foreign School',
      holders: [{ id: 'per-9', name: 'Foreign Holder', isPrimary: true }],
      students: [],
      charges: [{ id: 'inv-foreign', student: null, description: 'Foreign', cents: 99900, credit: 0, paid: 0, due: '2026-01-01', draft: false }],
      transactions: [],
    },
  ]

  const report = buildPaymentsReport(accounts, {
    tenantId: TENANT,
    today: '2026-12-30',
    timeZone: 'America/Los_Angeles',
    filters: { show: 'open' },
  })

  assert.equal(report.rows.length, 4)
  assert.equal(report.rows.some(r => r.accountId === 'acc-foreign'), false)
  // Shared invoice $270 (91+) + partial remaining $160 (61-90) = $430 overdue.
  assert.equal(report.summary.overdueCents, 43000)
  // Overdue $430 + due today $120 + unknown due $140 = $690 total outstanding.
  assert.equal(report.summary.totalOutstandingCents, 69000)
  assert.equal(report.summary.agingTotals['91+'], 27000)
  assert.equal(report.summary.agingTotals['61-90'], 16000)
  assert.equal(report.summary.agingTotals['not-due'], 12000)
  assert.equal(report.summary.agingTotals.unknown, 14000)

  const todayRow = report.rows.find(r => r.accountId === 'acc-3')
  assert.equal(todayRow.overdueCents, 0)
  assert.equal(todayRow.status, 'Due today')
  assert.equal(todayRow.oldestDue, '2026-12-30')

  const unknownRow = report.rows.find(r => r.accountId === 'acc-4')
  assert.equal(unknownRow.oldestDue, null)
  assert.equal(unknownRow.hasUnknownDueDate, true)
  assert.equal(report.incompleteData.length, 1)

  // Pagination changes never alter full-set totals or CSV coverage.
  const page25 = paginateReportRows(report.rows, 1, 25)
  const page50 = paginateReportRows(report.rows, 1, 50)
  assert.equal(page25.totalRows, page50.totalRows)
  const detailCsv = exportPaymentsReportCsv(report, 'detail')
  assert.match(detailCsv, /School timezone,America\/Los_Angeles/)
  assert.match(detailCsv, /Incomplete data,1 account with missing due date/)
  assert.match(detailCsv, /Elena Morales/)
  assert.match(detailCsv, /Carlos Rivera/)
})

test('ODE-110: failed attempts never reduce debt, unrelated success never clears alert, co-payer settlement clears alert with history preserved', () => {
  const { buildPaymentsReport } = loadPayments()

  const accounts = [
    {
      // Unrelated payment on INV-B must NOT clear failed attempt on INV-A.
      tenantId: TENANT,
      accountId: 'acc-unrelated',
      accountName: 'Mateo Alvarez',
      holders: [{ id: 'per-a', name: 'Mateo Alvarez', isPrimary: true }],
      students: [{ id: 'stu-a', name: 'Leo Alvarez' }],
      charges: [
        { id: 'inv-a', student: 'stu-a', description: 'Dec tuition', cents: 16000, credit: 0, paid: 0, due: '2026-12-05', draft: false },
        { id: 'inv-b', student: 'stu-a', description: 'Workbook', cents: 2500, credit: 0, paid: 2500, due: '2026-12-10', draft: false },
      ],
      transactions: [
        { id: 'tx-fail-a', charge: 'inv-a', date: '2026-12-11T17:00:00Z', cents: 16000, method: 'Credit Card', payer: 'Mateo Alvarez', sourceStatus: 'Failed' },
        { id: 'tx-ok-b', charge: 'inv-b', date: '2026-12-12T17:00:00Z', cents: 2500, method: 'Credit Card', payer: 'Mateo Alvarez', sourceStatus: 'Successful', receiptEligible: true },
      ],
      requiresAutopay: false,
    },
    {
      // Co-payer Sarah Kim settles INV-C after Daniel Kim's card failed -> cleared, history kept.
      tenantId: TENANT,
      accountId: 'acc-copayer',
      accountName: 'Daniel Kim',
      holders: [
        { id: 'per-dk', name: 'Daniel Kim', isPrimary: true },
        { id: 'per-sk', name: 'Sarah Kim', isPrimary: false },
      ],
      students: [{ id: 'stu-nk', name: 'Noah Kim' }],
      charges: [
        { id: 'inv-c', student: 'stu-nk', description: 'Dec tuition', cents: 32000, credit: 0, paid: 32000, due: '2026-12-01', draft: false },
      ],
      transactions: [
        { id: 'tx-fail-c', charge: 'inv-c', date: '2026-12-02T17:00:00Z', cents: 32000, method: 'Credit Card', payer: 'Daniel Kim', sourceStatus: 'Failed', failureReason: 'Card expired' },
        { id: 'tx-ok-c', charge: 'inv-c', date: '2026-12-04T17:00:00Z', cents: 32000, method: 'Credit Card', payer: 'Sarah Kim', sourceStatus: 'Successful', receiptEligible: true },
      ],
      requiresAutopay: true,
    },
    {
      // Voided invoice clears follow-up without claiming payment.
      tenantId: TENANT,
      accountId: 'acc-voided',
      accountName: 'Claire Foster',
      holders: [{ id: 'per-cf', name: 'Claire Foster', isPrimary: true }],
      students: [],
      charges: [
        { id: 'inv-v', student: null, description: 'Trial', cents: 14000, credit: 0, paid: 0, due: '2026-12-06', draft: false, sourceStatus: 'Voided' },
      ],
      transactions: [
        { id: 'tx-fail-v', charge: 'inv-v', date: '2026-12-06T17:00:00Z', cents: 14000, method: 'Credit Card', payer: 'Claire Foster', sourceStatus: 'Failed', failureReason: 'Card declined' },
      ],
    },
  ]

  const all = buildPaymentsReport(accounts, {
    tenantId: TENANT,
    today: '2026-12-30',
    timeZone: 'America/Los_Angeles',
    filters: { show: 'all' },
  })

  const unrelated = all.rows.find(r => r.accountId === 'acc-unrelated')
  assert.equal(unrelated.unresolvedFailedCount, 1)
  assert.equal(unrelated.status, 'Failed')
  // Unknown decline reason uses plain "Payment failed" without inventing a reason.
  assert.equal(unrelated.failureReason, 'Payment failed')
  assert.equal(unrelated.lastSuccessfulPayment.invoiceId, 'inv-b')
  assert.equal(unrelated.overdueCents, 16000)

  const copayer = all.rows.find(r => r.accountId === 'acc-copayer')
  assert.equal(copayer.unresolvedFailedCount, 0)
  assert.equal(copayer.resolvedFailedCount, 1)
  assert.equal(copayer.status, 'Paid')
  assert.equal(copayer.failedAttempts[0].settledByOtherPayer, true)
  assert.deepEqual(JSON.parse(JSON.stringify(copayer.coHolders)), [{ id: 'per-sk', name: 'Sarah Kim' }])

  const voided = all.rows.find(r => r.accountId === 'acc-voided')
  assert.equal(voided.unresolvedFailedCount, 0)
  assert.equal(voided.resolvedFailedCount, 1)
  assert.equal(voided.status, 'Voided')
  assert.equal(voided.failedAttempts[0].resolutionKind, 'voided')
  assert.equal(voided.lastSuccessfulPayment, null)
})

test('ODE-103 CSV export neutralizes spreadsheet formula injection', () => {
  const { buildReportCsv, resolveReportPeriod } = loadContract()
  const period = resolveReportPeriod({ preset: 'last-30-days' }, { today: '2026-12-30' })
  const csv = buildReportCsv(
    { report: 'Payments', mode: 'detail', period, filters: {}, units: 'USD', incompleteData: [], totalMatchingRows: 1 },
    ['Account holder', 'Amount'],
    [['=HYPERLINK("https://evil.example")', '-140.00']],
  )
  assert.match(csv, /"'=HYPERLINK\(""https:\/\/evil\.example""\)",-140\.00/)
})

test('Reporting API enforces read-only GET, billing.read authorization, CSV export, and explicit unavailable handling', async () => {
  const ts = require('typescript')
  const vm = require('node:vm')
  const routeSrc = read('app/api/reporting/payments/route.ts')
  assert.doesNotMatch(routeSrc, /export\s+(async\s+)?function\s+(POST|PUT|PATCH|DELETE)/)
  assert.match(routeSrc, /PERMISSIONS\.billingRead/)
  assert.match(routeSrc, /allowDemo:\s*false/)
  assert.match(routeSrc, /Cache-Control':\s*'private, no-store'/)

  const contract = loadContract()
  const payments = loadPayments()
  const kpiCards = createHarness().load('lib/reporting-kpi-cards.ts')
  const permissions = createHarness().load('lib/permissions.ts')

  function loadRoute(deps) {
    const exports = {}
    const { outputText } = ts.transpileModule(routeSrc, {
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
    })
    vm.runInNewContext(outputText, {
      exports,
      URL,
      URLSearchParams,
      Request,
      Response,
      process: { env: {} },
      require: key => deps[key],
    })
    return exports
  }

  const baseDeps = {
    '@/lib/permissions': permissions,
    '@/lib/reporting-contract': contract,
    '@/lib/reporting-kpi-cards': kpiCards,
    '@/lib/reporting-payments': payments,
    '@/lib/account-data-review': { accountDataReviewEnabled: () => false },
  }

  // Revoked / unauthorized user cannot read or export CSV.
  const forbiddenRoute = loadRoute({
    ...baseDeps,
    '@/lib/tenant-request': {
      authorizeTenantRequest: async (_req, opts) => {
        assert.equal(opts.permission, 'billing.read')
        assert.equal(opts.allowDemo, false)
        return { ok: false, status: 403, error: 'Forbidden' }
      },
    },
    '@/lib/supabase/admin': {
      supabaseAdmin: {
        rpc: async () => { throw new Error('must not query when forbidden') },
      },
    },
  })
  const res403 = await forbiddenRoute.GET(new Request(`https://app.example/api/reporting/payments?tenant=${TENANT}&format=csv`))
  assert.equal(res403.status, 403)
  assert.equal(res403.headers.get('Cache-Control'), 'private, no-store')

  // Missing SQL function reports unavailable explicitly.
  const missingRoute = loadRoute({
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
        rpc: async () => ({ data: null, error: { code: 'PGRST202', message: 'not found' } }),
      },
    },
  })
  const resMissing = await missingRoute.GET(new Request(`https://app.example/api/reporting/payments?tenant=${TENANT}`))
  assert.equal(resMissing.status, 200)
  assert.deepEqual(await resMissing.json(), { unavailable: true })

  // Valid authorized JSON + CSV responses match full-set totals.
  const liveRoute = loadRoute({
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
            accounts: [{
              tenantId: TENANT,
              accountId: 'acc-1',
              accountName: 'Elena Morales',
              holders: [{ id: 'p1', name: 'Elena Morales', isPrimary: true }],
              students: [{ id: 's1', name: 'Lucas Morales' }],
              charges: [{ id: 'inv-1', student: 's1', description: 'Tuition', cents: 27000, credit: 0, paid: 0, due: '2026-09-15', draft: false }],
              transactions: [],
            }],
          },
          error: null,
        }),
        from: () => ({
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: null, error: null }),
            }),
          }),
        }),
      },
    },
  })

  const resBad = await liveRoute.GET(new Request(`https://app.example/api/reporting/payments?tenant=${TENANT}&period=custom&from=2026-12-20&to=2026-12-01`))
  assert.equal(resBad.status, 400)

  const resJson = await liveRoute.GET(new Request(`https://app.example/api/reporting/payments?tenant=${TENANT}&period=last-30-days&show=open`))
  assert.equal(resJson.status, 200)
  const json = await resJson.json()
  assert.equal(json.unavailable, false)
  assert.equal(json.summary.overdueCents, 27000)
  assert.equal(json.rows.length, 1)
  assert.equal(json.rows[0].holderName, 'Elena Morales')

  const resCsv = await liveRoute.GET(new Request(`https://app.example/api/reporting/payments?tenant=${TENANT}&format=csv&export=detail`))
  assert.equal(resCsv.status, 200)
  assert.match(resCsv.headers.get('Content-Type') || '', /text\/csv/)
  const csvText = await resCsv.text()
  assert.match(csvText, /Elena Morales/)
  assert.match(csvText, /270\.00/)
})

test('Navigation places Reporting under Management separate from Insights and UI follows Odeon guardrails', () => {
  const { workAreasForAccess } = loadNav()
  const ownerOps = workAreasForAccess({ roleKey: 'owner' }).find(a => a.id === 'operations')
  const reporting = ownerOps.links.find(l => l.label === 'Reporting')
  const insights = ownerOps.links.find(l => l.label === 'Insights')
  assert.ok(reporting, 'Owner sees Reporting')
  assert.ok(insights, 'Insights stays separate')
  assert.equal(reporting.group, 'Management')
  assert.equal(reporting.href, '/dashboard/reporting/payments')
  assert.deepEqual(Array.from(reporting.children, c => [c.href, c.label]), [
    ['/dashboard/reporting/payments', 'Payments'],
    ['/dashboard/reporting/income', 'Income'],
    ['/dashboard/reporting/makeups', 'Makeups'],
    ['/dashboard/reporting/payroll', 'Staff hours'],
  ])

  const teacherOps = workAreasForAccess({ roleKey: 'teacher' }).find(a => a.id === 'operations')
  assert.equal(teacherOps.links.some(l => l.label === 'Reporting'), false, 'Teacher without billing permission does not see Reporting')

  const viewSrc = read('components/reporting/PaymentsReportView.tsx')
  assert.match(viewSrc, /LoadingSkeleton/)
  assert.match(viewSrc, /RichDataTable/)
  assert.match(viewSrc, /TablePersonName/)
  assert.match(viewSrc, /ContactProfileLink/)
  assert.match(viewSrc, /SlidePanel/)
  assert.doesNotMatch(viewSrc, /setInterval/)
  assert.doesNotMatch(viewSrc, /Household/)
})

test('Self-paying adult student deduplication, full-set sorting before pagination, and SQL migration contract', () => {
  const { buildPaymentsReport } = loadPayments()
  const { paginateReportRows } = loadContract()

  const report = buildPaymentsReport([
    {
      tenantId: TENANT,
      accountId: 'acc-self',
      accountName: 'Zara Lin',
      holders: [{ id: 'person-zara', name: 'Zara Lin', isPrimary: true }],
      students: [{ id: 'student-zara', personId: 'person-zara', name: 'Zara Lin' }],
      charges: [{ id: 'c1', student: 'student-zara', description: 'Voice', cents: 15000, credit: 0, paid: 0, due: '2026-12-01', draft: false }],
      transactions: [],
    },
    {
      tenantId: TENANT,
      accountId: 'acc-higher',
      accountName: 'Aaron Park',
      holders: [{ id: 'person-aaron', name: 'Aaron Park', isPrimary: true }],
      students: [{ id: 'student-leo', personId: 'person-leo', name: 'Leo Park' }],
      charges: [{ id: 'c2', student: 'student-leo', description: 'Piano', cents: 42000, credit: 0, paid: 0, due: '2026-12-15', draft: false }],
      transactions: [],
    },
  ], {
    tenantId: TENANT,
    today: '2026-12-30',
    timeZone: 'America/Los_Angeles',
    sort: { key: 'overdue', direction: 'desc' },
  })

  assert.equal(report.rows.length, 2)
  assert.equal(report.rows[0].holderName, 'Aaron Park', 'Sort runs across full set before pagination')
  const page1 = paginateReportRows(report.rows, 1, 1)
  assert.equal(page1.rows[0].holderName, 'Aaron Park')
  const zara = report.rows.find(r => r.accountId === 'acc-self')
  assert.deepEqual(JSON.parse(JSON.stringify(zara.students)), [], 'Self-paying adult student is not duplicated beneath holder name')

  const sql = read('supabase/migrations/202612300001_reporting_payments_read.sql')
  assert.match(sql, /create or replace function public\.read_reporting_payments/i)
  assert.match(sql, /security definer/i)
  assert.match(sql, /set search_path = ''/i)
  assert.match(sql, /revoke all on function public\.read_reporting_payments\(uuid, date\) from public, anon, authenticated;/i)
  assert.match(sql, /grant execute on function public\.read_reporting_payments\(uuid, date\) to service_role;/i)
  assert.match(sql, /ah\.tenant_id = p_tenant/i)
  assert.match(sql, /s\.balance_cents = \(/i)
  assert.match(sql, /'personId', st\.person_id/i)
})

test('Payments customizable KPI cards evaluate over full filtered set and wire ReportKpiStrip', () => {
  const {
    buildPaymentsReport,
    evaluatePaymentsKpiValue,
    PAYMENTS_DEFAULT_KPI_CARDS,
    PAYMENTS_KPI_CATALOG,
  } = loadPayments()

  assert.equal(PAYMENTS_DEFAULT_KPI_CARDS.length, 2)
  assert.deepEqual(
    Array.from(PAYMENTS_DEFAULT_KPI_CARDS, c => c.metricId),
    ['overdue', 'totalOutstanding'],
  )
  assert.ok(PAYMENTS_KPI_CATALOG.length >= 6)

  const report = buildPaymentsReport([
    {
      tenantId: TENANT,
      accountId: 'acc-91plus',
      accountName: 'Elena Morales',
      holders: [{ id: 'p-1', name: 'Elena Morales', isPrimary: true }],
      students: [{ id: 's-1', name: 'Lucas Morales' }],
      requiresAutopay: true,
      paymentMethods: [{ id: 'pm-1', payerId: 'p-1', label: 'Visa 4242', status: 'Expired' }],
      charges: [
        { id: 'c-old', student: 's-1', description: 'Sep tuition', cents: 27000, credit: 0, paid: 0, due: '2026-09-15', draft: false },
        { id: 'c-not-due', student: 's-1', description: 'Jan tuition', cents: 15000, credit: 0, paid: 0, due: '2027-01-10', draft: false },
      ],
      transactions: [
        { id: 'tx-fail', charge: 'c-old', date: '2026-12-20T18:00:00Z', cents: 27000, method: 'Credit Card', sourceStatus: 'Failed', failureReason: 'Expired card' },
      ],
    },
    {
      tenantId: TENANT,
      accountId: 'acc-recent',
      accountName: 'Rohan Patel',
      holders: [{ id: 'p-2', name: 'Rohan Patel', isPrimary: true }],
      students: [],
      requiresAutopay: true,
      paymentMethods: [{ id: 'pm-2', payerId: 'p-2', label: 'MC 1111', status: 'Active' }],
      charges: [
        { id: 'c-15d', student: null, description: 'Dec tuition', cents: 18000, credit: 0, paid: 0, due: '2026-12-15', draft: false },
      ],
      transactions: [],
    },
    {
      tenantId: TENANT,
      accountId: 'acc-unverified',
      accountName: 'Unverified Account',
      holders: [{ id: 'p-3', name: 'Unverified Account', isPrimary: true }],
      students: [],
      balancesVerified: false,
      charges: [
        { id: 'c-unv', student: null, description: 'Unverified', cents: 50000, credit: 0, paid: 0, due: '2026-09-01', draft: false },
      ],
      transactions: [],
    },
  ], {
    tenantId: TENANT,
    today: '2026-12-30',
    timeZone: 'America/Los_Angeles',
  })

  // Defaults match summary identically
  assert.equal(evaluatePaymentsKpiValue(report.rows, PAYMENTS_DEFAULT_KPI_CARDS[0]), 45000)
  assert.equal(evaluatePaymentsKpiValue(report.rows, PAYMENTS_DEFAULT_KPI_CARDS[1]), 60000)
  assert.equal(
    evaluatePaymentsKpiValue(report.rows, { id: 'payments-slot-3', metricId: 'failedPayments', label: 'Failed payments' }),
    1,
  )

  // Filtered custom cards: 91+ overdue bucket & expired autopay
  assert.equal(
    evaluatePaymentsKpiValue(report.rows, { id: 'custom-91', metricId: 'overdue', label: '91+ overdue', filterKey: 'bucket', filterValue: '91+' }),
    27000,
  )
  assert.equal(
    evaluatePaymentsKpiValue(report.rows, { id: 'custom-exp', metricId: 'overdue', label: 'Expired card overdue', filterKey: 'autopayState', filterValue: 'expired' }),
    27000,
  )
  assert.equal(
    evaluatePaymentsKpiValue(report.rows, { id: 'custom-not-due', metricId: 'notYetDue', label: 'Not yet due' }),
    15000,
  )
  assert.equal(
    evaluatePaymentsKpiValue(report.rows, { id: 'custom-autopay', metricId: 'autopayAttention', label: 'Autopay attention' }),
    1,
  )

  const viewSrc = read('components/reporting/PaymentsReportView.tsx')
  assert.match(viewSrc, /ReportKpiStrip/)
  assert.match(viewSrc, /PAYMENTS_DEFAULT_KPI_CARDS/)
  assert.match(viewSrc, /PAYMENTS_KPI_PRESETS/)
  const stripSrc = read('components/reporting/ReportKpiStrip.tsx')
  assert.match(stripSrc, /MoreHorizontal/, 'Customize cards is tucked behind a quiet 3-dot menu')
  assert.doesNotMatch(stripSrc, /<Select\b|<Input\b/, 'Preset picker avoids dropdowns and text inputs')
  const routeSrc = read('app/api/reporting/payments/route.ts')
  assert.match(routeSrc, /evaluatePaymentsKpiValue/)
  assert.match(routeSrc, /kpiValues/)

  // Repeated card retries on the same account count as 1 failed-payment account (matching table rows 1-to-1)
  const retryReport = buildPaymentsReport([
    {
      tenantId: TENANT,
      accountId: 'acc-retries',
      accountName: 'Hana Ko',
      holders: [{ id: 'p-hana', name: 'Hana Ko', isPrimary: true }],
      students: [],
      charges: [
        { id: 'inv-a', student: null, description: 'Nov tuition', cents: 16000, credit: 0, paid: 0, due: '2026-11-01', draft: false },
        { id: 'inv-b', student: null, description: 'Dec tuition', cents: 16000, credit: 0, paid: 0, due: '2026-12-01', draft: false },
      ],
      transactions: [
        { id: 'f1', charge: 'inv-a', date: '2026-11-02', method: 'Credit Card', sourceStatus: 'Failed', cents: 16000 },
        { id: 'f2', charge: 'inv-a', date: '2026-11-04', method: 'Credit Card', sourceStatus: 'Failed', cents: 16000 },
        { id: 'f3', charge: 'inv-b', date: '2026-12-02', method: 'Credit Card', sourceStatus: 'Failed', cents: 16000 },
        { id: 'f4', charge: 'inv-b', date: '2026-12-04', method: 'Credit Card', sourceStatus: 'Failed', cents: 16000 },
      ],
    },
  ], {
    tenantId: TENANT,
    today: '2026-12-30',
    timeZone: 'America/Los_Angeles',
    filters: { show: 'failed' },
  })
  assert.equal(retryReport.rows.length, 1)
  assert.equal(retryReport.summary.failedAccountCount, 1)
  assert.equal(retryReport.summary.failedInvoiceCount, 2)
  assert.equal(
    evaluatePaymentsKpiValue(retryReport.rows, { id: 'payments-slot-3', metricId: 'failedPayments', label: 'Failed payments' }),
    1,
  )
})

