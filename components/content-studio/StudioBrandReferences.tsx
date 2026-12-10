'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { Disclosure } from '@/components/ui/Disclosure'
import { LoadingSkeleton } from '@/components/ui/LoadingSkeleton'
import { brandColorFields, brandFormats, brandPortalUrl, type BrandContext } from '@/lib/brand-portal'
import { colors, spacing } from '@/lib/tokens'
import styles from './studio.module.css'

export function useStudioBrand(tenant: string, kind?: string, draftId?: string) {
  const [result, setResult] = useState<{ tenant: string; kind: string; draftId?: string; context?: BrandContext } | null>(null)
  useEffect(() => {
    if (!tenant || !kind) return
    const controller = new AbortController()
    void fetch(brandPortalUrl(tenant, { kind }), { cache: 'no-store', signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error('Brand references could not be loaded.')
        const context = await response.json()
        if (!controller.signal.aborted) setResult({ tenant, kind, draftId, context })
      })
      .catch(() => { if (!controller.signal.aborted) setResult({ tenant, kind, draftId }) })
    return () => controller.abort()
  }, [tenant, kind, draftId])
  const settled = !!result && result.tenant === tenant && result.kind === kind && result.draftId === draftId
  return { context: settled ? result.context : undefined, error: settled && !result.context }
}

export default function StudioBrandReferences({ tenant, kind, context, error }: {
  tenant: string
  kind: string
  context?: BrandContext
  error: boolean
}) {
  if (error) return <p role="status" style={{ color: colors.textSecondary, margin: 0 }}>Brand references could not be loaded.</p>
  if (!context) return <LoadingSkeleton label="Loading brand references" rows={1} />
  const { design, logos, references, voice, guidelines } = context
  const palette = [...brandColorFields.map(({ key, label }) => ({ name: label, hex: design[key] })), ...(design.extraColors ?? [])]
    .filter(color => !!color.hex)
  const hasBrand = !!(palette.length || logos.onWhite || logos.onDark || design.headingFont || design.bodyFont ||
    design.layoutRules || voice || guidelines || design.voiceExamples)
  if (!hasBrand && !references.length && kind !== 'design') return null

  return <Disclosure summary="Brand references">
    <div style={{ display: 'grid', gap: spacing.md, paddingBlock: spacing.md }}>
      {kind === 'design' && <Link href="/dashboard/settings/brand#reference-designs">Manage inspiration and mood boards</Link>}
      {(logos.onWhite || logos.onDark) && <div style={{ display: 'flex', flexWrap: 'wrap', gap: spacing.sm }}>
        {[
          { src: logos.onWhite, alt: 'Logo on white', background: colors.surface },
          { src: logos.onDark, alt: 'Logo on dark', background: colors.text },
        ].filter(logo => !!logo.src).map(logo =>
          // eslint-disable-next-line @next/next/no-img-element
          <img key={logo.alt} src={logo.src} alt={logo.alt} style={{ maxWidth: '100%', height: '3rem', objectFit: 'contain', padding: spacing.sm, background: logo.background }} />
        )}
      </div>}
      {hasBrand && <dl style={{ display: 'grid', gap: spacing.sm, margin: 0, overflowWrap: 'anywhere' }}>
        {palette.map(({ name, hex }, index) => <div key={index}><dt><strong>{name}</strong></dt><dd style={{ margin: 0 }}>{hex}</dd></div>)}
        {([
          ['Heading font', design.headingFont], ['Body font', design.bodyFont], ['Visual guidelines', design.layoutRules],
          ['Brand voice', voice], ['Brand guidelines', guidelines], ['Writing examples', context.writingExamples ?? design.voiceExamples],
        ]).filter(([, value]) => !!value).map(([label, value]) =>
          <div key={label}><dt><strong>{label}</strong></dt><dd style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{value}</dd></div>)}
      </dl>}
      <div className={styles.referenceGrid}>{references.map(reference => {
        const url = brandPortalUrl(tenant, { ...reference, kind })
        return <div key={reference.id}>
          <a href={url} target="_blank" rel="noreferrer">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={url} loading="lazy" alt={reference.title} />
            {reference.title}
          </a>
          <p className={styles.small}>{brandFormats.filter(format => reference.formats.includes(format.value)).map(format => format.label).join(' · ')}</p>
          {reference.notes && <p style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{reference.notes}</p>}
        </div>
      })}</div>
    </div>
  </Disclosure>
}
