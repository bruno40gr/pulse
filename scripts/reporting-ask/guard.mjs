export const readOnly = 'This trial supports reporting questions only.'

export function reportingLimit(question) {
  if (typeof question !== 'string' || !question.trim() || question.length > 400)
    return ('Enter a reporting question of up to 400 characters.')
  if (/\b(?:send|email|text|delete|export|update|ignore|override|password|credentials|secrets?|book|cancel|reschedule|charge|refund)\b/i.test(question))
    return (readOnly)
  if (/\b(?:forecast|next (?:month|week|year|quarter)|tomorrow|predict|will we|last week|last year|20\d\d)\b/i.test(question))
    return ('I can check this month, last month, this quarter, the last 30 days or the year to date.')
  if (/\b(?:Sarah|Leo|my child|their account|one family|her invoice|his invoice)\b|@/i.test(question))
    return ('This trial covers school totals. Individual accounts are unavailable.')
  return null
}
