import { transport } from './transport.mjs'
import React from 'react'
import { createRoot } from 'react-dom/client'
import { AskReportingDrawer } from '../../components/reporting/AskReportingDrawer'
import { interactionVariables } from '../../lib/interaction-theme'

for (const [key, value] of Object.entries(interactionVariables)) document.documentElement.style.setProperty(key, value)
createRoot(document.getElementById('app')).render(
  <AskReportingDrawer report="income" params={new URLSearchParams('period=this-month')} transport={transport} />,
)
