import { reportingLimit } from '@/scripts/reporting-ask/guard.mjs'
import { answerReportingQuestion, interpretReportingQuestion, type ReportingAskAnswer } from '@/lib/reporting-ask'
import { fictionalSchool } from '@/scripts/reporting-ask/school.mjs'

// Development dashboard fallback when the standalone model isn't installed.
export function demoReport(question: string, previous?: ReportingAskAnswer) {
  const limit = reportingLimit(question)
  if (limit) return { question, status: 'clarify' as const, answer: limit }
  const params = new URLSearchParams({ report: previous?.reportId ?? 'income', period: previous?.interpretedPeriod?.preset ?? 'this-month' })
  const interpreted = interpretReportingQuestion(question, params)
  return answerReportingQuestion(question, fictionalSchool(), {
    tenantId: 'demo', today: '2027-01-12', timeZone: 'America/Los_Angeles', interpreted,
  })
}
