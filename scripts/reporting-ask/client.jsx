import React from 'react'
import { createRoot } from 'react-dom/client'
import { AskReportingDrawer } from '../../components/reporting/AskReportingDrawer'
import { interactionVariables } from '../../lib/interaction-theme'

for (const [key, value] of Object.entries(interactionVariables)) document.documentElement.style.setProperty(key, value)
function transport(question, previous, signal) {
  if (window.odeonAsk) return window.odeonAsk(question, previous, signal)
  return fetch('/api/reporting/ask', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ question, previousTool: previous?.tool, period: previous?.interpretedPeriod?.preset }),
    signal,
  })
}

createRoot(document.getElementById('app')).render(
  <AskReportingDrawer report="income" params={new URLSearchParams('period=this-month')} transport={transport} />,
)
