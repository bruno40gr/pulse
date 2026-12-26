/* eslint-disable @typescript-eslint/no-require-imports -- Offline JSON snapshot. No credentials. */
const harness = require('./synthetic-harness.cjs').createHarness()
const { auditAgreements, scheduleGaps } = harness.load('lib/contact-agreement-audit.ts')
const { schoolCycle, schoolTerms } = harness.load('lib/contact-school-cycle.ts')
const { draftAgreements, prepareAssignments, prepareScheduledAssignments, reviewInitialPeriods, reviewScheduledPeriods } = harness.load('lib/contact-agreement-drafts.ts')
const { reviewMonthlyBatch } = harness.load('lib/contact-agreement-batch.ts')
const { rehearseMonth } = harness.load('lib/contact-month-rehearsal.ts')
const input = JSON.parse(require('node:fs').readFileSync(0,'utf8'))
const commands = {
  '--monthly-batch': data => reviewMonthlyBatch(data.snapshot, data.review),
  '--schedule-scenario': snapshot => rehearseMonth(snapshot, 'schedule-scenario'),
  '--rehearse': rehearseMonth,
  '--drafts': draftAgreements,
  '--schedule-gaps': scheduleGaps,
  '--agreements': auditAgreements,
  '--terms': schoolTerms,
  '--assignments': data => data.schedules === undefined
    ? prepareAssignments(data.snapshot, data.account, data.decisions)
    : prepareScheduledAssignments(data.account, data.snapshot, data.decisions, data.schedules),
  '--scheduled-periods': data => reviewScheduledPeriods(data.snapshot, data.decisions, data.schedules),
  '--review-periods': data => reviewInitialPeriods(data.snapshot, data.decisions),
}
const args = process.argv.slice(2).filter(arg => arg !== '--details')
if (args.length > 1 || (args.length && !Object.hasOwn(commands, args[0]))) throw Error('Choose one school cycle command')
const result = (commands[args[0]] ?? schoolCycle)(input)
console.log(JSON.stringify(process.argv.includes('--details') || Array.isArray(result) ? result : result.summary, null, 2))
