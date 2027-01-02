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
  // Exercise the actual OpenAI loop in the existing SHA-scoped build check.
  // Four turns, at most twelve completions. No app route or persistent data.
  const calendar = [1, 1, 2].map((teacher, index) => ({
    id: String(index), kind: 'lesson', date: '2027-01-02', status: 'Scheduled',
    teacherId: String(teacher), teacherName: 'Instructor ' + teacher,
    start: '10:00', end: teacher === 1 ? '10:30' : '11:30',
    program: 'Piano', serviceType: 'private',
  }))
  let prior
  const checks = [
    ['Who is the busiest teacher', 'Instructor 1 · 2 lessons'],
    ['Uh?', 'Instructor 1 · 2 lessons'],
    ['Who is our busiest teacher meaning who has more lessons', 'Instructor 1 · 2 lessons'],
    ['Who has the most teaching time this week?', 'Instructor 2 · 1h 30m'],
  ]
  for (const [index, [question, expected]] of checks.entries()) {
    const result = await reason({
      question, prior, calendar, today: '2027-01-01', member: 'build',
      policy: { commitments_reviewed_from: '2026-12-01', commitments_reviewed_through: '2027-02-01' },
    })
    if (!shouldAnalyzeLessons(question, prior) || result.status !== 'answered' ||
        (index === 1 && !result.answer.includes('Each lesson counts once')) ||
        !result.answer.startsWith(expected) || !result.analysis?.some(q =>
          q.group === 'teacher' && q.from === '2026-12-28' && q.through === '2027-01-03'))
      throw Error('Lesson analysis verification failed at turn ' + (index + 1) + ' (' + result.status + ')')
    prior = result.analysis
  }
  console.log('Odeon lesson analysis verified for all four questions')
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
