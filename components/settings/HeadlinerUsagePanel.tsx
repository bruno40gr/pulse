'use client'

import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/Button'
import { DenseSectionPanel } from '@/components/ui/DenseSectionPanel'
import { FieldGrid } from '@/components/ui/FieldGrid'
import { LoadingSkeleton } from '@/components/ui/LoadingSkeleton'
import { flyerUsageUrl } from '@/lib/headliner-flyer'
import { formatHeadlinerMicros, type HeadlinerMonthlyUsage } from '@/lib/headliner-ai-usage'
import { colors, spacing, typography } from '@/lib/tokens'

export default function HeadlinerUsagePanel({ tenant }: { tenant: string }) {
  const [usage, setUsage] = useState<HeadlinerMonthlyUsage | null>(null)
  const [failed, setFailed] = useState(false)
  const [reload, setReload] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    void fetch(flyerUsageUrl(tenant), { cache: 'no-store', signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error('Usage unavailable')
        const data = await response.json()
        if (!controller.signal.aborted) setUsage(data)
      })
      .catch(() => { if (!controller.signal.aborted) setFailed(true) })
    return () => controller.abort()
  }, [tenant, reload])

  const month = usage ? new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(usage.monthStart)) : null
  return <DenseSectionPanel title="Flyer AI usage" headingLevel="h2" style={{ marginBottom: spacing.xl }}
    contentStyle={{ display: 'grid', gap: spacing.lg }}>
    {failed ? <div>
      <p role="alert">Flyer AI usage could not be loaded.</p>
      <Button variant="secondary" onClick={() => { setFailed(false); setReload(value => value + 1) }}>Retry</Button>
    </div> : !usage ? <LoadingSkeleton label="Loading flyer AI usage" rows={2} /> : <>
      <p style={{ ...typography.helper, color: colors.textSecondary, margin: 0 }}>{month} · UTC · USD</p>
      <dl style={{ margin: 0 }}>
        <FieldGrid>
          <UsageValue label="Monthly allowance" value={formatHeadlinerMicros(usage.allowanceMicros)} />
          <UsageValue label="Remaining allowance" value={formatHeadlinerMicros(usage.remainingMicros)} />
          <UsageValue label="Estimated provider cost" value={formatHeadlinerMicros(usage.estimatedMicros)} />
          <UsageValue label="Reserved for unpriced requests" value={formatHeadlinerMicros(usage.reservedMicros)} />
          <UsageValue label="Suggestions" value={usage.suggestions} />
          <UsageValue label="Photo edits" value={usage.edits} />
          <UsageValue label="Retries" value={usage.retries} />
          <UsageValue label="Flyers with a first PNG export" value={usage.exported} />
          <UsageValue label="Estimated cost per finished flyer" value={usage.costPerExportMicros === null ? 'Unavailable' : formatHeadlinerMicros(usage.costPerExportMicros)} />
        </FieldGrid>
      </dl>
      {usage.exported > 0 && usage.costPerExportMicros === null && <p style={{ ...typography.helper, color: colors.textSecondary, margin: 0 }}>Some exported flyers have requests without provider usage data.</p>}
    </>}
  </DenseSectionPanel>
}

function UsageValue({ label, value }: { label: string; value: string | number }) {
  return <div>
    <dt style={{ ...typography.label, color: colors.textSecondary }}>{label}</dt>
    <dd style={{ ...typography.body, margin: 0 }}>{value}</dd>
  </div>
}
