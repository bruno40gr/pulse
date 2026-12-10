'use client'

import { ControlButton } from '@/components/ui/ControlButton'
import { DenseSectionPanel } from '@/components/ui/DenseSectionPanel'
import type { BrandContext } from '@/lib/brand-portal'
import type { StudioDraft } from '@/lib/content-studio'
import { instagramFeedFlyerOutput } from '@/lib/flyer-formats'
import { flyerTemplateIds, flyerTemplates, flyerTemplateSettings } from '@/lib/flyer-templates'
import { spacing } from '@/lib/tokens'
import FlyerCanvas from './FlyerCanvas'
import styles from './studio.module.css'

export default function FlyerTemplatePicker({ draft, brand, onChange }: {
  draft: StudioDraft
  brand?: BrandContext
  onChange: (patch: Partial<StudioDraft>) => void
}) {
  return <DenseSectionPanel title="Templates" contentStyle={{ containerType: 'inline-size' }}>
    <div className={styles.flyerTemplateGrid}>
      {flyerTemplateIds.map(id => {
        const template = flyerTemplates[id]
        const settings = flyerTemplateSettings(id)
        const selected = draft.flyerTemplate === id
        const preview = {
          ...draft, ...settings, kind: 'announcement' as const, image: '', imageAlt: '', includeLogo: false,
          flyerOutput: instagramFeedFlyerOutput, flyerHeadline: template.preview.headline,
          flyerSupportingText: template.preview.text, ctaLabel: template.preview.cta, location: '',
        }
        return <ControlButton key={id} type="button" kind="card" selected={selected} aria-pressed={selected}
          onClick={() => onChange(settings)}
          style={{ gridTemplateColumns: 'minmax(0, 1fr)', justifyItems: 'stretch', padding: spacing.sm, gap: spacing.sm }}>
          <div aria-hidden="true" className={styles.flyerTemplatePreview}>
            <FlyerCanvas draft={preview} brand={brand} thumbnail />
          </div>
          <span>{template.name}</span>
        </ControlButton>
      })}
    </div>
  </DenseSectionPanel>
}
