// Opt-in verification for a single approved production revision. No database access.
// Only fixed generic prompts, no conversation logs, customer data or free-form output.
import { reason } from '../../lib/agent/reasoning.mjs'
import { deskPlan, shouldAnalyzeLessons } from '../../lib/agent/desk-plan.mjs'
import { cases } from './desk-cases.mjs'

const env = process.env
if (
  env.VERCEL_ENV === 'production' &&
  env.ODEON_AGENT_DESK === '1' &&
  env.VERCEL_GIT_COMMIT_SHA &&
  env.VERCEL_GIT_COMMIT_SHA === env.ODEON_DESK_CHECK_SHA
) {
  // The opt-in check runs the deployed planner and validates every displayed
  // block, including follow-ups. Never print prompts, model text or records.
  const calendar = [1, 1, 2, 3].map((teacher, index) => ({
    id: String(index),
    kind: 'lesson',
    date: '2027-01-02',
    status: 'Scheduled',
    teacherId: String(teacher),
    teacherName: 'Instructor ' + teacher,
    start: '10:00',
    end: teacher === 2 ? '11:30' : '10:30',
    program: 'Piano',
    serviceType: 'private',
  }))
  const checks = [
    ['Who is the busiest teacher', 'lessons'],
    ['Uh?', 'lessons'],
    ['Who is our busiest teacher meaning who has more lessons', 'lessons'],
    ['thats not an answer. this should be scannable.', 'lessons'],
    ['the most classes per week', 'lessons'],
    ['Show everyone in a table', 'list'],
    ['Who has the most teaching time this week?', 'minutes'],
  ]
  let prior
  const history = []
  for (const [index, [question, expected]] of checks.entries()) {
    const result = await reason({
      question,
      prior,
      history,
      calendar,
      today: '2027-01-01',
      member: 'build',
      policy: { commitments_reviewed_from: '2026-12-01', commitments_reviewed_through: '2027-02-01' },
    })
    const block = result.blocks?.[0]
    const query = result.analysis?.[0]?.at(-1)?.args
    const time = expected === 'minutes'
    if (
      !shouldAnalyzeLessons(question, prior) ||
      result.status !== 'answered' ||
      result.blocks?.length !== 1 ||
      query?.group !== 'teacher' ||
      query.from !== '2026-12-28' ||
      query.through !== '2027-01-03' ||
      query.metric !== (time ? 'minutes' : 'lessons') ||
      query.status !== 'scheduled' ||
      (index === 1 && !result.answer.includes('Each lesson counts once')) ||
      (expected === 'list'
        ? block.items.map((r) => r.value).join() !== '2,1,1'
        : block.items.length ||
          block.subject !== (time ? 'Instructor 2' : 'Instructor 1') ||
          block.summary !== (time ? '1h 30m' : '2') ||
          result.answer.length > 200 ||
          result.answer.split(block.subject).length !== 2)
    )
      throw Error(
        'Agent conversation verification failed at turn ' + (index + 1) + ' (' + result.status + ')',
      )
    history.push(question)
    prior = result.analysis
  }
  console.log('Odeon verified seven complete conversation turns')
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
