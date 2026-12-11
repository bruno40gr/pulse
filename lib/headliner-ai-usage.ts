export type HeadlinerAiOperation = 'suggest' | 'edit'

export const headlinerAiProvider = 'openai'
export const headlinerImageModel = 'gpt-image-2.6-sunburst'
export const headlinerRateCard = 'openai-standard-2026-12-11'
export const headlinerImageReservationMicros = 300_000

const rates = {
  textInput: 0.15,
  textOutput: 0.60,
  imageTextInput: 5,
  imageInput: 8,
  imageOutput: 30,
}

export function suggestionReservationMicros(request: string, maxOutputTokens: number) {
  // The UTF-8 byte length is an upper bound on these tokenized message strings.
  // Include generous room for message framing and keep the previous pilot reserve as a floor.
  const inputBound = new TextEncoder().encode(request).length + 256
  return Math.max(15_000, Math.ceil(inputBound * rates.textInput + maxOutputTokens * rates.textOutput))
}

function tokenCount(input: unknown) {
  return typeof input === 'number' && Number.isSafeInteger(input) && input >= 0 && input < 10_000_000 ? input : undefined
}

function dataFields(input: unknown): Record<string, unknown> {
  return input !== null && typeof input === 'object' && !Array.isArray(input) ? input as Record<string, unknown> : {}
}

export function measureHeadlinerUsage(operation: HeadlinerAiOperation, value: unknown) {
  const fields = dataFields(value)
  const usage = {
    input_tokens: tokenCount(fields.input_tokens ?? fields.prompt_tokens),
    output_tokens: tokenCount(fields.output_tokens ?? fields.completion_tokens),
    total_tokens: tokenCount(fields.total_tokens),
    input_tokens_details: operation === 'edit' ? {
      text_tokens: tokenCount(dataFields(fields.input_tokens_details).text_tokens),
      image_tokens: tokenCount(dataFields(fields.input_tokens_details).image_tokens),
    } : undefined,
  }
  if (usage.input_tokens === undefined || usage.output_tokens === undefined || !usage.total_tokens ||
    usage.input_tokens + usage.output_tokens !== usage.total_tokens) return { usage, estimatedMicros: null }

  if (operation === 'suggest') {
    return { usage, estimatedMicros: Math.ceil(usage.input_tokens * rates.textInput + usage.output_tokens * rates.textOutput) }
  }
  const text = usage.input_tokens_details?.text_tokens
  const image = usage.input_tokens_details?.image_tokens
  const inputCost = text !== undefined && image !== undefined && text + image === usage.input_tokens
    ? text * rates.imageTextInput + image * rates.imageInput
    : usage.input_tokens * rates.imageInput
  return { usage, estimatedMicros: Math.ceil(inputCost + usage.output_tokens * rates.imageOutput) }
}

export type HeadlinerMonthlyUsage = {
  monthStart: string
  allowanceMicros: number
  suggestions: number
  edits: number
  retries: number
  unpriced: number
  estimatedMicros: number
  reservedMicros: number
  remainingMicros: number
  exported: number
  costPerExportMicros: number | null
}

export function formatHeadlinerMicros(micros: number) {
  return new Intl.NumberFormat('en-US', {
    style: 'currency', currency: 'USD', maximumFractionDigits: 6, minimumFractionDigits: 2,
  }).format(micros / 1_000_000)
}
