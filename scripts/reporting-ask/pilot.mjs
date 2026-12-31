import { readOnly, reportingLimit } from './guard.mjs'
import { answerReportingQuestion, interpretReportingQuestion } from './dist/reports.mjs'
import { tools, periods, prompt } from './model.mjs'
import { fictionalSchool } from './school.mjs'

const today = '2027-01-12'
const options = { tenantId: 'demo', today, timeZone: 'America/Los_Angeles' }
const allowedTool = tool => typeof tool === 'string' && Object.hasOwn(tools, tool) && tools[tool] !== null
const clarify = answer => ({ status: 'clarify', answer })

export async function ask({ question, previousTool, period }, generate, signal) {
  const limit = reportingLimit(question)
  if (limit) return clarify(limit)
  if (!allowedTool(previousTool)) previousTool = 'collections'
  if (!periods.includes(period) || period === 'keep') period = 'this-month'
  const input = prompt(question, previousTool, period)
  let plan
  try {
    plan = JSON.parse(await generate(input, signal))
  } catch {
    return clarify('I couldn’t read the model response. Try again.')
  }
  if (plan?.tool === 'refuse') return clarify(readOnly)
  if (!allowedTool(plan?.tool) || !periods.includes(plan.period) || Object.keys(plan).length !== 2)
    return clarify('Which report would you like to check?')
  // A receipt total can sound like enrollment intake to a sentence model.
  if (plan.tool === 'enrollment' && /\b(?:take|took|bring|brought) in\b/i.test(question) &&
      !/\b(?:students?|kids|enroll\w*|join\w*|signups?|withdraw\w*|tuition|rates?)\b/i.test(question)) {
    plan.tool = 'collections'
  }
  // Explicit periods recognized by the report engine take precedence over a model guess.
  const dates = interpretReportingQuestion('Income ' + question)
  const explicit = dates.kind === 'resolved' && (dates.period.preset !== 'last-30-days' || /last 30 days/i.test(question))
  const selected = explicit ? dates.period.preset : plan.period === 'keep' ? period : plan.period
  const query = tools[plan.tool]
  const interpreted = interpretReportingQuestion(query)
  if (interpreted.kind !== 'resolved') return clarify('Which report would you like to check?')
  interpreted.period = { preset: selected }
  if (['method', 'teacher', 'service'].includes(plan.tool))
    interpreted.filters.view = plan.tool === 'teacher' ? 'instructor' : plan.tool
  const answer = answerReportingQuestion(query, fictionalSchool(), { ...options, interpreted })
  return { ...answer, question, tool: plan.tool }
}
