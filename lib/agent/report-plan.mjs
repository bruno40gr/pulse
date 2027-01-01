import { structuredCompletion } from './openai-server.mjs'
import { prompt, periods, tools } from './report-model.mjs'

// Only aggregate reporting vocabulary may leave the server. Reject the whole
// request if it includes unknown words rather than silently losing a qualifier.
const vocabulary = new Set((
  'how what which did do does are is was were can could would we our us i you the a an in of to for on from ' +
  'at by about out and it that this those them they there with as give me show tell please check see get ' +
  'much many more less any still money cash payments payment paid pay paying received receive take took ' +
  'bring brought come came go went earn earned made make total totals net gross collect collected income ' +
  'revenue sales receipts bank deposits card cards declined bounced rejected failed outstanding owed owe ' +
  'unpaid behind late overdue due past balances bills invoices families accounts pending open currently ' +
  'credits unused lessons makeups makeup remaining left students active enrolled enrollment new starts ' +
  'withdrawals returns pauses tuition fees recurring monthly revenue hours worked taught teachers staff ' +
  'teaching instructor instructors service services method methods compare compared against difference ' +
  'change changes changed explain why drove down up higher lower break split same again instead other ' +
  'now today current work previous prior last this month quarter year date ytd days 30 during over looking ' +
  'at period numbers figures look like overall far so school academy across just only all'
).split(' '))

const windows = new Map()
function reserve(member) {
  const now = Date.now()
  for (const [id, entry] of windows) if (entry.until <= now) windows.delete(id)
  if (!windows.has(member)) {
    if (windows.size >= 1000) return false
    windows.set(member, { until: now + 60000, count: 0 })
  }
  return ++windows.get(member).count <= 10
}

function previousTool(params) {
  switch (params.get('report')) {
    case 'payments': return params.get('show') === 'failed' ? 'failed' : 'overdue'
    case 'income': {
      const view = params.get('view')
      if (view === 'instructor') return 'teacher'
      return view === 'method' || view === 'service' ? view : 'collections'
    }
    case 'makeups': return 'makeups'
    case 'payroll': return 'hours'
    case 'tuition': return 'tuition'
    default: return null
  }
}

// The model selects a report. Only the server maps that selection to a query.
export async function planReport(question, params, member, signal) {
  const words = question.toLowerCase().replace(/[?.,!]/g, ' ').trim().split(/\s+/)
  if (words.length < 2 || !words.every(word => vocabulary.has(word))) return null
  if (!reserve(member)) return null
  const period = periods.includes(params.get('period')) ? params.get('period') : 'keep'
  try {
    const input = prompt(words.join(' '), previousTool(params), period)
    const result = JSON.parse(await structuredCompletion(input, signal))
    if (!result || Object.keys(result).length !== 2 || typeof result.tool !== 'string' ||
        !Object.hasOwn(tools, result.tool) || !tools[result.tool] || !periods.includes(result.period)) return null
    const view = result.tool === 'teacher' ? 'instructor' : ['method', 'service'].includes(result.tool) ? result.tool : null
    return { query: tools[result.tool], period: result.period, view }
  } catch {
    return null
  }
}
