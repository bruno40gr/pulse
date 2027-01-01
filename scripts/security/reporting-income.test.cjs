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
    // The income API fixtures use this-month with December 2026 transactions.
    Date: class extends Date {
      constructor(...args) { super(...(args.length ? args : ['2026-12-20T18:00:00Z'])) }
      static now() { return Date.parse('2026-12-20T18:00:00Z') }
    },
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
const loadIncome = () => loadTs('lib/reporting-income.ts')

test('ODE-105: period comparisons hide percentages on zero/unknown baseline, separate issued/dated balances, and exclude failed/pending attempts', () => {
  const { buildIncomeReport } = loadIncome()

  const accounts = [
    {
      tenantId: TENANT,
      accountId: 'acc-1',
      accountName: 'Elena Morales',
      holders: [{ id: 'p-elena', name: 'Elena Morales', isPrimary: true }],
      students: [{ id: 's-lucas', personId: 'p-lucas', name: 'Lucas Morales' }],
      charges: [
        // Issued in Dec 2026 ($300), fully paid
        { id: 'inv-dec', student: 's-lucas', description: 'Dec Tuition', cents: 30000, credit: 0, paid: 30000, due: '2026-12-01', issuedAt: '2026-12-01T18:00:00Z', draft: false },
        // Issued in Nov 2026 ($200), fully paid
        { id: 'inv-nov', student: 's-lucas', description: 'Nov Tuition', cents: 20000, credit: 0, paid: 20000, due: '2026-11-01', issuedAt: '2026-11-01T18:00:00Z', draft: false },
        // Draft charge must not count in issued invoices or balances
        { id: 'inv-draft', student: 's-lucas', description: 'Draft', cents: 50000, credit: 0, paid: 0, due: '2026-12-10', issuedAt: null, draft: true },
        // Voided charge must not count
        { id: 'inv-void', student: 's-lucas', description: 'Voided', cents: 15000, credit: 0, paid: 0, due: '2026-12-05', sourceStatus: 'Voided', draft: false },
        // Older open overdue invoice ($120) — dated balance only, not Dec issued flow
        { id: 'inv-old-open', student: 's-lucas', description: 'Oct Tuition', cents: 12000, credit: 0, paid: 0, due: '2026-10-05', issuedAt: '2026-10-01T18:00:00Z', draft: false },
      ],
      transactions: [
        // Dec successful card payment ($300)
        { id: 'tx-dec-1', charge: 'inv-dec', date: '2026-12-05T19:00:00Z', postedDate: '2026-12-05T19:00:00Z', fundedDate: '2026-12-07T19:00:00Z', method: 'Credit Card', sourceStatus: 'Successful', cents: 30000, surchargeCents: 900, receiptEligible: true },
        // Failed & Pending attempts in Dec must be excluded from collections
        { id: 'tx-dec-fail', charge: 'inv-old-open', date: '2026-12-08T19:00:00Z', postedDate: '2026-12-08T19:00:00Z', method: 'Credit Card', sourceStatus: 'Failed', cents: 12000, receiptEligible: false },
        { id: 'tx-dec-pend', charge: 'inv-old-open', date: '2026-12-09T19:00:00Z', postedDate: '2026-12-09T19:00:00Z', method: 'ACH', sourceStatus: 'Pending', cents: 12000, receiptEligible: false },
        // Nov successful payment ($200) for previous-month baseline
        { id: 'tx-nov-1', charge: 'inv-nov', date: '2026-11-05T19:00:00Z', postedDate: '2026-11-05T19:00:00Z', fundedDate: '2026-11-07T19:00:00Z', method: 'Credit Card', sourceStatus: 'Successful', cents: 20000, surchargeCents: 600, receiptEligible: true },
      ],
    },
    // Foreign tenant must be completely ignored
    {
      tenantId: OTHER_TENANT,
      accountId: 'acc-foreign',
      accountName: 'Foreign School',
      holders: [{ id: 'p-f', name: 'Foreign School', isPrimary: true }],
      students: [],
      charges: [{ id: 'inv-f', description: 'Foreign', cents: 99900, credit: 0, paid: 99900, due: '2026-12-01', issuedAt: '2026-12-01T18:00:00Z', draft: false }],
      transactions: [{ id: 'tx-f', charge: 'inv-f', date: '2026-12-02T18:00:00Z', method: 'Cash', sourceStatus: 'Successful', cents: 99900 }],
    },
  ]

  const report = buildIncomeReport(accounts, {
    tenantId: TENANT,
    period: { preset: 'this-month' },
    comparison: { mode: 'previous-period' },
    today: '2026-12-30',
    timeZone: 'America/Los_Angeles',
  })

  assert.equal(report.period.from, '2026-12-01')
  assert.equal(report.period.to, '2026-12-31')
  assert.equal(report.comparison.from, '2026-11-01')
  assert.equal(report.comparison.to, '2026-11-30')

  assert.equal(report.summary.netCollected.currentCents, 30000)
  assert.equal(report.summary.netCollected.baselineCents, 20000)
  assert.equal(report.summary.netCollected.deltaCents, 10000)
  assert.equal(report.summary.netCollected.deltaPercent, 50)

  assert.equal(report.summary.invoiced.currentCents, 30000)
  assert.equal(report.summary.invoiced.baselineCents, 20000)
  assert.equal(report.summary.excludedAttemptCount, 2)
  assert.equal(report.summary.excludedAttemptCents, 24000)

  // Dated balances stay separate from Dec period flows.
  assert.equal(report.summary.datedBalances.outstandingCents, 12000)
  assert.equal(report.summary.datedBalances.overdueCents, 12000)

  // Prior year has $0 baseline -> deltaPercent MUST be null (never Infinity or 100%).
  const priorYear = buildIncomeReport(accounts, {
    tenantId: TENANT,
    period: { preset: 'this-month' },
    comparison: { mode: 'prior-year' },
    today: '2026-12-30',
    timeZone: 'America/Los_Angeles',
  })
  assert.equal(priorYear.summary.netCollected.baselineCents, 0)
  assert.equal(priorYear.summary.netCollected.deltaCents, 30000)
  assert.equal(priorYear.summary.netCollected.deltaPercent, null)

  // Unknown invoice total must never become $0.
  const withUnknownTotal = buildIncomeReport([
    {
      tenantId: TENANT,
      accountId: 'acc-u',
      accountName: 'Unknown Total',
      holders: [{ id: 'p-u', name: 'Unknown Total', isPrimary: true }],
      students: [],
      charges: [{ id: 'inv-u', description: 'Legacy', cents: 0, totalUnavailable: true, credit: 0, paid: 0, due: '2026-12-10', issuedAt: '2026-12-10T18:00:00Z', draft: false }],
      transactions: [],
    },
  ], {
    tenantId: TENANT,
    period: { preset: 'this-month' },
    today: '2026-12-30',
    timeZone: 'America/Los_Angeles',
  })
  assert.equal(withUnknownTotal.summary.invoiced.currentCents, null)
  assert.ok(withUnknownTotal.incompleteData.some(msg => /unavailable total/i.test(msg)))
})

test('ODE-111: verified split allocations reconcile to exact collections, keep retail separate, and overlapping tags never inflate totals', () => {
  const { buildIncomeReport } = loadIncome()

  const accounts = [{
    tenantId: TENANT,
    accountId: 'acc-mix',
    accountName: 'Marcus Chen',
    holders: [{ id: 'p-marcus', name: 'Marcus Chen', isPrimary: true }],
    students: [{ id: 's-mia', personId: 'p-mia', name: 'Mia Chen' }],
    charges: [
      // Invoice ($250): $180 Guitar Tuition (with 2 overlapping tags), $40 Method Book (retail), $30 unallocated remainder
      {
        id: 'inv-split',
        student: 's-mia',
        description: 'Dec Bundle',
        cents: 25000,
        credit: 0,
        paid: 25000,
        due: '2026-12-01',
        issuedAt: '2026-12-01T18:00:00Z',
        draft: false,
        allocations: [
          {
            id: 'line-guitar',
            category: 'tuition',
            offeringName: 'Private Guitar 30m',
            instructorName: 'Alex Rivera',
            cents: 18000,
            tags: ['Beginner', 'Guitar', 'Private'],
          },
          {
            id: 'line-book',
            category: 'retail',
            offeringName: 'Hal Leonard Book 1',
            instructorName: null,
            cents: 4000,
            tags: ['Beginner', 'Materials'],
          },
        ],
      },
    ],
    transactions: [
      { id: 'tx-bundle', charge: 'inv-split', date: '2026-12-04T18:00:00Z', method: 'Credit Card', sourceStatus: 'Successful', cents: 25000, fundedDate: '2026-12-06T18:00:00Z', surchargeCents: 750, receiptEligible: true },
    ],
  }]

  const byService = buildIncomeReport(accounts, {
    tenantId: TENANT,
    period: { preset: 'this-month' },
    today: '2026-12-30',
    timeZone: 'America/Los_Angeles',
    filters: { view: 'service' },
  })

  // Overlapping tags ('Beginner', 'Guitar', 'Private') never inflate the $180 line.
  const sumBreakdown = byService.breakdown.reduce((s, r) => s + r.netCollectedCents, 0)
  assert.equal(sumBreakdown, byService.summary.netCollected.currentCents)
  assert.equal(sumBreakdown, 25000)

  const guitar = byService.breakdown.find(r => r.label === 'Private Guitar 30m')
  const book = byService.breakdown.find(r => r.label === 'Hal Leonard Book 1')
  const unallocated = byService.breakdown.find(r => r.category === 'unallocated')
  assert.equal(guitar.netCollectedCents, 18000)
  assert.equal(guitar.category, 'tuition')
  assert.equal(book.netCollectedCents, 4000)
  assert.equal(book.category, 'retail')
  assert.equal(unallocated.netCollectedCents, 3000)

  // Filtering by category keeps summary Net Collected reconciled with filtered breakdown sum.
  const retailOnly = buildIncomeReport(accounts, {
    tenantId: TENANT,
    period: { preset: 'this-month' },
    today: '2026-12-30',
    timeZone: 'America/Los_Angeles',
    filters: { view: 'service', category: 'retail' },
  })
  assert.equal(retailOnly.summary.netCollected.currentCents, 4000)
  assert.equal(retailOnly.breakdown.length, 1)
  assert.equal(retailOnly.breakdown[0].label, 'Hal Leonard Book 1')

  // Filtering by overlapping tag ('Beginner') still yields single counted total.
  const tagFiltered = buildIncomeReport(accounts, {
    tenantId: TENANT,
    period: { preset: 'this-month' },
    today: '2026-12-30',
    timeZone: 'America/Los_Angeles',
    filters: { view: 'service', tag: 'Beginner' },
  })
  assert.equal(tagFiltered.summary.netCollected.currentCents, 25000)
})

test('ODE-104: posted vs funded dates, cash/check vs bank deposits, non-doubled reversals, separate processor fees, and unmatched payments', () => {
  const { buildIncomeReport, exportIncomeReportCsv } = loadIncome()

  const accounts = [{
    tenantId: TENANT,
    accountId: 'acc-rec',
    accountName: 'Sarah Jenkins',
    holders: [{ id: 'p-sarah', name: 'Sarah Jenkins', isPrimary: true }],
    students: [{ id: 's-noah', personId: 'p-noah', name: 'Noah Jenkins' }],
    charges: [
      { id: 'inv-1', student: 's-noah', description: 'Jan Tuition (Paid Dec)', cents: 18000, credit: 0, paid: 18000, due: '2027-01-01', issuedAt: '2026-12-20T18:00:00Z', draft: false },
      { id: 'inv-2', student: 's-noah', description: 'Cash Lesson', cents: 6000, credit: 0, paid: 6000, due: '2026-12-12', issuedAt: '2026-12-12T18:00:00Z', draft: false },
      { id: 'inv-3', student: 's-noah', description: 'Reversed Cash', cents: 5000, credit: 0, paid: 0, due: '2026-12-14', sourceStatus: 'Voided', draft: false },
      { id: 'inv-4', student: 's-noah', description: 'Unfunded Card', cents: 10000, credit: 0, paid: 10000, due: '2026-12-29', issuedAt: '2026-12-29T18:00:00Z', draft: false },
    ],
    transactions: [
      // Dec 30 payment funded Jan 2 -> stays in December collections, fundedAmount = 18000 - 540 = 17460
      { id: 'tx-dec-jan-fund', charge: 'inv-1', date: '2026-12-30T20:00:00Z', postedDate: '2026-12-30T20:00:00Z', fundedDate: '2027-01-02T18:00:00Z', method: 'Credit Card', sourceStatus: 'Successful', cents: 18000, surchargeCents: 540, evidence: 'matched_successful_card', receiptEligible: true },
      // Staff-recorded cash -> distinct from bank deposits
      { id: 'tx-cash', charge: 'inv-2', date: '2026-12-12T18:00:00Z', postedDate: '2026-12-12T18:00:00Z', method: 'Cash', sourceStatus: 'Successful', cents: 6000, evidence: 'matched_recorded_cash', recordedPayment: true },
      // Cash original (+$50) + reversal (-$50) -> nets to $0, never deducted twice, cashReturnVerified stays false
      { id: 'tx-cash-orig', charge: 'inv-3', date: '2026-12-14T18:00:00Z', postedDate: '2026-12-14T18:00:00Z', method: 'Cash', sourceStatus: 'Refunded', cents: 5000, evidence: 'cash_original', cashHistory: { kind: 'original', reversalId: 'tx-cash-rev' } },
      { id: 'tx-cash-rev', charge: 'inv-3', date: '2026-12-15T18:00:00Z', postedDate: '2026-12-15T18:00:00Z', method: 'Cash', sourceStatus: 'Successful', cents: -5000, originalId: 'tx-cash-orig', evidence: 'cash_reversal', cashHistory: { kind: 'reversal', originalId: 'tx-cash-orig', cashReturnVerified: false } },
      // Unconfirmed card payment (no fundedDate, no surcharge)
      { id: 'tx-card-unfunded', charge: 'inv-4', date: '2026-12-29T18:00:00Z', postedDate: '2026-12-29T18:00:00Z', method: 'Credit Card', sourceStatus: 'Successful', cents: 10000, evidence: 'matched_successful_card' },
      // Unmatched payment (no matching invoice) -> stays visible without inventing an invoice
      { id: 'tx-unmatched', charge: 'missing-inv', date: '2026-12-22T18:00:00Z', postedDate: '2026-12-22T18:00:00Z', method: 'Check', sourceStatus: 'Successful', cents: 4500 },
    ],
  }]

  const report = buildIncomeReport(accounts, {
    tenantId: TENANT,
    period: { preset: 'this-month' },
    today: '2026-12-30',
    timeZone: 'America/Los_Angeles',
  })

  // Gross: 180 + 60 + 50 + 100 + 45 = 435; Reversals: 50; Net: 385.
  assert.equal(report.summary.grossReceiptsCents, 43500)
  assert.equal(report.summary.refundsAndReversalsCents, 5000)
  assert.equal(report.summary.netCollected.currentCents, 38500)

  // Bank funded only counts the confirmed card deposit (18000 - 540 = 17460); cash/check stays separate.
  assert.equal(report.summary.fundedToBank.cents, 17460)
  assert.equal(report.summary.fundedToBank.status, 'partial')
  assert.equal(report.summary.fundedToBank.unconfirmedCardCount, 1)
  // Cash original + recorded cash = 11000 (cash reversal is 'reversed', unmatched check is 'unmatched')
  assert.equal(report.summary.fundedToBank.recordedCashCheckCents, 11000)
  assert.equal(report.summary.unmatchedReceiptsCents, 4500)
  assert.equal(report.summary.processorFeesCents, 540)
  assert.equal(report.summary.processorFeesPartiallyUnavailable, true)

  const decFundedJan = report.transactions.find(t => t.id === 'tx-dec-jan-fund')
  assert.equal(decFundedJan.postedDate, '2026-12-30')
  assert.equal(decFundedJan.fundedDate, '2027-01-02')
  assert.equal(decFundedJan.depositStatus, 'funded')

  const cashRev = report.transactions.find(t => t.id === 'tx-cash-rev')
  assert.equal(cashRev.depositStatus, 'reversed')
  assert.equal(cashRev.cashReturnVerified, false)

  const unmatched = report.transactions.find(t => t.id === 'tx-unmatched')
  assert.equal(unmatched.depositStatus, 'unmatched')
  assert.equal(unmatched.invoiceReference, null)

  const detailCsv = exportIncomeReportCsv(report, 'detail')
  assert.match(detailCsv, /tx-dec-jan-fund/)
  assert.match(detailCsv, /tx-card-unfunded.*Unavailable/)
  assert.match(detailCsv, /tx-unmatched/)
})

test('Income API enforces read-only GET, billing.read auth, comparison/sort validation, CSV export, and SQL migration contract', async () => {
  const contract = loadContract()
  const income = loadIncome()
  const kpiCards = loadTs('lib/reporting-kpi-cards.ts')
  const loadRoute = deps => loadTs('app/api/reporting/income/route.ts', deps)

  const baseDeps = {
    '@/lib/permissions': { PERMISSIONS: { billingRead: 'billing.read', contactsRead: 'contacts.read' } },
    '@/lib/account-data-review': { accountDataReviewEnabled: () => false },
    '@/lib/reporting-contract': contract,
    '@/lib/reporting-kpi-cards': kpiCards,
    '@/lib/reporting-income': income,
  }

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
      supabaseAdmin: { rpc: async () => { throw new Error('must not query when forbidden') } },
    },
  })

  assert.equal(forbiddenRoute.POST, undefined, 'Reporting income API is read-only GET')
  const res403 = await forbiddenRoute.GET(new Request(`https://app.example/api/reporting/income?tenant=${TENANT}&format=csv`))
  assert.equal(res403.status, 403)
  assert.equal(res403.headers.get('Cache-Control'), 'private, no-store')

  const missingRpcRoute = loadRoute({
    ...baseDeps,
    '@/lib/tenant-request': {
      authorizeTenantRequest: async () => ({
        ok: true,
        tenantId: TENANT,
        context: { roleKey: 'owner', membershipId: 'm1', permissions: new Set(['billing.read', 'contacts.read']) },
      }),
    },
    '@/lib/supabase/admin': {
      supabaseAdmin: { rpc: async () => ({ data: null, error: { code: 'PGRST202', message: 'not found' } }) },
    },
  })
  const resMissing = await missingRpcRoute.GET(new Request(`https://app.example/api/reporting/income?tenant=${TENANT}`))
  assert.equal(resMissing.status, 200)
  assert.deepEqual(await resMissing.json(), { unavailable: true })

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
              students: [{ id: 's1', personId: 'p2', name: 'Lucas Morales' }],
              charges: [{ id: 'inv-1', student: 's1', description: 'Tuition', cents: 20000, credit: 0, paid: 20000, due: '2026-12-10', issuedAt: '2026-12-01T18:00:00Z', draft: false }],
              transactions: [
                { id: 'tx-1', charge: 'inv-1', date: '2026-12-15T18:00:00Z', postedDate: '2026-12-15T18:00:00Z', fundedDate: '2026-12-17T18:00:00Z', method: 'Credit Card', sourceStatus: 'Successful', cents: 20000, surchargeCents: 600 },
              ],
            }],
          },
          error: null,
        }),
        from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }) }),
      },
    },
  })

  const resBadCompare = await liveRoute.GET(new Request(`https://app.example/api/reporting/income?tenant=${TENANT}&compare=custom&compareFrom=2026-12-20&compareTo=2026-12-01`))
  assert.equal(resBadCompare.status, 400)

  const resJson = await liveRoute.GET(new Request(`https://app.example/api/reporting/income?tenant=${TENANT}&period=this-month&view=transactions`))
  assert.equal(resJson.status, 200)
  const json = await resJson.json()
  assert.equal(json.unavailable, false)
  assert.equal(json.summary.netCollected.currentCents, 20000)
  assert.equal(json.summary.fundedToBank.cents, 19400)
  assert.equal(json.kpiValues['income-slot-1'], 20000)
  assert.equal(json.kpiValues['income-slot-2'], 20000)
  assert.equal(json.kpiValues['income-slot-3'], 1)
  assert.equal(json.transactions.length, 1)

  const resCsv = await liveRoute.GET(new Request(`https://app.example/api/reporting/income?tenant=${TENANT}&period=this-month&format=csv&export=summary`))
  assert.equal(resCsv.status, 200)
  assert.match(resCsv.headers.get('Content-Type') || '', /text\/csv/)
  assert.match(await resCsv.text(), /Funded to bank/)

  const sql = read('supabase/migrations/202612300002_reporting_income_read.sql')
  assert.match(sql, /create or replace function public\.read_reporting_income/i)
  assert.match(sql, /security definer/i)
  assert.match(sql, /set search_path = ''/i)
  assert.match(sql, /revoke all on function public\.read_reporting_income\(uuid, date\) from public, anon, authenticated;/i)
  assert.match(sql, /grant execute on function public\.read_reporting_income\(uuid, date\) to service_role;/i)
  assert.match(sql, /ah\.tenant_id = p_tenant/i)
  assert.match(sql, /contact_tuition_lines/i)
  assert.match(sql, /booking_invoices/i)
  assert.match(sql, /service_orders/i)

  const viewSrc = read('components/reporting/IncomeReportView.tsx')
  assert.match(viewSrc, /initialView = 'transactions'/, 'Defaults to Payments & deposits')
  assert.match(viewSrc, /header: 'Service'/, 'Shows Service column')
  assert.match(viewSrc, /<option value="tuition">Recurring tuition<\/option>/, 'Folds Recurring tuition into Income')
  assert.match(viewSrc, /<option value="contribution">Estimated contribution<\/option>/, 'Folds Estimated contribution into Income')
  assert.match(viewSrc, /ReportKpiStrip/, 'Uses shared customizable ReportKpiStrip')
  const prefsSrc = read('lib/reporting-income-preferences.ts')
  assert.match(prefsSrc, /defaultColumns:\s*\[\s*'account',\s*'offering'/, 'Shows Service right beside Account by default')
  assert.match(viewSrc, /INCOME_DEFAULT_KPI_CARDS/, 'Uses approved Income default KPI cards')
  assert.match(viewSrc, /LoadingSkeleton/)
  assert.match(viewSrc, /RichDataTable/)
  assert.match(viewSrc, /TablePersonName/)
  assert.match(viewSrc, /ContactProfileLink/)
  assert.match(viewSrc, /SlidePanel/)
  assert.doesNotMatch(viewSrc, /setInterval/)
  assert.doesNotMatch(viewSrc, /Household/)
})

test('Income customizable KPI cards respect allocation splits, unavailable funding, and API kpiValues contract', () => {
  const {
    buildIncomeReport,
    evaluateIncomeKpiValue,
    formatServiceNameFromDescription,
    INCOME_DEFAULT_KPI_CARDS,
    INCOME_KPI_CATALOG,
  } = loadIncome()

  assert.equal(formatServiceNameFromDescription('Monthly - 30 Min Private Piano - Dec 2026'), 'Piano')
  assert.equal(formatServiceNameFromDescription('Monthly - 30 Min Private Drums - Nov 2026'), 'Drums')
  assert.equal(formatServiceNameFromDescription('Band - Monthly - Dec 2026'), 'Band')
  assert.equal(formatServiceNameFromDescription('Monthly - Tiny Keys Group Class - Dec 2026'), 'Tiny Keys')
  assert.equal(formatServiceNameFromDescription('Holiday Glee Club (Ages 7-13) - 3 Sessions - Payment'), 'Holiday Glee Club')

  assert.equal(INCOME_DEFAULT_KPI_CARDS.length, 3)
  assert.deepEqual(
    Array.from(INCOME_DEFAULT_KPI_CARDS, c => c.label),
    ['Net collected', 'Invoiced', 'Payments'],
  )
  assert.ok(INCOME_KPI_CATALOG.length >= 8)

  const report = buildIncomeReport([
    {
      tenantId: TENANT,
      accountId: 'acc-1',
      accountName: 'Elena Morales',
      holders: [{ id: 'p-1', name: 'Elena Morales', isPrimary: true }],
      students: [{ id: 's-1', name: 'Lucas Morales' }],
      charges: [
        {
          id: 'inv-split',
          student: 's-1',
          description: 'Tuition + Studio',
          cents: 30000,
          credit: 0,
          paid: 30000,
          due: '2026-12-01',
          issuedAt: '2026-12-01T18:00:00Z',
          draft: false,
          allocations: [
            { id: 'l1', category: 'tuition', offeringName: 'Piano Lessons', instructorName: 'Maya Chen', cents: 20000 },
            { id: 'l2', category: 'booking', offeringName: 'Room A', instructorName: 'Diego Ruiz', cents: 10000 },
          ],
        },
        {
          id: 'inv-cash',
          student: 's-1',
          description: 'Cash Tuition',
          cents: 15000,
          credit: 0,
          paid: 15000,
          due: '2026-12-05',
          issuedAt: '2026-12-05T18:00:00Z',
          draft: false,
          allocations: [
            { id: 'l3', category: 'tuition', offeringName: 'Piano Lessons', instructorName: 'Maya Chen', cents: 15000 },
          ],
        },
      ],
      transactions: [
        { id: 'tx-card', charge: 'inv-split', date: '2026-12-03T18:00:00Z', postedDate: '2026-12-03T18:00:00Z', fundedDate: '2026-12-05T18:00:00Z', method: 'Credit Card', sourceStatus: 'Successful', cents: 30000, surchargeCents: 900 },
        { id: 'tx-cash', charge: 'inv-cash', date: '2026-12-06T18:00:00Z', postedDate: '2026-12-06T18:00:00Z', method: 'Cash', sourceStatus: 'Successful', cents: 15000 },
      ],
    },
  ], {
    tenantId: TENANT,
    period: { preset: 'this-month' },
    today: '2026-12-30',
    timeZone: 'America/Los_Angeles',
  })

  // Defaults match summary identically
  assert.equal(evaluateIncomeKpiValue(report, INCOME_DEFAULT_KPI_CARDS[0]), 45000)
  assert.equal(evaluateIncomeKpiValue(report, INCOME_DEFAULT_KPI_CARDS[1]), 45000)
  assert.equal(evaluateIncomeKpiValue(report, INCOME_DEFAULT_KPI_CARDS[2]), 2)
  assert.equal(
    evaluateIncomeKpiValue(report, { id: 'custom-funded', metricId: 'fundedToBank', label: 'Funded to bank' }),
    29100,
  )

  // Custom filtered KPI cards use exact allocations without double counting
  assert.equal(
    evaluateIncomeKpiValue(report, { id: 'custom-tuition', metricId: 'netCollected', label: 'Tuition collected', filterKey: 'category', filterValue: 'tuition' }),
    35000,
  )
  assert.equal(
    evaluateIncomeKpiValue(report, { id: 'custom-booking', metricId: 'netCollected', label: 'Bookings collected', filterKey: 'category', filterValue: 'booking' }),
    10000,
  )
  assert.equal(
    evaluateIncomeKpiValue(report, { id: 'custom-inst', metricId: 'netCollected', label: 'Maya Chen', filterKey: 'instructor', filterValue: 'Maya Chen' }),
    35000,
  )
  assert.equal(
    evaluateIncomeKpiValue(report, { id: 'custom-cash', metricId: 'recordedCashCheck', label: 'Cash & check' }),
    15000,
  )
  assert.equal(
    evaluateIncomeKpiValue(report, { id: 'custom-fees', metricId: 'processorFees', label: 'Processing fees' }),
    900,
  )

  const routeSrc = read('app/api/reporting/income/route.ts')
  assert.match(routeSrc, /evaluateIncomeKpiValue/)
  assert.match(routeSrc, /kpiValues/)
})

