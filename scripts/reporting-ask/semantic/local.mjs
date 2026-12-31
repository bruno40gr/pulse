import { quickReport } from './quick.mjs'
import { ask } from '../pilot.mjs'


window.odeonAsk = async (question, previous, signal) => {
  const previousTool = previous?.tool
  const generate = async () => {
    const tool = quickReport(question) ?? await window.odeonIntent(question)
    if (tool === 'unavailable') throw Error('Inference unavailable')
    return JSON.stringify({ tool: tool === 'same' ? previousTool || 'collections' : tool, period: 'keep' })
  }
  const result = await ask({ question, previousTool, period: previous?.interpretedPeriod?.preset }, generate, signal)
  return Response.json(result)
}
