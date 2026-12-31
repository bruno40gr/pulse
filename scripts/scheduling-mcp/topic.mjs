// Keep personal questions out of the aggregate report selector.
export function topic(question, scheduling) {
  if (/\b(?:split|break|group).*\bhow they paid\b/i.test(question)) return 'report'
  const personal = /\b(sarah|leo|family|their|my child|student[’']s|he|she|her|his|they|them)\b/i.test(question)
  if (personal && /\b(owed?|owes|balance|bill|invoice|paying|paid|tuition|overdue|payments?|revenue|pay next|pay each|pay this|pay every|credits? left)\b/i.test(question))
    return 'individual'
  if (personal || /\b(move|reschedule|piano|alex|friday|thursday|wednesday|tuesday|schedule|confirm|go ahead|draft|book it)\b|\d:\d/i.test(question))
    return 'schedule'
  if (/\b(income|revenue|collections?|collected|collect|overdue|tuition|enrollment|teaching hours|unused makeup credits|payments?|makeups owed|last month|this month|this quarter|money|earn|earned|sales)\b/i.test(question))
    return 'report'
  return scheduling ? 'schedule' : 'report'
}
