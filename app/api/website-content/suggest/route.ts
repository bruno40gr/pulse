import Anthropic from '@anthropic-ai/sdk'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { contentAssetId } from '@/lib/website-content'
import { contentAccess, contentJson, limitedBody } from '@/lib/website-content-server'
import { downloadContentImage } from '@/lib/cloudinary-content'
import { anthropicSuggestionContent, openAiPolishText, openAiSuggestionRequest, polishProvider, type SuggestionImage } from '@/lib/website-writing-provider'
import { isSuggestionField, suggestionLimits, suggestionSystemPrompt, suggestionText, suggestionUserText, type SuggestionField } from '@/lib/website-content-suggestion'
import { prepareVisionImage, type VisionImage } from '@/lib/vision-image'

// Per-process backstop only; not a distributed spending quota.
const attempts = new Map<string, number>()
const VISION_TYPES = ['image/jpeg', 'image/png', 'image/webp']
const MAX_PHOTO_BYTES = 8 * 1024 * 1024

/**
 * Reads an uploaded photo from our own authenticated store for the model to see, rather
 * than making a private asset publicly reachable. Returns a ready, small payload or the
 * message to send back.
 */
async function readPhoto(tenantId: string, assetId: string): Promise<{ image: SuggestionImage } | { error: string; status: number }> {
  const { data: row, error } = await supabaseAdmin.from('website_content_assets').select('cloudinary_asset_id, content_type, source_photo_crop_id').eq('tenant_id', tenantId).eq('id', assetId).maybeSingle()
  if (error || !row) return { error: 'Image not found.', status: 404 }
  if (row.source_photo_crop_id) return { error: 'Describe student photo artwork manually.', status: 400 }
  if (!VISION_TYPES.includes(row.content_type)) return { error: 'Use a JPG, PNG or WebP photo so AI can read it.', status: 415 }
  try {
    const file = await downloadContentImage(row.cloudinary_asset_id)
    const original = new Uint8Array(await new Response(file.body).arrayBuffer())
    if (original.byteLength > MAX_PHOTO_BYTES) return { error: 'That photo is too large for AI to read. Try a smaller one.', status: 413 }
    const prepared = await prepareVisionImage(original, row.content_type as VisionImage['mime'])
    return { image: { mime: prepared.mime, base64: prepared.bytes.toString('base64') } }
  } catch {
    return { error: 'That photo could not be read. Try again, or write the description yourself.', status: 503 }
  }
}

function answer(raw: string, field: SuggestionField) {
  const text = suggestionText(raw, field)
  if (!text) return contentJson({ error: 'AI couldn’t suggest anything usable this time. Nothing has changed. Try again, or write it yourself.' }, 503)
  return contentJson({ text })
}

/**
 * Fills a field the writer has not written themselves: a headline, a short introduction,
 * or the description a screen reader reads in place of the photo.
 */
export async function POST(request: Request) {
  const access = await contentAccess(request, true)
  if (!access.ok) return contentJson({ error: access.error }, access.status)
  let field: SuggestionField
  let asset: string | null = null
  let supplied: { title?: string; summary?: string; body?: string }
  try {
    const input = JSON.parse((await limitedBody(request, 60000)).toString())
    if (!input || !isSuggestionField(input.field)) throw new Error('Choose which part to suggest.')
    field = input.field
    for (const key of ['title', 'summary', 'body'] as const) {
      if (input[key] !== undefined && typeof input[key] !== 'string') throw new Error('We couldn’t read that content. Please try again.')
    }
    supplied = { title: input.title, summary: input.summary, body: input.body }
    if (input.asset !== undefined && input.asset !== null && input.asset !== '') {
      asset = contentAssetId(String(input.asset), access.tenantId)
      if (!asset) throw new Error('Choose a photo you have uploaded here.')
    }
    if (field === 'imageAlt' && !asset) throw new Error('Upload a photo before asking for a description.')
  } catch (error) {
    return contentJson({ error: error instanceof Error && !(error instanceof SyntaxError) ? error.message : 'We couldn’t read that request. Please try again.' }, 400)
  }

  const provider = polishProvider(process.env)
  if (!provider) return contentJson({ error: 'AI isn’t set up yet. Ask your technical administrator to connect the AI writing service (OpenAI or Anthropic). You can still write this yourself.' }, 503)
  const { data: settings, error } = await supabaseAdmin.from('tenant_settings').select('brand_voice, brand_markdown, brand_source, brand_writing_examples').eq('tenant_id', access.tenantId).maybeSingle()
  if (error) return contentJson({ error: 'We couldn’t load your academy’s writing style. Try again shortly. Nothing has changed.' }, 503)
  // Style guidance only: a school with no saved voice can still get a plain description.
  const voice = [settings?.brand_voice, settings?.brand_writing_examples, settings?.brand_source ? null : settings?.brand_markdown].filter(value => typeof value === 'string' && value.trim()).join('\n\n').slice(0, 30000)

  const now = Date.now()
  for (const [key, time] of attempts) if (now - time >= 60000) attempts.delete(key)
  const rateKey = `${access.tenantId}:${access.context.membershipId}:${field}`
  if (attempts.has(rateKey)) return contentJson({ error: 'Please wait a minute before asking for another suggestion here.' }, 429)
  attempts.set(rateKey, now)

  let image: SuggestionImage | null = null
  if (asset) {
    const photo = await readPhoto(access.tenantId, asset)
    if ('error' in photo) return contentJson({ error: photo.error }, photo.status)
    image = photo.image
  }

  const system = suggestionSystemPrompt(field, voice)
  const user = suggestionUserText({ ...supplied, field, photo: !!image })
  try {
    const maxTokens = suggestionLimits[field].maxTokens
    if (provider === 'openai') {
      const body = openAiSuggestionRequest({ system, user, image, maxTokens })
      const response = await fetch(body.url, { method: 'POST', signal: AbortSignal.timeout(40000),
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.OPENAI_API_KEY}` }, body: body.body })
      if (!response.ok) throw new Error('Provider refused the suggestion')
      const text = openAiPolishText(await response.json())
      if (!text) throw new Error('Invalid suggestion')
      return answer(text, field)
    }
    const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, timeout: 40000, maxRetries: 0 })
    const response = await client.messages.create({ model: 'claude-haiku-4-5-20251001', max_tokens: maxTokens,
      system, messages: [{ role: 'user', content: anthropicSuggestionContent({ user, image }) }] })
    const output = response.content.filter(block => block.type === 'text').map(block => block.text).join('')
    const parsed = JSON.parse(output) as { text?: unknown }
    if (typeof parsed?.text !== 'string') throw new Error('Invalid suggestion')
    return answer(parsed.text, field)
  } catch {
    return contentJson({ error: 'AI couldn’t suggest anything this time. Nothing has changed. Try again in a minute, or write it yourself.' }, 503)
  }
}
