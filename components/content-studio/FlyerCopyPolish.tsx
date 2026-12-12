'use client'

import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/Button'
import { colors, spacing } from '@/lib/tokens'

export type FlyerCopy = { headline: string; supportingText: string; ctaLabel: string }

/**
 * One polish for the whole flyer message: headline, supporting text and call to action are
 * read together so the three say one thing, in the school's saved voice.
 */
export default function FlyerCopyPolish({ tenant, copy, onApply, disabled }: {
  tenant: string
  copy: FlyerCopy
  onApply: (copy: FlyerCopy) => void
  disabled?: boolean
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const controller = useRef<AbortController | null>(null)
  useEffect(() => () => controller.current?.abort(), [])
  const empty = !copy.headline.trim() && !copy.supportingText.trim() && !copy.ctaLabel.trim()

  const polish = async () => {
    if (busy || empty) return
    setBusy(true)
    setError('')
    setNotice('')
    controller.current = new AbortController()
    try {
      const response = await fetch(`/api/website-content/generate?tenant=${encodeURIComponent(tenant)}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: controller.current.signal,
        body: JSON.stringify({ field: 'flyerContent', ...copy }),
      })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error || 'AI Polish could not finish. Try again.')
      const content = result.content as Partial<FlyerCopy> | undefined
      if (!content || typeof content.headline !== 'string' || typeof content.supportingText !== 'string' ||
        typeof content.ctaLabel !== 'string') throw new Error('AI Polish could not finish. Try again.')
      onApply({ headline: content.headline, supportingText: content.supportingText, ctaLabel: content.ctaLabel })
      // The route hands back the owner's own words when a rewrite ran longer. Say so plainly
      // rather than letting an unchanged field look like a successful rewrite.
      const kept: string[] = Array.isArray(result.kept) ? result.kept.filter((part: unknown): part is string => typeof part === 'string') : []
      const names: Record<string, string> = { headline: 'headline', supportingText: 'supporting text', ctaLabel: 'call to action' }
      setNotice(kept.length
        ? `AI Polish kept your ${kept.map((part: string) => names[part] ?? part).join(' and ')} as you wrote it: a rewrite came back longer.`
        : '')
    } catch (issue) {
      if (!controller.current?.signal.aborted) setError(issue instanceof Error ? issue.message : 'AI Polish could not finish. Try again.')
    } finally { setBusy(false) }
  }

  return <div style={{ display: 'grid', gap: spacing.sm }}>
    <div>
      <Button type="button" variant="secondary" disabled={busy || disabled || empty} aria-busy={busy} onClick={() => void polish()}>
        {busy ? 'Polishing…' : 'AI Polish'}
      </Button>
    </div>
    {error && <p role="alert" style={{ margin: 0, color: colors.error }}>{error}</p>}
    {notice && <p role="status" style={{ margin: 0 }}>{notice}</p>}
  </div>
}