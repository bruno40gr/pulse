/* eslint-disable @typescript-eslint/no-require-imports -- Fictional account for the isolated SQL rehearsal. */
const { draftAgreements, prepareAssignments } = require('./synthetic-harness.cjs').createHarness()
  .load('lib/contact-agreement-drafts.ts')
const id = n => '00000000-0000-4000-8000-' + String(n).padStart(12,'0')
const tenant = id(1), account = id(2), month = '2027-01-01'
const settings = JSON.stringify({ version:1, enabledLevels:['level1'], materials:[],
  discountPolicy:{ combination:'best', order:'percentage-first' },
  discounts:[{ id:'family', name:'Additional', tuitionScope:'additional', unit:'%', amount:'10',
    match:'all', conditions:[{ id:'active', field:'status', comparison:'eq', value:'active' }] }] })
const services = [{ id:'piano', values:{ name:'Piano', formats:'["private","semi"]', durations:'30',
  scheduling:'["Recurring appointments"]', levelIds:'["level1"]', planIds:'["monthly"]',
  ownPrice:"Uses the school's pricing" } }]
const plans = [{ id:'monthly', values:{ kind:'Subscription', cadence:'Monthly', first:'Full amount',
  fee:'0', deposit:'0', basis:'Per scheduled lesson', price:'40',
  formatDurationPrices:'[{"format":"semi","minutes":30,"price":"35"}]' } }]
const rows = ['private','semi-private'].map((format,i)=>({
  account, format, student:id(i+3), enrollment:id(i+5), title:'Piano', service:'piano', plan:'monthly',
  level:'1', minutes:'30', linked:false, terms:false, series:1, scheduled:4, fullMonth:true,
  durationMismatch:false, boundaryMove:false,
}))
const snapshot = { purpose:'agreements', tenant, revision:7, month, services, plans, settings, rows, expected:2 }
const decisions = draftAgreements(snapshot).rows.map(({draft})=>({
  ...draft, continuing:true, anchor:'2026-12-01', startsOn:month, issueDate:month,
  issueEvidence:'January rule', evidence:'Fictional agreement', rateCents:draft.catalogueCents,
}))
const prepared = prepareAssignments(snapshot, account, decisions.reverse())
const setup = { services, plans, school:[{values:{timezone:'America/Los_Angeles',catalogueSettings:settings}}] }
const encoded = Buffer.from(JSON.stringify({ ...prepared, setup, rows })).toString('base64')
console.log("create temp table reviewed_batch as select convert_from(decode('" + encoded + "','base64'),'UTF8')::jsonb doc;")
