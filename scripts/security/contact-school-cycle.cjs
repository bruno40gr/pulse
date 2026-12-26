/* eslint-disable @typescript-eslint/no-require-imports -- Offline JSON snapshot. No credentials. */
const harness = require('./synthetic-harness.cjs').createHarness()
const { auditAgreements } = harness.load('lib/contact-agreement-audit.ts')
const { schoolCycle, schoolTerms } = harness.load('lib/contact-school-cycle.ts')
const calculate = process.argv.includes('--agreements') ? auditAgreements : process.argv.includes('--terms') ? schoolTerms : schoolCycle
const result = calculate(JSON.parse(require('node:fs').readFileSync(0,'utf8')))
console.log(JSON.stringify(process.argv.includes('--details') ? result : result.summary, null, 2))
