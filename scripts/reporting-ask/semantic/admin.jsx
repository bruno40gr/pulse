import { createRoot } from 'react-dom/client'
import { Agent } from '../../../components/agent/Agent'
import { interactionVariables } from '../../../lib/interaction-theme'
import { transport } from '../transport.mjs'

for (const [key, value] of Object.entries(interactionVariables)) document.documentElement.style.setProperty(key, value)
window.odeonAdminReport = async (question, previous) => {
  const response = await transport(question, previous, AbortSignal.timeout(45000))
  const data = await response.json()
  return response.ok ? data : { answer: data.error || 'Report unavailable.' }
}
createRoot(document.querySelector('main')).render(<Agent standalone />)
