'use client'

import { useContext, useEffect, useLayoutEffect, useRef, useState, type ChangeEvent, type ClipboardEvent, type ReactNode } from 'react'
import { Sparkles } from 'lucide-react'
import { DashboardFocusContext } from '@/components/layout/DashboardFocusContext'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Checkbox } from '@/components/ui/Checkbox'
import { ControlButton } from '@/components/ui/ControlButton'
import { DenseSectionPanel } from '@/components/ui/DenseSectionPanel'
import { FieldGrid } from '@/components/ui/FieldGrid'
import { Input } from '@/components/ui/Input'
import { LoadingButton } from '@/components/ui/LoadingButton'
import { LoadingSkeleton } from '@/components/ui/LoadingSkeleton'
import { Notice } from '@/components/ui/Notice'
import { PageHeader } from '@/components/ui/PageHeader'
import { SlidePanel } from '@/components/ui/SlidePanel'
import { SlidePanelActionBar } from '@/components/ui/SlidePanelActionBar'
import { SlidePanelContent } from '@/components/ui/SlidePanelContent'
import { SlidePanelHeader } from '@/components/ui/SlidePanelHeader'
import { SurfacePanel } from '@/components/ui/SurfacePanel'
import { Tabs } from '@/components/ui/Tabs'
import { Textarea } from '@/components/ui/Textarea'
import { Toast } from '@/components/ui/Toast'
import { Select } from '@/components/ui/Select'
import { brandImageTypes, maxBrandImageBytes, type BrandContext } from '@/lib/brand-portal'
import { pastedImage } from '@/lib/clipboard-image'
import { maxFlyerEdge, minFlyerEdge } from '@/lib/flyer-formats'
import {
  briefSnapshotKey,
  draftCopyFromPrompt,
  maxCollagePhotos,
  maxPhotosForBrief,
  newPrototypeBrief,
  polishMarketingCopy,
  prototypeFormatPresets,
  prototypeLayoutStyles,
  renderPrototypeArtwork,
  resolvePrototypeFormat,
  validatePrototypeBrief,
  type PrototypeBrief,
  type PrototypeDesignRecord,
  type PrototypeFormatId,
  type PrototypeLayoutStyle,
  type PrototypeLogoSize,
  type PrototypePhoto,
} from '@/lib/studio-image-prototype'
import { emptyRefinement, logoSizes, studioPaletteChoices, type StudioRefinement } from '@/lib/studio-refinement'
import { maxPhotoBytes, photoTypes, photoUses, type PhotoUse } from '@/lib/student-photos'
import { getActiveTenantId } from '@/lib/tenant'
import { colors, spacing, typography } from '@/lib/tokens'
import { useIsMobile } from '@/lib/useMediaQuery'
import { PalettePicker, RefinementComposer } from './RefinementComposer'
import { useStudioBrand } from './StudioBrandReferences'
import StudentPhotoPicker from './StudentPhotoPicker'
import studioStyles from './studio.module.css'
import styles from './ImageStudioPrototype.module.css'

type PrototypeStage = 'brief' | 'review' | 'export'

type GeneratedArtwork = {
  dataUrl: string
  width: number
  height: number
  effectiveLayout: Exclude<PrototypeLayoutStyle, 'auto'>
  snapshotKey: string
  brief: PrototypeBrief
  variant: number
}

const stack = { display: 'grid', gap: spacing.md, minWidth: 0 } as const
const sectionStack = { display: 'grid', gap: spacing.lg, minWidth: 0 } as const
const helperStyle = { margin: 0, color: colors.textSecondary, ...typography.bodySmall } as const

function WireframeGraphic({ kind }: { kind: PrototypeLayoutStyle }) {
  if (kind === 'auto') {
    return (
      <svg className={styles.wireframeThumb} viewBox="0 0 52 62" fill="none" aria-hidden="true">
        <rect x="2" y="2" width="48" height="58" rx="6" stroke="currentColor" strokeWidth="1.5" strokeDasharray="3 3" opacity="0.55" />
        <path d="M26 17L28.6 24.4L36 27L28.6 29.6L26 37L23.4 29.6L16 27L23.4 24.4L26 17Z" fill="currentColor" opacity="0.72" />
        <rect x="13" y="44" width="26" height="3.5" rx="1.75" fill="currentColor" opacity="0.45" />
        <rect x="18" y="50" width="16" height="2.5" rx="1.25" fill="currentColor" opacity="0.3" />
      </svg>
    )
  }
  if (kind === 'full-photo') {
    return (
      <svg className={styles.wireframeThumb} viewBox="0 0 52 62" fill="none" aria-hidden="true">
        <rect x="2" y="2" width="48" height="58" rx="6" fill="currentColor" fillOpacity="0.1" stroke="currentColor" strokeWidth="1.5" strokeOpacity="0.45" />
        <circle cx="16" cy="18" r="4" fill="currentColor" fillOpacity="0.35" />
        <path d="M4 42L18 26L29 36L37 29L48 42V54C48 56.2 46.2 58 44 58H8C5.8 58 4 56.2 4 54V42Z" fill="currentColor" fillOpacity="0.22" />
        <rect x="9" y="42" width="28" height="4" rx="2" fill="currentColor" opacity="0.82" />
        <rect x="9" y="49" width="19" height="3" rx="1.5" fill="currentColor" opacity="0.52" />
      </svg>
    )
  }
  if (kind === 'photo-panel') {
    return (
      <svg className={styles.wireframeThumb} viewBox="0 0 52 62" fill="none" aria-hidden="true">
        <rect x="2" y="2" width="48" height="58" rx="6" stroke="currentColor" strokeWidth="1.5" strokeOpacity="0.45" />
        <path d="M3 8C3 5.2 5.2 3 8 3H44C46.8 3 49 5.2 49 8V29H3V8Z" fill="currentColor" fillOpacity="0.16" />
        <rect x="9" y="10" width="28" height="4" rx="2" fill="currentColor" opacity="0.82" />
        <rect x="9" y="17" width="20" height="3" rx="1.5" fill="currentColor" opacity="0.5" />
        <rect x="9" y="23" width="12" height="3" rx="1.5" fill="currentColor" opacity="0.7" />
        <circle cx="15" cy="39" r="3.5" fill="currentColor" fillOpacity="0.32" />
        <path d="M4 54L17 42L27 50L36 43L48 54V55C48 57 46.5 58 44.5 58H7.5C5.5 58 4 57 4 55V54Z" fill="currentColor" fillOpacity="0.24" />
      </svg>
    )
  }
  if (kind === 'solid-type') {
    return (
      <svg className={styles.wireframeThumb} viewBox="0 0 52 62" fill="none" aria-hidden="true">
        <rect x="2" y="2" width="48" height="58" rx="6" fill="currentColor" fillOpacity="0.16" stroke="currentColor" strokeWidth="1.5" strokeOpacity="0.5" />
        <rect x="9" y="11" width="11" height="2.5" rx="1.25" fill="currentColor" opacity="0.65" />
        <rect x="9" y="19" width="33" height="5.5" rx="2" fill="currentColor" opacity="0.88" />
        <rect x="9" y="27" width="25" height="5.5" rx="2" fill="currentColor" opacity="0.88" />
        <rect x="9" y="37" width="30" height="3" rx="1.5" fill="currentColor" opacity="0.45" />
        <rect x="9" y="46" width="18" height="6" rx="3" fill="currentColor" opacity="0.72" />
      </svg>
    )
  }
  if (kind === 'graphic-vector') {
    return (
      <svg className={styles.wireframeThumb} viewBox="0 0 52 62" fill="none" aria-hidden="true">
        <rect x="2" y="2" width="48" height="58" rx="6" fill="currentColor" fillOpacity="0.08" stroke="currentColor" strokeWidth="1.5" strokeOpacity="0.45" />
        <circle cx="38" cy="18" r="9" fill="currentColor" fillOpacity="0.24" />
        <path d="M31 58L49 36V54C49 56.2 47.2 58 45 58H31Z" fill="currentColor" fillOpacity="0.2" />
        <rect x="9" y="16" width="20" height="4.5" rx="2" fill="currentColor" opacity="0.85" />
        <rect x="9" y="24" width="26" height="4.5" rx="2" fill="currentColor" opacity="0.85" />
        <rect x="9" y="33" width="22" height="3" rx="1.5" fill="currentColor" opacity="0.48" />
        <rect x="9" y="44" width="15" height="5.5" rx="2.75" fill="currentColor" opacity="0.72" />
      </svg>
    )
  }
  return (
    <svg className={styles.wireframeThumb} viewBox="0 0 52 62" fill="none" aria-hidden="true">
      <rect x="2" y="2" width="48" height="58" rx="6" stroke="currentColor" strokeWidth="1.5" strokeOpacity="0.45" />
      <rect x="8" y="9" width="26" height="4" rx="2" fill="currentColor" opacity="0.85" />
      <rect x="8" y="16" width="18" height="2.5" rx="1.25" fill="currentColor" opacity="0.48" />
      <rect x="8" y="24" width="19" height="30" rx="3" fill="currentColor" fillOpacity="0.24" />
      <rect x="30" y="24" width="14" height="13.5" rx="3" fill="currentColor" fillOpacity="0.18" />
      <rect x="30" y="40.5" width="14" height="13.5" rx="3" fill="currentColor" fillOpacity="0.28" />
    </svg>
  )
}

function FormatRatioBox({ width, height }: { width: number; height: number }) {
  const maxDim = 18
  const ratio = width / Math.max(1, height)
  const boxW = ratio >= 1 ? maxDim : Math.max(8, Math.round(maxDim * ratio))
  const boxH = ratio >= 1 ? Math.max(7, Math.round(maxDim / ratio)) : maxDim
  return <span className={styles.ratioBox} style={{ width: boxW, height: boxH }} aria-hidden="true" />
}

export default function ImageStudioPrototype({ initialBrand, connected = true }: {
  initialBrand?: BrandContext
  connected?: boolean
}) {
  const mobile = useIsMobile(820)
  const setDashboardFocus = useContext(DashboardFocusContext)

  const [tenant, setTenant] = useState('')
  const [stage, setStage] = useState<PrototypeStage>('brief')
  const [brief, setBrief] = useState<PrototypeBrief>(newPrototypeBrief)
  const [artwork, setArtwork] = useState<GeneratedArtwork | null>(null)
  const [previousArtwork, setPreviousArtwork] = useState<GeneratedArtwork | null>(null)
  const [recentDesigns, setRecentDesigns] = useState<PrototypeDesignRecord[]>([])

  const [generating, setGenerating] = useState(false)
  const [polishing, setPolishing] = useState(false)
  const [undoCopy, setUndoCopy] = useState<{ headline: string; supportingText: string; ctaLabel: string } | null>(null)
  const [refining, setRefining] = useState(false)
  const [refineEdits, setRefineEdits] = useState<Partial<PrototypeBrief>>({})
  const [refinement, setRefinement] = useState<StudioRefinement>(emptyRefinement)
  const [refineSection, setRefineSection] = useState<string | undefined>(undefined)

  const [choosingPhoto, setChoosingPhoto] = useState(false)
  const [error, setError] = useState('')
  const [toastMessage, setToastMessage] = useState('')
  const [exportFormatId, setExportFormatId] = useState<PrototypeFormatId>('story-reel')
  const [exportCustomWidth, setExportCustomWidth] = useState(1080)
  const [exportCustomHeight, setExportCustomHeight] = useState(1920)
  const [exportCustomUse, setExportCustomUse] = useState<PhotoUse>('social')

  const photoInputRef = useRef<HTMLInputElement>(null)
  const referenceInputRef = useRef<HTMLInputElement>(null)
  const objectUrlsRef = useRef(new Set<string>())

  useLayoutEffect(() => {
    if (!setDashboardFocus) return
    setDashboardFocus(true)
    return () => setDashboardFocus(false)
  }, [setDashboardFocus])

  useEffect(() => {
    const selected = new URLSearchParams(window.location.search).get('tenant') || getActiveTenantId()
    setTenant(selected)
  }, [])

  useEffect(() => {
    const urls = objectUrlsRef.current
    return () => {
      urls.forEach(url => URL.revokeObjectURL(url))
      urls.clear()
    }
  }, [])

  useEffect(() => {
    if (!toastMessage) return
    const timer = window.setTimeout(() => setToastMessage(''), 3600)
    return () => window.clearTimeout(timer)
  }, [toastMessage])

  const fetchedBrand = useStudioBrand(connected ? tenant : '', connected ? 'design' : undefined, 'prototype')
  const brandLoading = connected && !initialBrand && !!tenant && !fetchedBrand.context && !fetchedBrand.error
  const brand = initialBrand ?? fetchedBrand.context

  const activeBrief: PrototypeBrief = refining ? { ...brief, ...refineEdits } : brief
  const format = resolvePrototypeFormat(activeBrief)
  const maxPhotos = maxPhotosForBrief(activeBrief)
  const layoutMeta = prototypeLayoutStyles.find(item => item.id === activeBrief.layoutStyle) ?? prototypeLayoutStyles[0]
  const paletteChoices = studioPaletteChoices(brand)

  const updateBrief = (changes: Partial<PrototypeBrief>) => {
    setError('')
    if (refining) {
      setRefineEdits(current => ({ ...current, ...changes }))
      return
    }
    setBrief(current => ({ ...current, ...changes }))
  }

  const registerLocalUrl = (file: File) => {
    const url = URL.createObjectURL(file)
    objectUrlsRef.current.add(url)
    return url
  }

  const resolvePolishedCopy = async (source: PrototypeBrief) => {
    const local = polishMarketingCopy({
      prompt: source.prompt,
      headline: source.headline,
      supportingText: source.supportingText,
      ctaLabel: source.ctaLabel,
    })
    const candidateHeadline = source.headline.trim() || local.headline
    const candidateSupport = source.supportingText.trim() || local.supportingText
    const candidateCta = source.ctaLabel.trim() || local.ctaLabel
    let fallbackNotice = ''

    if (connected && tenant && (candidateHeadline || candidateSupport)) {
      try {
        const response = await fetch(`/api/website-content/generate?tenant=${encodeURIComponent(tenant)}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            field: 'flyerContent',
            headline: candidateHeadline.slice(0, 100),
            supportingText: candidateSupport.slice(0, 240),
            ctaLabel: candidateCta.slice(0, 140),
          }),
        })
        if (response.ok) {
          const result = (await response.json()) as { content?: { headline?: unknown; supportingText?: unknown; ctaLabel?: unknown } }
          const content = result.content
          if (
            content &&
            typeof content.headline === 'string' &&
            typeof content.supportingText === 'string' &&
            typeof content.ctaLabel === 'string'
          ) {
            return {
              headline: content.headline,
              supportingText: content.supportingText,
              ctaLabel: content.ctaLabel,
              changed:
                content.headline !== source.headline.trim() ||
                content.supportingText !== source.supportingText.trim() ||
                content.ctaLabel !== source.ctaLabel.trim(),
              notice: '',
            }
          }
        } else if (response.status === 429) {
          fallbackNotice = 'AI Polish limit reached; used quick local cleanup.'
        } else if (response.status === 409) {
          fallbackNotice = 'No brand voice set yet; used quick local cleanup.'
        }
      } catch {
        // Fall back to local marketing copy cleanup when offline or unavailable.
      }
    }
    return { ...local, notice: fallbackNotice }
  }

  const handleDraftCopy = async () => {
    if (!activeBrief.prompt.trim()) {
      setError('Enter a brief first to draft copy.')
      return
    }
    setPolishing(true)
    setError('')
    try {
      const prior = { headline: activeBrief.headline, supportingText: activeBrief.supportingText, ctaLabel: activeBrief.ctaLabel }
      const drafted = draftCopyFromPrompt(activeBrief.prompt)
      const polished = await resolvePolishedCopy({
        ...activeBrief,
        headline: drafted.headline,
        supportingText: drafted.supportingText,
        ctaLabel: drafted.ctaLabel,
      })
      if (prior.headline || prior.supportingText || prior.ctaLabel) setUndoCopy(prior)
      updateBrief({
        headline: polished.headline,
        supportingText: polished.supportingText,
        ctaLabel: polished.ctaLabel,
      })
      setToastMessage(polished.notice || 'Copy drafted and polished. Review before generating.')
    } finally {
      setPolishing(false)
    }
  }

  const handlePolishCopy = async () => {
    if (polishing || generating) return
    if (!activeBrief.prompt.trim() && !activeBrief.headline.trim() && !activeBrief.supportingText.trim()) {
      setError('Add a brief, headline, or supporting text to polish.')
      return
    }
    setPolishing(true)
    setError('')
    try {
      const prior = { headline: activeBrief.headline, supportingText: activeBrief.supportingText, ctaLabel: activeBrief.ctaLabel }
      const polished = await resolvePolishedCopy(activeBrief)
      if (polished.changed) setUndoCopy(prior)
      updateBrief({
        headline: polished.headline,
        supportingText: polished.supportingText,
        ctaLabel: polished.ctaLabel,
      })
      setToastMessage(
        polished.notice ||
        (polished.changed ? 'Copy polished. Review before generating.' : 'Copy already looks clean.')
      )
    } finally {
      setPolishing(false)
    }
  }

  const addLocalPhotos = (files: Iterable<File>) => {
    const limit = maxPhotosForBrief(activeBrief)
    const incoming: PrototypePhoto[] = []
    let invalid = false
    for (const file of files) {
      if (!photoTypes.includes(file.type) || file.size === 0 || file.size > maxPhotoBytes) {
        invalid = true
        continue
      }
      incoming.push({
        id: crypto.randomUUID(),
        url: registerLocalUrl(file),
        title: file.name.replace(/\.[^.]+$/, '').trim().slice(0, 80) || 'Uploaded photo',
        source: 'upload',
      })
    }
    if (invalid) setError('Choose JPG, PNG, or WebP photos up to 4 MB.')
    if (!incoming.length) return
    const nextPhotos = limit === 1
      ? [incoming[0]]
      : [...activeBrief.photos, ...incoming].slice(0, limit)
    updateBrief({ photos: nextPhotos })
  }

  const handlePhotoUpload = (event: ChangeEvent<HTMLInputElement>) => {
    if (event.target.files) addLocalPhotos(event.target.files)
    event.target.value = ''
  }

  const handlePhotoPaste = (event: ClipboardEvent<HTMLDivElement>) => {
    const file = pastedImage(event.clipboardData)
    if (!file) return
    event.preventDefault()
    addLocalPhotos([file])
  }

  const handleReferenceFile = (file: File) => {
    if (!brandImageTypes.includes(file.type) || file.size === 0 || file.size > maxBrandImageBytes) {
      setError('Choose a JPG, PNG, or WebP reference image up to 4 MB.')
      return
    }
    updateBrief({
      reference: {
        id: crypto.randomUUID(),
        url: registerLocalUrl(file),
        title: file.name.replace(/\.[^.]+$/, '').trim().slice(0, 80) || 'Reference image',
        source: 'upload',
      },
    })
  }

  const handleReferenceUpload = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (file) handleReferenceFile(file)
    event.target.value = ''
  }

  const handleReferencePaste = (event: ClipboardEvent<HTMLDivElement>) => {
    const file = pastedImage(event.clipboardData)
    if (!file) return
    event.preventDefault()
    handleReferenceFile(file)
  }

  const movePhoto = (index: number, delta: -1 | 1) => {
    const target = index + delta
    if (target < 0 || target >= activeBrief.photos.length) return
    const next = [...activeBrief.photos]
    const currentItem = next[index]
    const swapItem = next[target]
    if (!currentItem || !swapItem) return
    next[index] = swapItem
    next[target] = currentItem
    updateBrief({ photos: next })
  }

  const generateArtwork = async (sourceBrief: PrototypeBrief, activeRefinement?: StudioRefinement, nextVariant = 0) => {
    const problems = validatePrototypeBrief(sourceBrief)
    if (problems.length) {
      setError(problems.join(' '))
      return
    }
    // If only the brief prompt was entered and Headline is empty, draft and polish copy in-place
    // first so the user reviews the exact wording before spending an image generation call.
    if (!sourceBrief.headline.trim() && sourceBrief.prompt.trim()) {
      setPolishing(true)
      setError('')
      try {
        const drafted = draftCopyFromPrompt(sourceBrief.prompt)
        const polished = await resolvePolishedCopy({
          ...sourceBrief,
          headline: drafted.headline,
          supportingText: drafted.supportingText,
          ctaLabel: drafted.ctaLabel,
        })
        setBrief(current => ({
          ...current,
          headline: polished.headline,
          supportingText: polished.supportingText,
          ctaLabel: polished.ctaLabel,
        }))
        setToastMessage(polished.notice || 'Copy drafted from your brief. Review it, then click Generate.')
      } finally {
        setPolishing(false)
      }
      return
    }

    setError('')
    setGenerating(true)
    setRefining(false)
    try {
      const rendered = await renderPrototypeArtwork({
        brief: sourceBrief,
        brand,
        refinement: activeRefinement,
        variant: nextVariant,
      })
      if (artwork) setPreviousArtwork(artwork)
      const nextArtwork: GeneratedArtwork = {
        dataUrl: rendered.dataUrl,
        width: rendered.width,
        height: rendered.height,
        effectiveLayout: rendered.effectiveLayout,
        snapshotKey: briefSnapshotKey(sourceBrief),
        brief: sourceBrief,
        variant: nextVariant,
      }
      setBrief(sourceBrief)
      setUndoCopy(null)
      setRefineEdits({})
      setRefinement(emptyRefinement)
      setRefineSection(undefined)
      setArtwork(nextArtwork)
      setStage('review')
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'The image could not be generated.')
    } finally {
      setGenerating(false)
    }
  }

  const handleApprove = () => {
    if (!artwork) return
    const resolvedFormat = resolvePrototypeFormat(artwork.brief)
    const record: PrototypeDesignRecord = {
      id: crypto.randomUUID(),
      title: artwork.brief.headline.trim() || 'Untitled image',
      dataUrl: artwork.dataUrl,
      width: artwork.width,
      height: artwork.height,
      formatLabel: resolvedFormat?.label ?? 'Custom',
      effectiveLayout: artwork.effectiveLayout,
      brief: artwork.brief,
      approved: true,
      createdAt: new Date().toISOString(),
    }
    setRecentDesigns(current => [record, ...current.filter(item => item.id !== record.id)].slice(0, 6))
    const alternate = prototypeFormatPresets.find(preset => preset.id !== artwork.brief.formatId)
    if (alternate) setExportFormatId(alternate.id)
    setStage('export')
  }

  const handleDownload = () => {
    if (!artwork) return
    const slug = (artwork.brief.headline.trim() || 'design')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 60) || 'design'
    const link = document.createElement('a')
    link.href = artwork.dataUrl
    link.download = `${slug}-${artwork.width}x${artwork.height}.png`
    link.click()
  }

  const handleCreateAnotherSize = async () => {
    if (!artwork) return
    const resizedBrief: PrototypeBrief = {
      ...artwork.brief,
      formatId: exportFormatId,
      customWidth: exportCustomWidth,
      customHeight: exportCustomHeight,
      customUse: exportCustomUse,
    }
    await generateArtwork(resizedBrief, undefined, artwork.variant)
  }

  const handleStartFromApprovedStyle = (record: PrototypeDesignRecord) => {
    setBrief({
      ...newPrototypeBrief(),
      formatId: record.brief.formatId,
      paletteKey: record.brief.paletteKey,
      includeLogo: record.brief.includeLogo,
      logoSize: record.brief.logoSize,
      reference: {
        id: record.id,
        url: record.dataUrl,
        title: record.title,
        source: 'past-design',
        layoutStyle: record.effectiveLayout,
      },
    })
    setArtwork(null)
    setPreviousArtwork(null)
    setStage('brief')
    setToastMessage(`Style reference set from “${record.title}”.`)
  }

  const refinePending =
    refining &&
    (Object.keys(refineEdits).length > 0 ||
      refinement.active.length > 0 ||
      Boolean(refinement.notes.trim()) ||
      refinement.freedom !== 'Moderate')

  const cancelRefine = () => {
    setRefining(false)
    setRefineEdits({})
    setRefinement(emptyRefinement)
    setRefineSection(undefined)
  }

  const handleBack = () => {
    if (stage === 'export') {
      setStage('review')
      return
    }
    if (stage === 'review') {
      setStage('brief')
      return
    }
    const query = tenant ? `?tenant=${encodeURIComponent(tenant)}` : ''
    window.location.href = `/dashboard/website-content/studio${query}`
  }

  const refineRow = (name: string, actionLabel: string, body: ReactNode, summaryText?: string) => {
    const expanded = refineSection === name
    return (
      <div style={{ ...stack, borderTop: `1px solid ${colors.borderLight}`, paddingBlock: spacing.sm }}>
        <div className={styles.actionRow} style={{ justifyContent: 'space-between' }}>
          <span style={typography.bodySmall}>{name}</span>
          <Button
            size="sm"
            variant="ghost"
            aria-expanded={expanded}
            aria-controls={`prototype-refine-${name}`}
            onClick={() => setRefineSection(expanded ? undefined : name)}
          >
            {actionLabel}
          </Button>
        </div>
        {summaryText && <span style={helperStyle}>{summaryText}</span>}
        <div id={`prototype-refine-${name}`} hidden={!expanded}>
          {expanded && <div style={stack}>{body}</div>}
        </div>
      </div>
    )
  }

  const wireframeSelector = (
    <div style={stack}>
      {activeBrief.reference && (
        <div className={styles.actionRow} style={{ justifyContent: 'space-between' }}>
          <span style={helperStyle}>Matching your style reference</span>
          <Button size="sm" variant="ghost" onClick={() => updateBrief({ reference: null })}>
            Use layout style instead
          </Button>
        </div>
      )}
      <div
        role="group"
        aria-label="Layout style"
        className={activeBrief.reference ? `${styles.wireframeGrid} ${styles.wireframeGridMuted}` : styles.wireframeGrid}
      >
        {prototypeLayoutStyles.map(option => {
          const selected = !activeBrief.reference && activeBrief.layoutStyle === option.id
          return (
            <ControlButton
              key={option.id}
              type="button"
              kind="card"
              selected={selected}
              aria-pressed={selected}
              className={styles.wireframeCard}
              onClick={() => {
                const limit = option.maxPhotos
                updateBrief({
                  layoutStyle: option.id,
                  reference: null,
                  photos: activeBrief.photos.slice(0, limit),
                })
              }}
            >
              <WireframeGraphic kind={option.id} />
              <span style={{ ...typography.bodySmall, fontWeight: selected ? typography.weightSemibold : typography.weightMedium }}>
                {option.label}
              </span>
            </ControlButton>
          )
        })}
      </div>
    </div>
  )

  const referenceControls = (
    <div className={styles.referenceZone} onPaste={handleReferencePaste}>
      <input
        ref={referenceInputRef}
        type="file"
        hidden
        accept={brandImageTypes.join(',')}
        onChange={handleReferenceUpload}
      />
      {activeBrief.reference ? (
        <SurfacePanel appearance="flat" tone="muted">
          <div className={styles.referencePreviewRow}>
            <div className={styles.referencePreviewMeta}>
              {/* eslint-disable-next-line @next/next/no-img-element -- Local or session-generated style reference preview. */}
              <img className={styles.referenceThumb} src={activeBrief.reference.url} alt={activeBrief.reference.title} />
              <div style={{ display: 'grid', gap: spacing.xs, minWidth: 0 }}>
                <strong style={{ ...typography.bodySmall, color: colors.text }}>{activeBrief.reference.title}</strong>
                <span style={helperStyle}>
                  {activeBrief.reference.source === 'past-design' ? 'Past design style' : 'Uploaded reference'}
                </span>
              </div>
            </div>
            <div className={styles.actionRow}>
              <Button size="sm" variant="secondary" onClick={() => referenceInputRef.current?.click()}>
                Replace
              </Button>
              <Button size="sm" variant="ghost" onClick={() => updateBrief({ reference: null })}>
                Remove
              </Button>
            </div>
          </div>
        </SurfacePanel>
      ) : (
        <div
          className={styles.referenceDrop}
          tabIndex={0}
          aria-label="Drop or paste a style reference image"
          onDragOver={event => event.preventDefault()}
          onDrop={event => {
            event.preventDefault()
            const file = event.dataTransfer.files[0]
            if (file) handleReferenceFile(file)
          }}
        >
          <span style={helperStyle}>Drop, paste, or upload an image to match its look.</span>
          <Button size="sm" variant="secondary" onClick={() => referenceInputRef.current?.click()}>
            Upload reference
          </Button>
        </div>
      )}
      {recentDesigns.length > 0 && (
        <div style={{ display: 'grid', gap: spacing.xs }}>
          <span style={typography.metadataLabel}>Or match a recent design</span>
          <div className={styles.recentStrip}>
            {recentDesigns.map(record => {
              const selected = activeBrief.reference?.id === record.id
              return (
                <ControlButton
                  key={record.id}
                  type="button"
                  kind="toggle"
                  selected={selected}
                  aria-pressed={selected}
                  className={styles.recentCard}
                  onClick={() =>
                    updateBrief({
                      reference: selected
                        ? null
                        : {
                            id: record.id,
                            url: record.dataUrl,
                            title: record.title,
                            source: 'past-design',
                            layoutStyle: record.effectiveLayout,
                          },
                    })
                  }
                >
                  {/* eslint-disable-next-line @next/next/no-img-element -- Session artwork thumbnail. */}
                  <img className={styles.recentThumb} src={record.dataUrl} alt="" />
                  <span className={styles.photoTitle}>{record.title}</span>
                </ControlButton>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )

  const photoControls = (
    <div style={stack} onPaste={handlePhotoPaste}>
      <input
        ref={photoInputRef}
        type="file"
        hidden
        multiple={maxPhotos > 1}
        accept={photoTypes.join(',')}
        onChange={handlePhotoUpload}
      />
      <div className={styles.actionRow} style={{ justifyContent: 'space-between' }}>
        <span style={helperStyle}>
          {activeBrief.layoutStyle === 'photo-collage'
            ? `${activeBrief.photos.length} of ${maxCollagePhotos} photos selected`
            : layoutMeta.photoHint}
        </span>
        {activeBrief.layoutStyle === 'photo-collage' && activeBrief.photos.length < 2 && (
          <Badge size="sm">2–4 recommended</Badge>
        )}
      </div>
      {activeBrief.photos.length > 0 && (
        <div className={styles.photoGrid}>
          {activeBrief.photos.map((photo, index) => (
            <div key={photo.id} className={styles.photoTile}>
              {/* eslint-disable-next-line @next/next/no-img-element -- Approved library or local preview photo. */}
              <img className={styles.photoThumb} src={photo.url} alt={photo.title} />
              <div className={styles.photoTileFooter}>
                <span className={styles.photoTitle} style={typography.bodySmall}>
                  {photo.title}
                </span>
                <div style={{ display: 'inline-flex', gap: spacing.xs, flexShrink: 0 }}>
                  {activeBrief.photos.length > 1 && index > 0 && (
                    <Button size="sm" variant="ghost" aria-label={`Move ${photo.title} earlier`} onClick={() => movePhoto(index, -1)}>
                      ←
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={`Remove ${photo.title}`}
                    onClick={() => updateBrief({ photos: activeBrief.photos.filter(item => item.id !== photo.id) })}
                  >
                    Remove
                  </Button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )

  const copyFields = (
    <div style={stack}>
      <Textarea
        label="Headline"
        rows={2}
        maxLength={100}
        value={activeBrief.headline}
        placeholder="Summer Rock Camp"
        onChange={event => updateBrief({ headline: event.target.value })}
      />
      <Textarea
        label="Supporting text"
        rows={2}
        maxLength={240}
        value={activeBrief.supportingText}
        placeholder="June 15–19 · Ages 8–14 · Early bird savings end May 1"
        onChange={event => updateBrief({ supportingText: event.target.value })}
      />
      <FieldGrid>
        <Input
          label="Call to action (optional)"
          maxLength={140}
          value={activeBrief.ctaLabel}
          placeholder="Save your spot"
          onChange={event => updateBrief({ ctaLabel: event.target.value })}
        />
        <Input
          label="Footer text (optional)"
          maxLength={140}
          value={activeBrief.footerText}
          placeholder="Dates, location, or website"
          onChange={event => updateBrief({ footerText: event.target.value })}
        />
      </FieldGrid>
      <div className={styles.actionRow}>
        <LoadingButton
          type="button"
          variant="secondary"
          size="sm"
          loading={polishing}
          loadingLabel="Polishing…"
          disabled={generating || (!activeBrief.prompt.trim() && !activeBrief.headline.trim() && !activeBrief.supportingText.trim())}
          onClick={() => void handlePolishCopy()}
        >
          <Sparkles size={15} aria-hidden="true" />
          Polish copy
        </LoadingButton>
        {undoCopy && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              updateBrief(undoCopy)
              setUndoCopy(null)
              setToastMessage('Original copy restored.')
            }}
          >
            Undo polish
          </Button>
        )}
      </div>
    </div>
  )

  const pageTitle =
    stage === 'export'
      ? 'Export design'
      : stage === 'review'
        ? artwork?.brief.headline.trim() || 'Image Editor'
        : 'New Image'

  const backLabel =
    stage === 'export'
      ? 'Back to Image Editor'
      : stage === 'review'
        ? 'Back to brief'
        : 'Back to Studio'

  return (
    <div className={studioStyles.light}>
      <main className={studioStyles.shell}>
        <PageHeader
          onBack={handleBack}
          backLabel={backLabel}
          reserveBreadcrumbSpace={false}
          title={pageTitle}
          right={
            stage === 'export' && artwork ? (
              <div className={styles.actionRow}>
                <Button variant="secondary" onClick={() => setStage('brief')}>
                  New Image
                </Button>
                <Button onClick={handleDownload}>Download PNG</Button>
              </div>
            ) : stage === 'review' && artwork ? (
              <Button variant="ghost" onClick={() => setStage('brief')}>
                Edit brief
              </Button>
            ) : undefined
          }
        />

        {error && (
          <div style={{ marginBottom: spacing.lg }}>
            <Notice variant="error">{error}</Notice>
          </div>
        )}

        {brandLoading ? (
          <div className={styles.briefColumn}>
            <LoadingSkeleton label="Loading Image Studio" variant="cards" rows={3} />
          </div>
        ) : stage === 'brief' ? (
          <div className={styles.briefColumn}>
            <DenseSectionPanel title="Brief and copy" headingLevel="h2" contentStyle={sectionStack}>
              <div style={stack}>
                <Textarea
                  label="What are you creating?"
                  rows={3}
                  maxLength={1000}
                  value={brief.prompt}
                  placeholder="Describe what you want to promote, who it is for, and the mood you want…"
                  onChange={event => updateBrief({ prompt: event.target.value })}
                />
                <div className={styles.actionRow}>
                  <LoadingButton
                    type="button"
                    variant="secondary"
                    size="sm"
                    loading={polishing}
                    loadingLabel="Drafting…"
                    disabled={generating || !brief.prompt.trim()}
                    onClick={() => void handleDraftCopy()}
                  >
                    <Sparkles size={15} aria-hidden="true" />
                    Draft copy
                  </LoadingButton>
                </div>
              </div>
              <div style={{ borderTop: `1px solid ${colors.borderLight}`, paddingTop: spacing.lg }}>
                {copyFields}
              </div>
            </DenseSectionPanel>

            <DenseSectionPanel title="Size" headingLevel="h2" contentStyle={sectionStack}>
              <div role="group" aria-label="Image size" className={styles.formatGrid}>
                {prototypeFormatPresets.map(preset => {
                  const selected = brief.formatId === preset.id
                  return (
                    <ControlButton
                      key={preset.id}
                      type="button"
                      kind="card"
                      selected={selected}
                      aria-pressed={selected}
                      className={styles.formatCard}
                      onClick={() => updateBrief({ formatId: preset.id })}
                    >
                      <div className={styles.formatTop}>
                        <span style={{ ...typography.bodySmall, fontWeight: typography.weightSemibold }}>{preset.label}</span>
                        <FormatRatioBox width={preset.width} height={preset.height} />
                      </div>
                      <span style={{ ...typography.metadataLabel, color: colors.textSecondary }}>
                        {preset.width} × {preset.height}
                      </span>
                    </ControlButton>
                  )
                })}
                <ControlButton
                  type="button"
                  kind="card"
                  selected={brief.formatId === 'custom'}
                  aria-pressed={brief.formatId === 'custom'}
                  className={styles.formatCard}
                  onClick={() => updateBrief({ formatId: 'custom' })}
                >
                  <div className={styles.formatTop}>
                    <span style={{ ...typography.bodySmall, fontWeight: typography.weightSemibold }}>Custom</span>
                  </div>
                  <span style={{ ...typography.metadataLabel, color: colors.textSecondary }}>Any pixels</span>
                </ControlButton>
              </div>
              {brief.formatId === 'custom' && (
                <div style={stack}>
                  <FieldGrid>
                    <Input
                      label="Width (px)"
                      type="number"
                      min={minFlyerEdge}
                      max={maxFlyerEdge}
                      value={brief.customWidth || ''}
                      onChange={event => updateBrief({ customWidth: Number(event.target.value) })}
                    />
                    <Input
                      label="Height (px)"
                      type="number"
                      min={minFlyerEdge}
                      max={maxFlyerEdge}
                      value={brief.customHeight || ''}
                      onChange={event => updateBrief({ customHeight: Number(event.target.value) })}
                    />
                  </FieldGrid>
                  <Select
                    label="Use this image for"
                    value={brief.customUse}
                    onChange={event => {
                      const chosen = photoUses.find(option => option.value === event.target.value)
                      if (chosen) updateBrief({ customUse: chosen.value })
                    }}
                  >
                    {photoUses.map(use => (
                      <option key={use.value} value={use.value}>
                        {use.label}
                      </option>
                    ))}
                  </Select>
                </div>
              )}
            </DenseSectionPanel>

            <DenseSectionPanel title="Visual direction" headingLevel="h2" contentStyle={sectionStack}>
              <div style={stack}>
                <span style={typography.label}>Layout style</span>
                {wireframeSelector}
              </div>
              <div style={{ ...stack, borderTop: `1px solid ${colors.borderLight}`, paddingTop: spacing.lg }}>
                <span style={typography.label}>Style reference (optional)</span>
                {referenceControls}
              </div>
            </DenseSectionPanel>

            <DenseSectionPanel
              title="Photos"
              headingLevel="h2"
              contentStyle={sectionStack}
              actions={
                <div className={styles.actionRow}>
                  {connected && tenant && (
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={!format || (maxPhotos > 1 && activeBrief.photos.length >= maxPhotos)}
                      onClick={() => setChoosingPhoto(true)}
                    >
                      Choose from library
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={!format || (maxPhotos > 1 && activeBrief.photos.length >= maxPhotos)}
                    onClick={() => photoInputRef.current?.click()}
                  >
                    {activeBrief.photos.length && maxPhotos === 1 ? 'Replace photo' : 'Upload photo'}
                  </Button>
                </div>
              }
            >
              {photoControls}
            </DenseSectionPanel>

            <DenseSectionPanel title="Brand" headingLevel="h2" contentStyle={sectionStack}>
              {paletteChoices.length > 0 && (
                <PalettePicker
                  brand={brand}
                  selectedKey={brief.paletteKey}
                  onSelect={paletteKey => updateBrief({ paletteKey })}
                />
              )}
              <div style={stack}>
                <Checkbox
                  label="Include school logo"
                  checked={brief.includeLogo}
                  onChange={event => updateBrief({ includeLogo: event.target.checked })}
                />
                {brief.includeLogo && (
                  <Tabs
                    compact
                    variant="prominent"
                    ariaLabel="Logo size"
                    items={[...logoSizes]}
                    activeKey={brief.logoSize}
                    onChange={key => updateBrief({ logoSize: key as PrototypeLogoSize })}
                  />
                )}
              </div>
            </DenseSectionPanel>

            <div className={styles.actionRow} style={{ justifyContent: 'flex-end' }}>
              <LoadingButton
                size="lg"
                loading={generating}
                loadingLabel="Creating design…"
                onClick={() => void generateArtwork(brief, undefined, 0)}
              >
                Generate
              </LoadingButton>
            </div>
          </div>
        ) : stage === 'review' && artwork ? (
          <div className={styles.reviewCanvas}>
            <div className={styles.artworkFrame} aria-busy={generating}>
              {generating ? (
                <LoadingSkeleton label="Updating design" variant="cards" rows={1} />
              ) : (
                // eslint-disable-next-line @next/next/no-img-element -- Locally rendered canvas data URL preview.
                <img className={styles.artworkImage} src={artwork.dataUrl} alt={artwork.brief.headline || 'Generated design'} />
              )}
            </div>
            <div className={styles.actionRow} style={{ justifyContent: 'center' }}>
              <span style={{ ...typography.helper, color: colors.textSecondary }}>
                {resolvePrototypeFormat(artwork.brief)?.label ?? 'Custom'} · {artwork.width} × {artwork.height}
              </span>
              <Badge size="sm">
                {prototypeLayoutStyles.find(item => item.id === artwork.effectiveLayout)?.label ?? artwork.effectiveLayout}
              </Badge>
            </div>
            <div className={styles.actionRow} style={{ justifyContent: 'center' }}>
              <Button
                variant="secondary"
                size="lg"
                aria-haspopup="dialog"
                disabled={generating}
                onClick={() => {
                  setRefineEdits({})
                  setRefinement(emptyRefinement)
                  setRefineSection(undefined)
                  setRefining(true)
                }}
              >
                Refine
              </Button>
              <Button size="lg" disabled={generating} onClick={handleApprove}>
                Approve design
              </Button>
            </div>
            {previousArtwork && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setArtwork(previousArtwork)
                  setBrief(previousArtwork.brief)
                  setPreviousArtwork(null)
                  setToastMessage('Previous design restored.')
                }}
              >
                Restore previous
              </Button>
            )}

            <SlidePanel isOpen={refining} onClose={cancelRefine} width={mobile ? '100%' : 'min(40vw, 26rem)'} overlayOpacity={0.08}>
              <SlidePanelHeader title="Refine design" onClose={cancelRefine} />
              <SlidePanelContent density="compact" tone="default" style={{ overflowWrap: 'anywhere' }}>
                <RefinementComposer
                  value={{
                    ...refinement,
                    palette: paletteChoices.find(option => option.key === activeBrief.paletteKey),
                  }}
                  brand={brand}
                  onChange={({ palette, ...changes }) => {
                    setRefinement(changes)
                    if (palette?.key !== activeBrief.paletteKey) {
                      updateBrief({ paletteKey: palette?.key })
                    }
                  }}
                />
                <div style={{ borderTop: `1px solid ${colors.border}` }}>
                  {refineRow('Content', 'Edit', copyFields)}
                  {refineRow(
                    'Layout style',
                    'Change',
                    wireframeSelector,
                    activeBrief.reference
                      ? `Matching ${activeBrief.reference.title}`
                      : prototypeLayoutStyles.find(item => item.id === activeBrief.layoutStyle)?.label,
                  )}
                  {refineRow('Style reference', 'Change', referenceControls, activeBrief.reference?.title)}
                  {refineRow(
                    'Photos',
                    'Manage',
                    <div style={stack}>
                      <div className={styles.actionRow}>
                        {connected && tenant && (
                          <Button size="sm" variant="secondary" onClick={() => setChoosingPhoto(true)}>
                            Choose from library
                          </Button>
                        )}
                        <Button size="sm" variant="secondary" onClick={() => photoInputRef.current?.click()}>
                          Upload photo
                        </Button>
                      </div>
                      {photoControls}
                    </div>,
                    activeBrief.photos.length ? `${activeBrief.photos.length} attached` : undefined,
                  )}
                  {refineRow(
                    'Logo',
                    'Adjust',
                    <div style={stack}>
                      <Checkbox
                        label="Include school logo"
                        checked={activeBrief.includeLogo}
                        onChange={event => updateBrief({ includeLogo: event.target.checked })}
                      />
                      {activeBrief.includeLogo && (
                        <Tabs
                          compact
                          variant="prominent"
                          ariaLabel="Logo size"
                          items={[...logoSizes]}
                          activeKey={activeBrief.logoSize}
                          onChange={key => updateBrief({ logoSize: key as PrototypeLogoSize })}
                        />
                      )}
                    </div>,
                  )}
                </div>
              </SlidePanelContent>
              <SlidePanelActionBar isMobile={mobile}>
                <div className={styles.actionRow} style={{ width: '100%' }}>
                  <LoadingButton
                    loading={generating}
                    loadingLabel="Updating…"
                    disabled={!refinePending}
                    onClick={() =>
                      void generateArtwork(
                        activeBrief,
                        refinement,
                        refinement.freedom === 'Reimagine' ? artwork.variant + 1 : artwork.variant,
                      )
                    }
                  >
                    Regenerate
                  </LoadingButton>
                  <Button variant="ghost" onClick={cancelRefine}>
                    Cancel
                  </Button>
                </div>
              </SlidePanelActionBar>
            </SlidePanel>
          </div>
        ) : stage === 'export' && artwork ? (
          <div className={styles.exportGrid}>
            <div className={styles.reviewCanvas}>
              <div className={styles.artworkFrame}>
                {/* eslint-disable-next-line @next/next/no-img-element -- Approved canvas export preview. */}
                <img className={styles.artworkImage} src={artwork.dataUrl} alt={artwork.brief.headline || 'Approved design'} />
              </div>
              <span style={{ ...typography.helper, color: colors.textSecondary }}>
                {resolvePrototypeFormat(artwork.brief)?.label ?? 'Custom'} · {artwork.width} × {artwork.height}
              </span>
            </div>

            <div style={sectionStack}>
              <DenseSectionPanel title="Create another size" headingLevel="h2" contentStyle={sectionStack}>
                <div role="group" aria-label="Target size" className={styles.formatGrid}>
                  {prototypeFormatPresets.map(preset => {
                    const selected = exportFormatId === preset.id
                    return (
                      <ControlButton
                        key={preset.id}
                        type="button"
                        kind="card"
                        selected={selected}
                        aria-pressed={selected}
                        className={styles.formatCard}
                        onClick={() => setExportFormatId(preset.id)}
                      >
                        <div className={styles.formatTop}>
                          <span style={{ ...typography.bodySmall, fontWeight: typography.weightSemibold }}>{preset.label}</span>
                          <FormatRatioBox width={preset.width} height={preset.height} />
                        </div>
                        <span style={{ ...typography.metadataLabel, color: colors.textSecondary }}>
                          {preset.width} × {preset.height}
                        </span>
                      </ControlButton>
                    )
                  })}
                  <ControlButton
                    type="button"
                    kind="card"
                    selected={exportFormatId === 'custom'}
                    aria-pressed={exportFormatId === 'custom'}
                    className={styles.formatCard}
                    onClick={() => setExportFormatId('custom')}
                  >
                    <span style={{ ...typography.bodySmall, fontWeight: typography.weightSemibold }}>Custom</span>
                    <span style={{ ...typography.metadataLabel, color: colors.textSecondary }}>Any pixels</span>
                  </ControlButton>
                </div>
                {exportFormatId === 'custom' && (
                  <div style={stack}>
                    <FieldGrid>
                      <Input
                        label="Width (px)"
                        type="number"
                        min={minFlyerEdge}
                        max={maxFlyerEdge}
                        value={exportCustomWidth || ''}
                        onChange={event => setExportCustomWidth(Number(event.target.value))}
                      />
                      <Input
                        label="Height (px)"
                        type="number"
                        min={minFlyerEdge}
                        max={maxFlyerEdge}
                        value={exportCustomHeight || ''}
                        onChange={event => setExportCustomHeight(Number(event.target.value))}
                      />
                    </FieldGrid>
                    <Select
                      label="Use this image for"
                      value={exportCustomUse}
                      onChange={event => {
                        const chosen = photoUses.find(option => option.value === event.target.value)
                        if (chosen) setExportCustomUse(chosen.value)
                      }}
                    >
                      {photoUses.map(use => (
                        <option key={use.value} value={use.value}>
                          {use.label}
                        </option>
                      ))}
                    </Select>
                  </div>
                )}
                <div>
                  <LoadingButton loading={generating} loadingLabel="Generating…" onClick={() => void handleCreateAnotherSize()}>
                    Create another size
                  </LoadingButton>
                </div>
              </DenseSectionPanel>

              {recentDesigns[0] && (
                <DenseSectionPanel title="Reuse this style" headingLevel="h2" contentStyle={stack}>
                  <p style={helperStyle}>Start another image using this layout and palette as a style reference.</p>
                  <div>
                    <Button variant="secondary" onClick={() => handleStartFromApprovedStyle(recentDesigns[0])}>
                      Create new image in this style
                    </Button>
                  </div>
                </DenseSectionPanel>
              )}
            </div>
          </div>
        ) : null}

        {choosingPhoto && connected && tenant && format && (
          <StudentPhotoPicker
            tenant={tenant}
            portrait={format.height > format.width}
            keepFullFrame
            requestedUse={format.use}
            onClose={() => setChoosingPhoto(false)}
            onChoose={({ url, title }) => {
              const limit = maxPhotosForBrief(activeBrief)
              const entry: PrototypePhoto = { id: crypto.randomUUID(), url, title, source: 'library' }
              const nextPhotos = limit === 1 ? [entry] : [...activeBrief.photos, entry].slice(0, limit)
              updateBrief({ photos: nextPhotos })
              setChoosingPhoto(false)
            }}
          />
        )}

        <Toast visible={Boolean(toastMessage)} message={toastMessage} />
      </main>
    </div>
  )
}
