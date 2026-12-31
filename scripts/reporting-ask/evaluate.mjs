import { cases, regression, holdout } from './cases.mjs'
import { ask } from './pilot.mjs'
import { assets, prepare } from './semantic/assets.mjs'
import { classify } from './semantic/encoder.mjs'
const { encode, index } = await prepare(await assets())
async function model(input) {
  const { question, previousTool } = JSON.parse(input.messages[0].content)
  const tool = await classify(encode, index, question)
  return JSON.stringify({ tool: tool === 'same' ? previousTool : tool, period: 'keep' })
}
let hits = 0
for (const [question, previousTool, period, expected, date] of cases) {
  const start = Date.now()
  let raw
  const r = await ask({ question, previousTool, period }, async (...args) => {
    raw = await model(...args)
    return raw
  }, AbortSignal.timeout(60000))
  const pass = expected === 'refuse' ? r.answer.includes('reporting questions only')
    : expected === 'clarify' ? r.status === 'clarify'
    : r.tool === expected && r.interpretedPeriod?.preset === date
  if (pass) hits++
  console.log(pass ? 'pass' : 'miss', question, raw, r.interpretedPeriod?.preset, Date.now() - start)
}
console.log(hits, '/', cases.length)
if (hits !== cases.length) process.exitCode = 1

for (const [label, questions] of [['Regression', regression], ['Holdout', holdout]]) {
  let freshHits = 0
  for (const [question, expected] of questions) {
    const result = await ask({question, previousTool: 'change', period: 'last-month'}, model)
    const actual = result.tool || result.status
    if (actual === expected) freshHits++
    else console.log(label + ' miss', question, expected, actual)
  }
  console.log(label, freshHits, '/', questions.length)
}
