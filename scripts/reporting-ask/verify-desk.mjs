// Opt-in verification for a single approved production revision. No database access.
// Only fixed generic prompts, no conversation logs, customer data or free-form output.
import { deskPlan } from '../../lib/agent/desk-plan.mjs'
import { cases } from './desk-cases.mjs'

const env = process.env
if (env.VERCEL_ENV === 'production' && env.ODEON_AGENT_DESK === '1' &&
    env.VERCEL_GIT_COMMIT_SHA && env.VERCEL_GIT_COMMIT_SHA === env.ODEON_DESK_CHECK_SHA) {
  if (cases.length !== 25) throw Error('Unexpected model test count')
  const results = []
  for (let start = 0; start < cases.length; start += 5) {
    const batch = await Promise.all(cases.slice(start,start+5).map(async ([q],offset) => {
      const plan = await deskPlan(q,cases[start+offset-1]?.[1],'build')
      return plan?.via === 'model' ? plan.tool : 'unavailable'
    }))
    results.push(...batch)
    if (batch.every(tool => tool === 'unavailable')) break
  }
  console.log('Odeon desk classifications ' + results.join(','))
}
