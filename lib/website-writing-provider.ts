/**
 * One writing service, two providers.
 *
 * The polish route was written against one vendor; a school that already pays for a key
 * elsewhere should not have to buy a second one. Anthropic wins when both keys exist,
 * because that is the path this has been rehearsed on.
 */
export type PolishProvider = 'anthropic' | 'openai'

export function polishProvider(env: Record<string, string | undefined>): PolishProvider | null {
  if (env.ANTHROPIC_API_KEY) return 'anthropic'
  if (env.OPENAI_API_KEY) return 'openai'
  return null
}

/** Cheap, adequate for rewriting a paragraph, and the model the route has always used. */
export const OPENAI_POLISH_MODEL = 'gpt-4o-mini'

/** The request body only; the system prompt is the route's, so both providers see one. */
export function openAiPolishRequest({ system, user, maxTokens }: { system: string; user: string; maxTokens: number }) {
  return {
    url: 'https://api.openai.com/v1/chat/completions',
    body: JSON.stringify({
      model: OPENAI_POLISH_MODEL,
      max_tokens: maxTokens,
      // The route parses a JSON object out of the reply, whichever provider produced it.
      response_format: { type: 'json_object' },
      messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
    }),
  }
}

/** The reply is the same shape the route already validates: one `text` string. */
export function openAiPolishText(payload: unknown): string | null {
  const content = (payload as { choices?: { message?: { content?: unknown } }[] } | null)?.choices?.[0]?.message?.content
  if (typeof content !== 'string' || !content.trim()) return null
  try {
    const parsed = JSON.parse(content) as { text?: unknown }
    return typeof parsed?.text === 'string' && parsed.text.trim() ? parsed.text : null
  } catch { return null }
}
