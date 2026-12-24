/* eslint-disable @typescript-eslint/no-require-imports -- Offline JSON snapshot. No credentials. */
const { schoolCycle } = require('./synthetic-harness.cjs').createHarness().load('lib/contact-school-cycle.ts')
const result = schoolCycle(JSON.parse(require('node:fs').readFileSync(0,'utf8')))
console.log(JSON.stringify(process.argv.includes('--details') ? result : result.summary, null, 2))
