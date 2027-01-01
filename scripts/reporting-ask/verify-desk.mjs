// Opt-in verification for a single approved production revision. No database access.
// Only fixed generic prompts, no conversation logs, customer data or free-form output.
import { deskPlan } from '../../lib/agent/desk-plan.mjs'
import { cases } from './desk-cases.mjs'

const env = process.env
if (
  env.VERCEL_ENV === 'production' &&
  env.ODEON_AGENT_DESK === '1' &&
  env.VERCEL_GIT_COMMIT_SHA &&
  env.VERCEL_GIT_COMMIT_SHA === env.ODEON_DESK_CHECK_SHA
) {
  if (cases.length !== 25) throw Error('Unexpected model test count')
  // Keep each conversation sequential. Never feed the expected labels to the model.
  const results = Array(cases.length).fill('unavailable')
  const conversations = [
    [0, 1, 2, 3, 4],
    [5],
    [6],
    [7],
    [8],
    [9],
    [10],
    [11],
    [12, 13, 14],
    [15, 16],
    [17, 18],
    [19],
    [20],
    [21],
    [22],
    [23],
    [24],
  ]
  for (let start = 0; start < conversations.length; start += 5) {
    await Promise.all(
      conversations.slice(start, start + 5).map(async (turns) => {
        let previous = null
        for (const index of turns) {
          const plan = await deskPlan(cases[index][0], previous, 'build')
          if (!plan || plan.via === 'blocked') break
          results[index] = plan.via === 'model' ? plan.tool : 'local-' + plan.tool
          previous = plan.tool
        }
      }),
    )
    if (results.every((tool) => tool === 'unavailable')) break
  }
  console.log('Odeon desk classifications ' + results.join(','))
}
