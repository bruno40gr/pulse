// Exact, unambiguous totals can run while the offline language worker starts.
export function quickReport(question) {
  const text = question.trim().toLowerCase().replace(/[?.!]+$/, '').replace(/\s+/g, ' ')
  const base = text.replace(/ (?:for |in )?(?:this month|last month|this quarter|the last 30 days|last 30 days|year to date)$/, '')
  if (/^(?:how much did we (?:collect|take in|bring in)|(?:show |what was |what is )?(?:our )?(?:net collections|total receipts|total revenue))$/.test(base))
    return 'collections'
  return null
}
