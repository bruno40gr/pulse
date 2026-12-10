'use client'

import { ControlButton } from '@/components/ui/ControlButton'
import { DenseSectionPanel } from '@/components/ui/DenseSectionPanel'
import { OverflowMenu } from '@/components/ui/OverflowMenu'
import type { BrandContext } from '@/lib/brand-portal'
import type { StudioDraft } from '@/lib/content-studio'
import { instagramFeedFlyerOutput } from '@/lib/flyer-formats'
import { builtInTemplateCategories, designTemplateSettings, flyerTemplateIds, flyerTemplates, flyerTemplateSettings, templateCategories, type TemplateCategory } from '@/lib/flyer-templates'
import { spacing } from '@/lib/tokens'
import FlyerCanvas from './FlyerCanvas'
import styles from './studio.module.css'

export default function FlyerTemplatePicker({ draft, brand, onChange, savedTemplates = [], onEdit }: {
  draft: StudioDraft
  brand?: BrandContext
  onChange: (patch: Partial<StudioDraft>) => void
  savedTemplates?: StudioDraft[]
  onEdit?: (template: StudioDraft) => void
}) {
  const templates: { id: string; name: string; preview: { headline: string; text: string; cta: string }; settings: Partial<StudioDraft>; categories: TemplateCategory[]; saved?: StudioDraft }[] = [
    ...flyerTemplateIds.map(id => ({ ...flyerTemplates[id], id, settings: flyerTemplateSettings(id), categories: builtInTemplateCategories[id] })),
    ...savedTemplates.map(template => ({
      id: template.id, name: template.title,
      preview: { headline: template.title, text: '', cta: '' },
      settings: { ...designTemplateSettings(template), flyerTemplate: template.id },
      categories: template.templateCategories ?? ['social' as const], saved: template,
    })),
  ]
  const cards = (group: typeof templates) => (
    <div className={styles.flyerTemplateGrid}>
      {group.map(({ id, name, settings, preview: sample, saved }) => {
        const selected = draft.flyerTemplate === id
        const preview = {
          ...draft, ...settings, kind: 'announcement' as const, image: '', imageAlt: '', includeLogo: false,
          flyerOutput: instagramFeedFlyerOutput, flyerHeadline: sample.headline,
          flyerSupportingText: sample.text, ctaLabel: sample.cta, location: '',
        }
        return <div key={id} className={styles.templateCard}><ControlButton type="button" kind="card" selected={selected} aria-pressed={selected}
          onClick={() => onChange(settings)}
          style={{ gridTemplateColumns: 'minmax(0, 1fr)', justifyItems: 'stretch', padding: spacing.sm, gap: spacing.sm }}>
          <div aria-hidden="true" className={styles.flyerTemplatePreview}>
            <FlyerCanvas draft={preview} brand={brand} thumbnail />
          </div>
          <span style={{ overflowWrap: 'anywhere' }}>{name}</span>
        </ControlButton>{saved && onEdit && <div className={styles.templateCardMenu}>
          <OverflowMenu label={`Options for ${name}`} items={[{ label: 'Edit template', onSelect: () => onEdit(saved) }]} />
        </div>}</div>
      })}
    </div>
  )
  if (!onEdit) return <DenseSectionPanel title="Templates" contentStyle={{ containerType: 'inline-size' }}>{cards(templates)}</DenseSectionPanel>
  return <div style={{ display: 'grid', gap: spacing.lg }}>
    {templateCategories.map(category => {
      const matching = templates.filter(template => template.categories.includes(category.id))
      return matching.length ? <DenseSectionPanel key={category.id} title={category.label} headingLevel="h2" contentStyle={{ containerType: 'inline-size' }}>{cards(matching)}</DenseSectionPanel> : null
    })}
  </div>
}
