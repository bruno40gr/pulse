'use client'

import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/Button'

/**
 * Asks AI to fill a field the writer has not written yet, or to describe the photo they
 * uploaded. Same request/abort/undo discipline as AI Polish, one field at a time.
 */
export default function SuggestWithAi({ tenant, field, label, ariaLabel, source, asset, onText, onStatus }: {
  tenant: string
  field: 'title' | 'summary' | 'imageAlt'
  label: string
  ariaLabel?: string
  source?: { title?: string; summary?: string; body?: string }
  asset?: string | null
  onText: (text: string) => void
  onStatus?: (message: string) => void
}) {
  const [busy, setBusy] = useState(false)
  const controller = useRef<AbortController | null>(null)
  useEffect(() => () => controller.current?.abort(), [])

  const ask = async () => {
    if (busy) return
    setBusy(true)
    controller.current = new AbortController()
    try {
      const response = await fetch(`/api/website-content/suggest?tenant=${encodeURIComponent(tenant)}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: controller.current.signal,
        body: JSON.stringify({ field, ...source, ...(asset ? { asset } : {}) }),
      })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error || 'AI couldn’t suggest anything. Please try again.')
      if (typeof result.text !== 'string' || !result.text.trim()) throw new Error('AI couldn’t suggest anything. Nothing has changed.')
      onText(result.text)
      onStatus?.('Suggestion added. Read it before you publish.')
    } catch (issue) {
      if (!controller.current?.signal.aborted) onStatus?.(issue instanceof Error ? issue.message : 'AI couldn’t suggest anything. Please try again.')
    } finally { setBusy(false) }
  }

  return <Button type="button" variant="secondary" size="sm" aria-label={ariaLabel || label} disabled={busy} onClick={() => void ask()}>{busy ? 'Asking AI…' : label}</Button>
}
