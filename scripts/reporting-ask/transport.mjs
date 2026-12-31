export function transport(question, previous, signal) {
  if (window.odeonAsk) return window.odeonAsk(question, previous, signal)
  return fetch('/api/reporting/ask', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ question, previousTool: previous?.tool, period: previous?.interpretedPeriod?.preset }),
    signal,
  })
}
