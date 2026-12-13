/**
 * One writing service, two providers.
 *
 * The polish route was written against one vendor; a school that already pays for a key
 * elsewhere should not have to buy a second one. OpenAI is preferred when both keys exist
 * because it is the path covered by the test suite; Anthropic is the fallback and the only
 * option when it is the only key configured.
 */
export type PolishProvider = 'anthropic' | 'openai'

export function polishProvider(env: Record<string, string | undefined>): PolishProvider | null {
  if (env.OPENAI_API_KEY) return 'openai'
  if (env.ANTHROPIC_API_KEY) return 'anthropic'
  return null
}

/** Every configured provider, in the order the route should try them. */
export function polishProviders(env: Record<string, string | undefined>): PolishProvider[] {
  return (['openai', 'anthropic'] as const).filter(provider => provider === 'openai' ? !!env.OPENAI_API_KEY : !!env.ANTHROPIC_API_KEY)
}

/** Cheap, adequate for rewriting a paragraph, and the model the route has always used. */
export const OPENAI_POLISH_MODEL = 'gpt-4o-mini'

/** Used only when no OpenAI key exists. Claude 3.5 Haiku was retired on 19 February 2026;
 * Anthropic names claude-haiku-4-5-20251001 as its replacement, so that is the supported id. */
export const ANTHROPIC_POLISH_MODEL = 'claude-haiku-4-5-20251001'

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

/** A photo the writer already uploaded, already fetched and encoded for a vision request. */
export type SuggestionImage = { mime: 'image/jpeg' | 'image/png' | 'image/webp'; base64: string }

/**
 * OpenAI takes text and image in one user message, with the image as a data URL.
 * The data URL keeps a private, authenticated Cloudinary asset off any public host:
 * only this request ever sees the bytes.
 */
export function openAiSuggestionRequest({ system, user, image, maxTokens }: { system: string; user: string; image?: SuggestionImage | null; maxTokens: number }) {
  const content = image
    ? [{ type: 'text', text: user }, { type: 'image_url', image_url: { url: `data:${image.mime};base64,${image.base64}` } }]
    : user
  return {
    url: 'https://api.openai.com/v1/chat/completions',
    body: JSON.stringify({
      model: OPENAI_POLISH_MODEL,
      max_tokens: maxTokens,
      response_format: { type: 'json_object' },
      messages: [{ role: 'system', content: system }, { role: 'user', content }],
    }),
  }
}

/** Anthropic takes the image as its own content block, ahead of the instruction. */
export function anthropicSuggestionContent({ user, image }: { user: string; image?: SuggestionImage | null }) {
  if (!image) return [{ type: 'text' as const, text: user }]
  return [
    { type: 'image' as const, source: { type: 'base64' as const, media_type: image.mime, data: image.base64 } },
    { type: 'text' as const, text: user },
  ]
}
