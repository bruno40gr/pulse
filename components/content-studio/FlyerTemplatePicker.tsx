'use client'

import { ControlButton } from '@/components/ui/ControlButton'
import { Button } from '@/components/ui/Button'
import { DenseSectionPanel } from '@/components/ui/DenseSectionPanel'
import type { BrandContext } from '@/lib/brand-portal'
import type { StudioDraft } from '@/lib/content-studio'
import { instagramFeedFlyerOutput } from '@/lib/flyer-formats'
import { designTemplateSettings, flyerTemplateIds, flyerTemplates, flyerTemplateSettings } from '@/lib/flyer-templates'
import { spacing } from '@/lib/tokens'
import FlyerCanvas from './FlyerCanvas'
import styles from './studio.module.css'

export default function FlyerTemplatePicker({ draft, brand, onChange, savedTemplates = [], onSaveTemplate }: {
  draft: StudioDraft
  brand?: BrandContext
  onChange: (patch: Partial<StudioDraft>) => void
  savedTemplates?: StudioDraft[]
  onSaveTemplate?: () => void
}) {
  const templates = [
    ...flyerTemplateIds.map(id => ({ ...flyerTemplates[id], id, settings: flyerTemplateSettings(id) })),
    ...savedTemplates.map(template => ({
      id: template.id, name: template.title,
      preview: { headline: template.title, text: '', cta: '' },
      settings: { ...designTemplateSettings(template), flyerTemplate: template.id },
    })),
  ]
  return <DenseSectionPanel title="Templates" contentStyle={{ containerType: 'inline-size' }}
    actions={onSaveTemplate && <Button variant="secondary" size="sm" onClick={onSaveTemplate}>Save as template</Button>}>
    <div className={styles.flyerTemplateGrid}>
      {templates.map(({ id, name, settings, preview: sample }) => {
        const selected = draft.flyerTemplate === id
        const preview = {
          ...draft, ...settings, kind: 'announcement' as const, image: '', imageAlt: '', includeLogo: false,
          flyerOutput: instagramFeedFlyerOutput, flyerHeadline: sample.headline,
          flyerSupportingText: sample.text, ctaLabel: sample.cta, location: '',
        }
        return <ControlButton key={id} type="button" kind="card" selected={selected} aria-pressed={selected}
          onClick={() => onChange(settings)}
          style={{ gridTemplateColumns: 'minmax(0, 1fr)', justifyItems: 'stretch', padding: spacing.sm, gap: spacing.sm }}>
          <div aria-hidden="true" className={styles.flyerTemplatePreview}>
            <FlyerCanvas draft={preview} brand={brand} thumbnail />
          </div>
          <span style={{ overflowWrap: 'anywhere' }}>{name}</span>
        </ControlButton>
      })}
    </div>
  </DenseSectionPanel>
}
