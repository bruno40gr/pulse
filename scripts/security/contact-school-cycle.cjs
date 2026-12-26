/* eslint-disable @typescript-eslint/no-require-imports -- Offline JSON snapshot. No credentials. */
const harness = require('./synthetic-harness.cjs').createHarness()
const { auditAgreements } = harness.load('lib/contact-agreement-audit.ts')
const { schoolCycle, schoolTerms } = harness.load('lib/contact-school-cycle.ts')
const { draftAgreements, reviewInitialPeriods } = harness.load('lib/contact-agreement-drafts.ts')
const input = JSON.parse(require('node:fs').readFileSync(0,'utf8'))
if (process.argv.includes('--review-periods')) {
  console.log(JSON.stringify(reviewInitialPeriods(input.snapshot, input.decisions), null, 2))
} else {
  const calculate = process.argv.includes('--drafts') ? draftAgreements :
    process.argv.includes('--agreements') ? auditAgreements : process.argv.includes('--terms') ? schoolTerms : schoolCycle
  const result = calculate(input)
  console.log(JSON.stringify(process.argv.includes('--details') ? result : result.summary, null, 2))
}
