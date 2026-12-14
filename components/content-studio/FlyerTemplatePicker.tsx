'use client'

import { useId } from 'react'
import { ControlButton } from '@/components/ui/ControlButton'
import { DenseSectionPanel } from '@/components/ui/DenseSectionPanel'
import { OverflowMenu } from '@/components/ui/OverflowMenu'
import { brandPortalUrl, type BrandContext } from '@/lib/brand-portal'
import type { StudioDraft } from '@/lib/content-studio'
import { instagramFeedFlyerOutput } from '@/lib/flyer-formats'
import { templateCategories } from '@/lib/flyer-templates'
import { templateChoices, type TemplateChoice } from '@/lib/studio-library'
import { colors, spacing, typography } from '@/lib/tokens'
import FlyerCanvas from './FlyerCanvas'
import styles from './studio.module.css'

/** One thumbnail serves the library cards, the picker and the selected-template panel. */
export function TemplateThumbnail({ choice, draft, brand, tenant }: {
  choice: TemplateChoice
  draft: StudioDraft
  brand?: BrandContext
  tenant?: string
}) {
  if (choice.saved?.templateReference && tenant) {
    // eslint-disable-next-line @next/next/no-img-element -- Authenticated template reference.
    return <img src={brandPortalUrl(tenant, choice.saved.templateReference)} alt="" style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
  }
  return <FlyerCanvas draft={{ ...draft, ...choice.settings, kind: 'announcement' as const, image: '', imageAlt: '',
    includeLogo: false, flyerOutput: instagramFeedFlyerOutput, flyerHeadline: choice.preview.headline,
    flyerSupportingText: choice.preview.text, ctaLabel: choice.preview.cta, location: '' }} brand={brand} thumbnail />
}

export default function FlyerTemplatePicker({ draft, brand, tenant, onChange, savedTemplates = [], onEdit, inline = false, placeholders = true, grouped = !!onEdit }: {
  draft: StudioDraft
  tenant?: string
  brand?: BrandContext
  onChange: (patch: Partial<StudioDraft>) => void
  savedTemplates?: StudioDraft[]
  onEdit?: (template: StudioDraft) => void
  inline?: boolean
  /** Built-in placeholder templates are development fixtures; the library hides them. */
  placeholders?: boolean
  grouped?: boolean
}) {
  const pickerId = useId()
  const templates = templateChoices(savedTemplates, placeholders)
  const cards = (group: typeof templates, groupId: string) => (
    <div className={styles.flyerTemplateGrid}>
      {group.map(choice => {
        const { id, name, suggestedUses, settings, saved } = choice
        const selected = draft.flyerTemplate === id
        const descriptionId = `${pickerId}-${groupId}-${id}`
        return <div key={id} className={styles.templateCard}><ControlButton type="button" kind="card" selected={selected} aria-pressed={selected}
          aria-label={name} aria-describedby={descriptionId} onClick={() => onChange(settings)}
          style={{ gridTemplateColumns: 'minmax(0, 1fr)', justifyItems: 'stretch', padding: spacing.sm, gap: spacing.sm }}>
          <div aria-hidden="true" className={styles.flyerTemplatePreview}>
            <TemplateThumbnail choice={choice} draft={draft} brand={brand} tenant={tenant} />
          </div>
          <span className={styles.templateCardName} style={{ gap: spacing.xs }}>
            <span>{name}</span>
            <span id={descriptionId} style={{ ...typography.bodySmall, color: colors.textSecondary }}>{suggestedUses}</span>
          </span>
        </ControlButton>{saved && onEdit && <div className={styles.templateCardMenu}>
          <OverflowMenu label={`Options for ${name}`} items={[{ label: 'Edit template', onSelect: () => onEdit(saved) }]} />
        </div>}</div>
      })}
    </div>
  )
  if (inline) return cards(templates, 'all')
  if (!grouped) return <DenseSectionPanel title="Templates" contentStyle={{ containerType: 'inline-size' }}>{cards(templates, 'all')}</DenseSectionPanel>
  return <div style={{ display: 'grid', gap: spacing.lg }}>
    {templateCategories.map(category => {
      const matching = templates.filter(template => template.categories.includes(category.id))
      return matching.length ? <DenseSectionPanel key={category.id} title={category.label} headingLevel="h2" contentStyle={{ containerType: 'inline-size' }}>{cards(matching, category.id)}</DenseSectionPanel> : null
    })}
  </div>
}
