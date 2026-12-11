'use client'

import { useId } from 'react'
import { ControlButton } from '@/components/ui/ControlButton'
import { DenseSectionPanel } from '@/components/ui/DenseSectionPanel'
import { OverflowMenu } from '@/components/ui/OverflowMenu'
import { brandPortalUrl, type BrandContext } from '@/lib/brand-portal'
import type { StudioDraft } from '@/lib/content-studio'
import { instagramFeedFlyerOutput } from '@/lib/flyer-formats'
import { builtInTemplateCategories, designTemplateSettings, flyerTemplateIds, flyerTemplates, flyerTemplateSettings, templateCategories, type TemplateCategory } from '@/lib/flyer-templates'
import { colors, spacing, typography } from '@/lib/tokens'
import FlyerCanvas from './FlyerCanvas'
import styles from './studio.module.css'

const categoryUses: Record<TemplateCategory, string> = {
  banners: 'Website banners', social: 'Social posts', events: 'Event flyers and posters', ads: 'Promotional ads',
}

function templateUseLine(template: StudioDraft) {
  const suggestedUses = template.templateReference?.suggestedUses
    ?.trim().replace(/^this template (?:can be used|works well) for\s*:?[ \t]*/i, '').replace(/\s+/g, ' ').replace(/\.$/, '').trim()
  return suggestedUses
    ? suggestedUses[0].toUpperCase() + suggestedUses.slice(1)
    : categoryUses[template.templateCategories?.[0] ?? 'social']
}

export default function FlyerTemplatePicker({ draft, brand, tenant, onChange, savedTemplates = [], onEdit, grouped = !!onEdit }: {
  draft: StudioDraft
  tenant?: string
  brand?: BrandContext
  onChange: (patch: Partial<StudioDraft>) => void
  savedTemplates?: StudioDraft[]
  onEdit?: (template: StudioDraft) => void
  grouped?: boolean
}) {
  const pickerId = useId()
  const templates: { id: string; name: string; suggestedUses: string; preview: { headline: string; text: string; cta: string }; settings: Partial<StudioDraft>; categories: TemplateCategory[]; saved?: StudioDraft }[] = [
    ...flyerTemplateIds.map(id => ({ ...flyerTemplates[id], id, settings: flyerTemplateSettings(id), categories: builtInTemplateCategories[id] })),
    ...savedTemplates.map(template => ({
      id: template.id, name: template.title, suggestedUses: templateUseLine(template),
      preview: { headline: template.title, text: '', cta: '' },
      settings: { ...designTemplateSettings(template), flyerTemplate: template.id },
      categories: template.templateCategories ?? ['social' as const], saved: template,
    })),
  ]
  const cards = (group: typeof templates, groupId: string) => (
    <div className={styles.flyerTemplateGrid}>
      {group.map(({ id, name, suggestedUses, settings, preview: sample, saved }) => {
        const selected = draft.flyerTemplate === id
        const descriptionId = `${pickerId}-${groupId}-${id}`
        const preview = {
          ...draft, ...settings, kind: 'announcement' as const, image: '', imageAlt: '', includeLogo: false,
          flyerOutput: instagramFeedFlyerOutput, flyerHeadline: sample.headline,
          flyerSupportingText: sample.text, ctaLabel: sample.cta, location: '',
        }
        return <div key={id} className={styles.templateCard}><ControlButton type="button" kind="card" selected={selected} aria-pressed={selected}
          aria-label={name} aria-describedby={descriptionId} onClick={() => onChange(settings)}
          style={{ gridTemplateColumns: 'minmax(0, 1fr)', justifyItems: 'stretch', padding: spacing.sm, gap: spacing.sm }}>
          <div aria-hidden="true" className={styles.flyerTemplatePreview}>
            {saved?.templateReference && tenant ?
              // eslint-disable-next-line @next/next/no-img-element -- Authenticated template reference.
              <img src={brandPortalUrl(tenant, saved.templateReference)} alt="" style={{ width: '100%', height: '100%', objectFit: 'contain' }} /> :
              <FlyerCanvas draft={preview} brand={brand} thumbnail />}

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
  if (!grouped) return <DenseSectionPanel title="Templates" contentStyle={{ containerType: 'inline-size' }}>{cards(templates, 'all')}</DenseSectionPanel>
  return <div style={{ display: 'grid', gap: spacing.lg }}>
    {templateCategories.map(category => {
      const matching = templates.filter(template => template.categories.includes(category.id))
      return matching.length ? <DenseSectionPanel key={category.id} title={category.label} headingLevel="h2" contentStyle={{ containerType: 'inline-size' }}>{cards(matching, category.id)}</DenseSectionPanel> : null
    })}
  </div>
}
