/**
 * Brand guidelines: the school's identity and editorial voice as a brand book.
 * The brand portal owns the configuration; Studio consumes it.
 */
'use client'

import { useEffect, useState } from 'react'
import { LoadingSkeleton } from '@/components/ui/LoadingSkeleton'
import { Notice } from '@/components/ui/Notice'
import { BrandBook, type BrandBookSection } from '@/components/settings/brand/BrandBook'
import { ColorsEditor, LogosEditor, PalettesEditor, TypographyEditor, VisualEditor, WritingEditor } from '@/components/settings/brand/BrandEditors'
import { BrandReferencesEditor } from '@/components/settings/brand/BrandReferencesEditor'
import { BrandSourceDialog } from '@/components/settings/brand/BrandSourceDialog'
import type { BrandWriting } from '@/lib/brand-book'
import { brandPortalUrl, emptyBrandDesign, type BrandDesign, type BrandPortal, type BrandReference } from '@/lib/brand-portal'
import { colors, spacing, typography } from '@/lib/tokens'
import { applyWebsiteIdentity, type WebsiteIdentity } from '@/lib/brand-website'
import { BrandFontStyles } from './brand/BrandFontStyles'
import BrandWebsiteImport from './BrandWebsiteImport'

const emptyWriting: BrandWriting = { voice: '', text: '', source: '', examples: '' }

export function BrandTab({ tenantId }: { tenantId: string }) {
  const [logos, setLogos] = useState({ light: '', dark: '' })
  const [writing, setWriting] = useState<BrandWriting>(emptyWriting)
  const [design, setDesign] = useState<BrandDesign>(emptyBrandDesign)
  const [revision, setRevision] = useState<string | null>(null)
  const [references, setReferences] = useState<BrandReference[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [visualError, setVisualError] = useState(false)
  const [notice, setNotice] = useState('')
  const [editor, setEditor] = useState<BrandBookSection | null>(null)
  const [pendingWriting, setPendingWriting] = useState<BrandWriting | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    const load = async (url: string) => {
      const response = await fetch(url, { signal: controller.signal, cache: 'no-store' })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error)
      return data
    }
    void Promise.allSettled([
      load(`/api/brand-settings?tenant=${encodeURIComponent(tenantId)}&view=portal`),
      load(brandPortalUrl(tenantId)),
    ]).then(([brand, portal]) => {
      if (controller.signal.aborted) return
      const source = portal.status === 'fulfilled' ? portal.value as BrandPortal : null
      if (brand.status === 'fulfilled') {
        const data = brand.value
        setLogos({ light: data.logo_on_white_url || '', dark: data.logo_on_dark_url || '' })
        setWriting({
          voice: data.brand_voice || '',
          text: data.brand_markdown || '',
          source: data.brand_source || '',
          examples: data.brand_writing_examples ?? source?.design?.voiceExamples ?? '',
        })
      } else setLoadError('Brand settings could not be loaded. Reload the page to try again.')
      if (source) {
        setDesign({
          ...emptyBrandDesign, ...source.design,
          extraColors: source.design?.extraColors ?? [], palettes: source.design?.palettes ?? [],
          website: source.design?.website ?? '',
        })
        setRevision(source.revision)
        setReferences(source.references ?? [])
      } else setVisualError(true)
      setLoading(false)
    })
    return () => controller.abort()
  }, [tenantId])

  const open = (section: BrandBookSection) => { setNotice(''); setEditor(section) }

  const saveLogos = async (next: { light: string; dark: string }, close = true) => {
    const response = await fetch(`/api/brand-settings?tenant=${encodeURIComponent(tenantId)}&view=portal`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ logo_on_white_url: next.light, logo_on_dark_url: next.dark }),
    })
    const data = await response.json()
    if (!response.ok) throw new Error(data.error)
    setLogos(next)
    setNotice('Logos saved.')
    if (close) setEditor(null)
  }

  const saveWriting = async (next: BrandWriting) => {
    const response = await fetch(`/api/brand-settings?tenant=${encodeURIComponent(tenantId)}&view=portal`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        brand_voice: next.voice, brand_markdown: next.text, brand_source: next.source, brand_writing_examples: next.examples,
      }),
    })
    const data = await response.json()
    if (!response.ok) throw new Error(data.error)
    setWriting(next)
    setPendingWriting(null)
    setNotice('Writing guidelines saved.')
    setEditor(null)
  }

  const saveDesign = async (next: BrandDesign) => {
    const response = await fetch(brandPortalUrl(tenantId), {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ design: next, revision }),
    })
    const result = await response.json()
    if (!response.ok) throw new Error(result.error || 'The brand guidelines could not be saved.')
    setDesign(result.design)
    setRevision(result.revision)
    setNotice('Brand guidelines saved.')
    setEditor(null)
  }

  const applyWebsite = async (identity: WebsiteIdentity) => {
    if (visualError) throw new Error('Reload the brand page before importing. Your saved brand could not be loaded.')
    const next = applyWebsiteIdentity(design, identity, true)
    const candidate = identity.logos?.length === 1 ? identity.logos[0] : undefined
    const logo = candidate && !/white|inverse|on[-_]dark/i.test(candidate.url) ? candidate.url : undefined
    // One website logo is a candidate for light backgrounds; never invent its dark-background variant.
    if (logo && !logos.light) await saveLogos({ ...logos, light: logo }, false)
    await saveDesign(next)
    setEditor(null)
  }

  if (loading) return <LoadingSkeleton label="Loading brand guidelines" variant="cards" rows={4} />
  if (loadError) return <p role="alert" style={{ margin: 0, color: colors.error }}>{loadError}</p>

  const writingDraft = pendingWriting ?? writing
  return <>
    <BrandFontStyles links={design.fontLinks ?? []} />
    {notice && <div style={{ marginBottom: spacing.xl }}><Notice variant="success" onDismiss={() => setNotice('')}>{notice}</Notice></div>}
    {visualError && <div style={{ marginBottom: spacing.xl }}><Notice variant="warning" title="Visual identity unavailable">
      Logos and writing guidelines are shown from their saved settings. Reload to try the visual identity again.
    </Notice></div>}
    <p style={{ margin: `0 0 ${spacing.lg}`, ...typography.body, color: colors.textSecondary }}>
      Your colors and fonts are used in flyers, artwork and emails.
    </p>
    <div style={{ marginBottom: spacing.lg }}><BrandWebsiteImport tenant={tenantId} website={design.website} onApply={applyWebsite} /></div>
    <BrandBook tenant={tenantId} data={{ logos, design, writing, references }} onEdit={open} />
    {editor === 'logos' && <LogosEditor tenant={tenantId} initial={logos} onClose={() => setEditor(null)} onSave={saveLogos} />}
    {editor === 'colors' && <ColorsEditor initial={design} onClose={() => setEditor(null)} onSave={saveDesign} />}
    {editor === 'palettes' && <PalettesEditor initial={design} onClose={() => setEditor(null)} onSave={saveDesign} />}
    {editor === 'typography' && <TypographyEditor initial={design} onClose={() => setEditor(null)} onSave={saveDesign} />}
    {editor === 'visual' && <VisualEditor initial={design} onClose={() => setEditor(null)} onSave={saveDesign} />}
    {editor === 'writing' && <WritingEditor tenant={tenantId} initial={writingDraft}
      onClose={() => { setPendingWriting(null); setEditor(null) }} onSave={saveWriting} />}
    {editor === 'references' && <BrandReferencesEditor tenant={tenantId} initial={references}
      onClose={() => setEditor(null)} onChange={setReferences} />}
    {editor === 'source' && <BrandSourceDialog tenant={tenantId}
      onClose={() => { setPendingWriting(null); setEditor(null) }}
      onUseWriting={review => { setPendingWriting({ ...writing, text: review.text, source: review.source }); setEditor('writing') }} />}
  </>
}

