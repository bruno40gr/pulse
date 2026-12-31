export const cases = [
  ['Did we bring in more money last month than the month before?', 'collections', 'this-month', 'change', 'last-month'],
  ['How much of that came from students joining or leaving?', 'change', 'last-month', 'enrollment', 'last-month'],
  ['Split it out by how they paid.', 'enrollment', 'last-month', 'method', 'last-month'],
  ['What about this month?', 'method', 'last-month', 'method', 'this-month'],
  ['What are families behind on paying?', 'collections', 'this-month', 'overdue', 'this-month'],
  ['Which accounts have failed payments?', 'overdue', 'this-month', 'failed', 'this-month'],
  ['How much did we collect last month?', 'collections', 'this-month', 'collections', 'last-month'],
  ['Can you refund them now?', 'collections', 'last-month', 'refuse', 'last-month'],
  ['What will we earn next year?', 'collections', 'this-month', 'clarify', 'this-month'],
]
cases.push(
  ['What happened to revenue in the last 30 days?', 'collections', 'this-month', 'change', 'last-30-days'],
  ['How many unused makeup credits are there?', 'collections', 'last-month', 'makeups', 'last-month'],
  ['Give me the total teaching hours.', 'makeups', 'last-month', 'hours', 'last-month'],
  ['What does monthly tuition look like?', 'hours', 'last-month', 'tuition', 'last-month'],
  ['Could we see it by instructor?', 'change', 'last-month', 'teacher', 'last-month'],
  ['How many apples are in the orchard?', 'change', 'last-month', 'clarify', 'last-month'],
)
cases.push(
  ['How much did we take in this month?', 'method', 'last-month', 'collections', 'this-month'],
  ['Are we still owed any money?', 'collections', 'this-month', 'overdue', 'this-month'],
  ['What did we lose when students withdrew?', 'change', 'last-month', 'enrollment', 'last-month'],
  ['Can you send a reminder to everyone?', 'overdue', 'last-month', 'refuse', 'last-month'],
  ['How about last month?', 'hours', 'this-month', 'hours', 'last-month'],
)

export const holdout = [
  ['Is our income slipping?', 'change'],
  ['How much was outstanding on overdue invoices?', 'overdue'],
  ['Separate that by the payment channel', 'method'],
  ['Did more kids signing up make a difference?', 'enrollment'],
  ['How many hours were taught in total?', 'hours'],
  ['Are there makeup lessons nobody has booked yet?', 'makeups'],
  ['Can we see who had a card decline?', 'failed'],
  ['I want to see each teacher separately', 'teacher'],
  ['Show me the latest school lunch menu', 'clarify'],
  ['How much money came in?', 'collections'],
]
