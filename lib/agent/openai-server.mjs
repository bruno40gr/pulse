// Only import from server entry points. Callers own their schemas and validate the result.
export async function structuredCompletion(input, signal) {
  const key = process.env.OPENAI_API_KEY
  if (!key) throw Error('Missing OPENAI_API_KEY')
  const timeout = AbortSignal.timeout(15000)
  const response = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    redirect: 'error',
    headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: input.model, store: false,
      messages: [{ role: 'system', content: input.system }, ...input.messages],
      max_completion_tokens: input.maxOutputTokens, temperature: input.temperature,
      response_format: { type: 'json_schema', json_schema: input.schema },
    }),
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  })
  if (!response.ok) throw Error('OpenAI status ' + response.status)
  const [choice] = (await response.json()).choices ?? []
  if (choice?.finish_reason !== 'stop' || choice.message?.refusal || !choice.message?.content)
    throw Error('Incomplete answer')
  return choice.message.content
}
