'use client'

import { useContext, useEffect, useLayoutEffect, useRef, useState, type ChangeEvent, type ClipboardEvent, type CSSProperties } from 'react'
import { Copy, Download, Share2, Sparkle, Sparkles } from 'lucide-react'
import { DashboardFocusContext } from '@/components/layout/DashboardFocusContext'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Checkbox } from '@/components/ui/Checkbox'
import { ControlButton } from '@/components/ui/ControlButton'
import { DenseSectionPanel } from '@/components/ui/DenseSectionPanel'
import { FieldGrid } from '@/components/ui/FieldGrid'
import { Input } from '@/components/ui/Input'
import { LoadingButton } from '@/components/ui/LoadingButton'
import { LoadingSkeleton, SkeletonBlock } from '@/components/ui/LoadingSkeleton'
import { Notice } from '@/components/ui/Notice'
import { PageHeader } from '@/components/ui/PageHeader'
import { SectionTitle } from '@/components/ui/SectionTitle'
import { SurfacePanel } from '@/components/ui/SurfacePanel'
import { Textarea } from '@/components/ui/Textarea'
import { Toast } from '@/components/ui/Toast'
import { Select } from '@/components/ui/Select'
import { paletteStrip } from '@/lib/brand-book'
import { brandImageTypes, type BrandPalette, maxBrandImageBytes, type BrandContext } from '@/lib/brand-portal'
import { pastedImage } from '@/lib/clipboard-image'
import { maxFlyerEdge, minFlyerEdge } from '@/lib/flyer-formats'
import {
  imagePaletteSettings,
  imageSchemeShortlist,
  briefSnapshotKey,
  draftCopyFromPrompt,
  maxCollagePhotos,
  maxPhotosForBrief,
  newPrototypeBrief,
  prototypeFormatPresets,
  prototypeLayoutStyles,
  renderPrototypeArtwork,
  requiredPhotosForBrief,
  resolvePrototypeFormat,
  validatePrototypeBrief,
  type PrototypeBrief,
  type PrototypeDesignRecord,
  type PrototypeFormatId,
  type PrototypeLayoutStyle,
  type PrototypePhoto,
} from '@/lib/studio-image-prototype'
import type { Artwork as GeneratedArtwork } from '@/lib/studio-edit-session'
import { studioPaletteChoices } from '@/lib/studio-refinement'
import { maxPhotoBytes, photoTypes, photoUses, type PhotoUse } from '@/lib/student-photos'
import { getActiveTenantId } from '@/lib/tenant'
import { colors, interaction, radius, spacing, typography } from '@/lib/tokens'
import { SlidePanel } from '@/components/ui/SlidePanel'
import { SlidePanelHeader } from '@/components/ui/SlidePanelHeader'
import { SlidePanelContent } from '@/components/ui/SlidePanelContent'
import { useStudioBrand } from './StudioBrandReferences'
import SelectiveEditor from './SelectiveEditor'
import StudentPhotoPicker from './StudentPhotoPicker'
import studioStyles from './studio.module.css'
import styles from './ImageStudioPrototype.module.css'

type PrototypeStage = 'brief' | 'review' | 'export'

const stack = { display: 'grid', gap: spacing.md, minWidth: 0 } as const
function SchemeStrip({ choice }: { choice: BrandPalette }) {
  return <span aria-hidden style={{ display: 'flex', width: '100%', height: spacing.xl, overflow: 'hidden',
    borderRadius: radius.sm, border: `1px solid ${colors.borderLight}` }}>
    {paletteStrip(choice).map(({ hex, share }, index) =>
      <span key={index} style={{ flex: share, background: hex }} />)}
  </span>
}

const sectionStack = { display: 'grid', gap: spacing.lg, minWidth: 0 } as const
const helperStyle = { margin: 0, color: colors.textSecondary, ...typography.bodySmall } as const

const starterCopies = [
  {
    id: 'camp',
    label: 'Camp',
    headline: 'Summer camp enrollment is open',
    supportingText: 'Week-long sessions for ages 8–14. Small groups, hands-on practice, and a Friday showcase.',
    ctaLabel: 'Save a spot',
  },
  {
    id: 'trial',
    label: 'Trial lesson',
    headline: 'Start with a trial lesson',
    supportingText: 'Meet an instructor, try the instrument, and find the right weekly class time.',
    ctaLabel: 'Book a trial',
  },
  {
    id: 'recital',
    label: 'Recital',
    headline: 'Spring recital showcase',
    supportingText: 'Join us to celebrate student performances. Families and guests are welcome.',
    ctaLabel: 'Reserve seats',
  },
  {
    id: 'promo',
    label: 'Promo',
    headline: 'Save on your first month',
    supportingText: 'New students who enroll this month receive a reduced first-month rate.',
    ctaLabel: 'Claim the offer',
  },
  {
    id: 'closure',
    label: 'Announcement',
    headline: 'Schedule update',
    supportingText: 'No lessons on Monday for the holiday. Regular classes resume Tuesday.',
    ctaLabel: '',
  },
] as const

const imageExtensionPattern = /\.(jpe?g|png|webp)$/i

function describeInvalidImage(file: File, maxBytes: number, label: string): string | null {
  const validType = photoTypes.includes(file.type) || (!file.type && imageExtensionPattern.test(file.name))
  if (!validType) {
    const ext = file.name.includes('.') ? file.name.split('.').pop()?.toUpperCase() : file.type || 'unknown'
    return `“${file.name}” (${ext}) is not supported. Choose a JPG, PNG, or WebP ${label}.`
  }
  if (file.size === 0) {
    return `“${file.name}” appears to be empty.`
  }
  if (file.size > maxBytes) {
    const mb = (file.size / (1024 * 1024)).toFixed(1)
    const maxMb = Math.round(maxBytes / (1024 * 1024))
    return `“${file.name}” is ${mb} MB. Choose a ${label} up to ${maxMb} MB.`
  }
  return null
}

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
  const setDashboardFocus = useContext(DashboardFocusContext)

  const [tenant, setTenant] = useState('')
  const [stage, setStage] = useState<PrototypeStage>('brief')
  const [brief, setBrief] = useState<PrototypeBrief>(newPrototypeBrief)
  const [selectedFormatIds, setSelectedFormatIds] = useState<PrototypeFormatId[]>(['ig-feed'])
  const [directionMode, setDirectionMode] = useState<'layout' | 'reference'>('layout')
  const [retryFeedback, setRetryFeedback] = useState('')
  const [editing, setEditing] = useState(false)
  const [artwork, setArtwork] = useState<GeneratedArtwork | null>(null)
  const [generatedSet, setGeneratedSet] = useState<GeneratedArtwork[]>([])
  const [previousArtwork, setPreviousArtwork] = useState<GeneratedArtwork | null>(null)
  const [recentDesigns, setRecentDesigns] = useState<PrototypeDesignRecord[]>([])

  const [storedReferences, setStoredReferences] = useState<Pick<PrototypeDesignRecord, 'id' | 'title' | 'dataUrl' | 'effectiveLayout'>[]>([])
  const references = [...recentDesigns, ...storedReferences].slice(0, 6)
  const [generating, setGenerating] = useState(false)
  const [generatingStatus, setGeneratingStatus] = useState('Creating your design…')
  const [generatingRatio, setGeneratingRatio] = useState(4 / 5)
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [polishing, setPolishing] = useState(false)
  const [polishError, setPolishError] = useState('')
  const [photoError, setPhotoError] = useState('')
  const [referenceError, setReferenceError] = useState('')
  const [undoCopy, setUndoCopy] = useState<{ headline: string; supportingText: string; ctaLabel: string } | null>(null)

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
  const draftIdRef = useRef('')

  useLayoutEffect(() => {
    if (!setDashboardFocus) return
    setDashboardFocus(true)
    return () => setDashboardFocus(false)
  }, [setDashboardFocus])

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const selected = params.get('tenant') || getActiveTenantId()
    setTenant(selected)
    const draftParam = params.get('draft')
    draftIdRef.current = draftParam && /^[0-9a-f-]{36}$/i.test(draftParam) ? draftParam : crypto.randomUUID()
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

  useEffect(() => {
    if (!connected || !tenant) return
    const controller = new AbortController()
    void fetch(`/api/website-content/assets?tenant=${encodeURIComponent(tenant)}&recent=designs`, { signal: controller.signal, cache: 'no-store' })
      .then(async response => {
        if (!response.ok) throw new Error()
        const { designs } = await response.json() as { designs: { id: string; layout: PrototypeDesignRecord['effectiveLayout']; createdAt: string; url: string }[] }
        if (controller.signal.aborted) return
        setStoredReferences(designs.map(item => ({
          id: item.id, dataUrl: item.url, effectiveLayout: item.layout,
          title: new Date(item.createdAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }),
        })))
      })
      .catch(() => { if (!controller.signal.aborted) setReferenceError('Could not load recent designs.') })
    return () => controller.abort()
  }, [connected, tenant])

  const fetchedBrand = useStudioBrand(connected ? tenant : '', connected ? 'design' : undefined, 'prototype')
  const brandLoading = connected && !initialBrand && !!tenant && !fetchedBrand.context && !fetchedBrand.error
  const brand = initialBrand ?? fetchedBrand.context

  const activeBrief = brief
  const format = resolvePrototypeFormat(activeBrief)
  const maxPhotos = maxPhotosForBrief(activeBrief)
  const requiredPhotos = requiredPhotosForBrief(activeBrief)
  const showPhotos =
    directionMode === 'reference' ||
    (activeBrief.layoutStyle !== 'solid-type' && activeBrief.layoutStyle !== 'graphic-vector')
  const layoutMeta = prototypeLayoutStyles.find(item => item.id === activeBrief.layoutStyle) ?? prototypeLayoutStyles[0]
  const schemes = studioPaletteChoices(brand)
  const visibleSchemes = imageSchemeShortlist(schemes)
  const selectedScheme = schemes.find(item => item.key === brief.paletteKey)

  const updateBrief = (changes: Partial<PrototypeBrief>) => {
    setError('')
    setBrief(current => ({ ...current, ...changes }))
  }

  const registerLocalUrl = (file: File) => {
    const url = URL.createObjectURL(file)
    objectUrlsRef.current.add(url)
    return url
  }

  const callPolishApi = async (source: PrototypeBrief): Promise<
    | { ok: true; headline: string; supportingText: string; ctaLabel: string; changed: boolean }
    | { ok: false; error: string }
  > => {
    const drafted = !source.headline.trim() && !source.supportingText.trim()
      ? draftCopyFromPrompt(source.prompt)
      : null
    const candidateHeadline = (source.headline.trim() || drafted?.headline || '').slice(0, 100)
    const candidateSupport = (source.supportingText.trim() || drafted?.supportingText || '').slice(0, 240)
    const candidateCta = (source.ctaLabel.trim() || drafted?.ctaLabel || '').slice(0, 140)

    if (!candidateHeadline && !candidateSupport) {
      return { ok: false, error: 'Add a brief, headline, or supporting text to polish.' }
    }
    if (!connected || !tenant) {
      return { ok: false, error: 'Connect a school account to run AI Polish.' }
    }
    try {
      const response = await fetch(`/api/website-content/generate?tenant=${encodeURIComponent(tenant)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          field: 'flyerContent',
          mode: 'marketing',
          headline: candidateHeadline,
          supportingText: candidateSupport,
          ctaLabel: candidateCta,
        }),
      })
      const result = (await response.json().catch(() => null)) as {
        error?: unknown
        content?: { headline?: unknown; supportingText?: unknown; ctaLabel?: unknown }
      } | null
      if (!response.ok) {
        const message = typeof result?.error === 'string' && result.error.trim()
          ? result.error
          : 'AI Polish could not finish. Try again.'
        return { ok: false, error: message }
      }
      const content = result?.content
      if (
        !content ||
        typeof content.headline !== 'string' ||
        typeof content.supportingText !== 'string' ||
        typeof content.ctaLabel !== 'string'
      ) {
        return { ok: false, error: 'AI Polish returned an unexpected reply. Try again.' }
      }
      return {
        ok: true,
        headline: content.headline,
        supportingText: content.supportingText,
        ctaLabel: content.ctaLabel,
        changed:
          content.headline !== source.headline.trim() ||
          content.supportingText !== source.supportingText.trim() ||
          content.ctaLabel !== source.ctaLabel.trim(),
      }
    } catch {
      return { ok: false, error: 'Could not reach AI Polish. Check your connection and try again.' }
    }
  }

  const handlePolishCopy = async () => {
    if (polishing || generating) return
    if (!activeBrief.prompt.trim() && !activeBrief.headline.trim() && !activeBrief.supportingText.trim()) {
      setPolishError('Add a brief, headline, or supporting text to polish.')
      return
    }
    setPolishing(true)
    setPolishError('')
    setError('')
    try {
      const prior = { headline: activeBrief.headline, supportingText: activeBrief.supportingText, ctaLabel: activeBrief.ctaLabel }
      const result = await callPolishApi(activeBrief)
      if (!result.ok) {
        // If headline/supporting were empty, still draft from the prompt so the admin sees starting copy immediately.
        if (!activeBrief.headline.trim() && !activeBrief.supportingText.trim() && activeBrief.prompt.trim()) {
          const drafted = draftCopyFromPrompt(activeBrief.prompt)
          updateBrief({
            headline: drafted.headline,
            supportingText: drafted.supportingText,
            ctaLabel: drafted.ctaLabel,
          })
        }
        setPolishError(result.error)
        return
      }
      if (result.changed) setUndoCopy(prior)
      updateBrief({
        headline: result.headline,
        supportingText: result.supportingText,
        ctaLabel: result.ctaLabel,
      })
      setToastMessage(result.changed ? 'Copy polished. Review before generating.' : 'Copy already looks clean.')
    } finally {
      setPolishing(false)
    }
  }

  const addLocalPhotos = (files: Iterable<File>) => {
    const limit = maxPhotosForBrief(activeBrief)
    const incoming: PrototypePhoto[] = []
    const problems: string[] = []
    for (const file of files) {
      const reason = describeInvalidImage(file, maxPhotoBytes, 'photo')
      if (reason) {
        problems.push(reason)
        continue
      }
      incoming.push({
        id: crypto.randomUUID(),
        url: registerLocalUrl(file),
        title: file.name.replace(/\.[^.]+$/, '').trim().slice(0, 80) || 'Uploaded photo',
        source: 'upload',
      })
    }
    if (problems.length) {
      const message = problems.join(' ')
      setPhotoError(message)
      setError(message)
    } else {
      setPhotoError('')
    }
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
    const reason = describeInvalidImage(file, maxBrandImageBytes, 'reference image')
    if (reason) {
      setReferenceError(reason)
      setError(reason)
      return
    }
    setReferenceError('')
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

  const toggleFormatId = (formatId: PrototypeFormatId) => {
    setSelectedFormatIds(current => {
      if (current.includes(formatId)) {
        if (current.length === 1) return current
        const next = current.filter(id => id !== formatId)
        updateBrief({ formatId: next[0] })
        return next
      }
      const next = [...current, formatId]
      updateBrief({ formatId: next[0] })
      return next
    })
  }

  const generateArtwork = async (
    sourceBrief: PrototypeBrief,
    nextVariant = 0,
    formatIdsOverride?: PrototypeFormatId[],
    variation?: GeneratedArtwork,
  ) => {
    const targetFormatIds = formatIdsOverride?.length
      ? formatIdsOverride
      : selectedFormatIds.length
        ? selectedFormatIds
        : [sourceBrief.formatId]
    const primaryBrief: PrototypeBrief = {
      ...sourceBrief,
      formatId: targetFormatIds[0],
      ...( !sourceBrief.headline.trim() && sourceBrief.prompt.trim()
        ? draftCopyFromPrompt(sourceBrief.prompt)
        : {} ),
    }
    const problems = validatePrototypeBrief(primaryBrief)
    if (problems.length) {
      setError(problems.join(' '))
      return
    }
    if (!primaryBrief.headline.trim()) {
      setError('Enter a headline before generating.')
      return
    }

    const readUrlAsDataUrl = async (url: string): Promise<string | undefined> => {
      if (!url) return undefined
      if (url.startsWith('data:image/')) return url
      try {
        const res = await fetch(url)
        const blob = await res.blob()
        return await new Promise<string | undefined>((resolve, reject) => {
          const reader = new FileReader()
          reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : undefined)
          reader.onerror = () => reject(new Error('Could not read reference image.'))
          reader.readAsDataURL(blob)
        })
      } catch {
        return undefined
      }
    }

    const firstFormat = resolvePrototypeFormat(primaryBrief)
    setGeneratingRatio(firstFormat ? firstFormat.width / Math.max(1, firstFormat.height) : 4 / 5)
    setGeneratingStatus(
      targetFormatIds.length > 1
        ? `Creating ${targetFormatIds.length} sizes…`
        : artwork
          ? 'Refining your design…'
          : 'Creating your design…',
    )
    setError('')
    setGenerating(true)
    setStage('review')
    try {
      let maxMissing = 0
      let completedCount = 0
      let topEdgeWarning = false
      const renderedItems: GeneratedArtwork[] = []

      if (connected && tenant) {
        const preparedPhotos: string[] = []
        for (const photo of primaryBrief.photos) {
          if (photo.source === 'upload') {
            const encoded = await readUrlAsDataUrl(photo.url)
            if (!encoded) {
              setStage('brief')
              setError(`Could not read “${photo.title}”. Try uploading it again.`)
              return
            }
            preparedPhotos.push(encoded)
          } else {
            preparedPhotos.push(photo.url)
          }
        }
        const styleReferenceDataUrl = variation ? variation.dataUrl :
          directionMode === 'reference' && primaryBrief.reference
            ? await readUrlAsDataUrl(primaryBrief.reference.url)
            : undefined
        if (!variation && directionMode === 'reference' && primaryBrief.reference && !styleReferenceDataUrl) {
          throw new Error('Could not load the selected reference. Choose another design.')
        }
        const scheme = schemes.find(item => item.key === primaryBrief.paletteKey)
        if (primaryBrief.paletteKey && !scheme) throw new Error('This color scheme has changed. Choose a scheme again.')
        const { background: bgHex, accent: accentHex } = imagePaletteSettings(scheme)
        const currentDraftId = draftIdRef.current || crypto.randomUUID()
        draftIdRef.current = currentDraftId
        const combinedPrompt = primaryBrief.prompt.trim()

        let primaryStyleRef: string | undefined
        for (let index = 0; index < targetFormatIds.length; index += 1) {
          const fmtId = targetFormatIds[index]
          const formatBrief: PrototypeBrief = { ...primaryBrief, formatId: fmtId }
          const resolvedFormat = resolvePrototypeFormat(formatBrief)
          if (!resolvedFormat) {
            throw new Error('Choose a valid size between 128 and 4,096 pixels per side.')
          }
          const isAdaptation = index > 0 && !!primaryStyleRef
          if (targetFormatIds.length > 1) {
            setGeneratingStatus(
              isAdaptation
                ? `Adapting size ${index + 1} of ${targetFormatIds.length} (${resolvedFormat.width}×${resolvedFormat.height})…`
                : `Creating primary design (1 of ${targetFormatIds.length})…`,
            )
          }
          const response = await fetch(`/api/website-content/flyer?tenant=${encodeURIComponent(tenant)}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              action: 'artwork',
              paletteKey: scheme?.key,
              kind: 'design',
              draftId: currentDraftId,
              requestId: crypto.randomUUID(),
              output: {
                platform: 'custom',
                width: resolvedFormat.width,
                height: resolvedFormat.height,
                use: resolvedFormat.use,
              },
              title: formatBrief.headline.trim(),
              supportingText: formatBrief.supportingText.trim(),
              cta: formatBrief.ctaLabel.trim(),
              location: formatBrief.footerText.trim(),
              prompt: isAdaptation
                ? `${combinedPrompt}\nAdapt the attached primary design faithfully to ${resolvedFormat.width}×${resolvedFormat.height} — keep the same panel side, colors, fonts, button style, accent placement and photo framing.`.trim()
                : combinedPrompt,
              layoutStyle: directionMode === 'layout' ? formatBrief.layoutStyle : undefined,
              styleReference: isAdaptation ? primaryStyleRef : styleReferenceDataUrl,
              adaptLayout: isAdaptation ? true : undefined,
              photos: preparedPhotos,
              photo: preparedPhotos[0],
              permission: true,
              includeLogo: formatBrief.includeLogo,
              logoSize: formatBrief.logoSize,
              current: bgHex || accentHex
                ? { flyerBackgroundColor: bgHex, flyerAccentColor: accentHex }
                : undefined,
            }),
          })
          const payload = (await response.json().catch(() => null)) as {
            error?: unknown
            image?: unknown
            master?: unknown
            logoReserve?: unknown
            reviewTopEdge?: unknown
          } | null
          if (!response.ok || typeof payload?.image !== 'string') {
            throw new Error(
              typeof payload?.error === 'string' && payload.error.trim()
                ? payload.error
                : 'The AI artwork could not be generated. Please try again.',
            )
          }
          if (index === 0) {
            primaryStyleRef = payload.image
          }
          completedCount += 1
          if (targetFormatIds.length > 1) {
            setGeneratingStatus(`Creating ${targetFormatIds.length} sizes (${completedCount}/${targetFormatIds.length} ready)…`)
          }
          if (payload.reviewTopEdge) topEdgeWarning = true
          renderedItems.push({
            dataUrl: payload.image,
            draftId: currentDraftId,
            master: typeof payload.master === 'string' ? payload.master : undefined,
            logoReserve: typeof payload.logoReserve === 'number' ? payload.logoReserve : undefined,
            width: resolvedFormat.width,
            height: resolvedFormat.height,
            effectiveLayout: formatBrief.layoutStyle === 'auto' ? 'solid-type' : formatBrief.layoutStyle,
            snapshotKey: briefSnapshotKey(formatBrief),
            brief: formatBrief,
            variant: nextVariant,
          })
        }
      } else {
        for (const fmtId of targetFormatIds) {
          const formatBrief: PrototypeBrief = { ...primaryBrief, formatId: fmtId }
          const rendered = await renderPrototypeArtwork({
            brief: formatBrief,
            brand,
            variant: nextVariant,
          })
          if (rendered.missingPhotoCount > maxMissing) maxMissing = rendered.missingPhotoCount
          renderedItems.push({
            dataUrl: rendered.dataUrl,
            width: rendered.width,
            height: rendered.height,
            effectiveLayout: rendered.effectiveLayout,
            snapshotKey: briefSnapshotKey(formatBrief),
            brief: formatBrief,
            variant: nextVariant,
          })
        }
      }

      if (artwork) setPreviousArtwork(artwork)
      setBrief(primaryBrief)
      setUndoCopy(null)
      setGeneratedSet(variation ? generatedSet.map(item => item === variation ? renderedItems[0] : item) : renderedItems)
      setArtwork(renderedItems[0])
      setStage('review')
      if (topEdgeWarning) {
        setToastMessage('Generated. Review the top edge around the logo before approving.')
      } else if (maxMissing > 0) {
        setToastMessage(
          maxMissing === 1
            ? 'One selected photo could not load in this preview.'
            : `${maxMissing} selected photos could not load in this preview.`,
        )
      }
    } catch (failure) {
      if (!artwork) setStage('brief')
      setError(failure instanceof Error ? failure.message : 'The image could not be generated.')
    } finally {
      setGenerating(false)
    }
  }

  const replaceVersion = (next: GeneratedArtwork, others: GeneratedArtwork[] = []) => {
    setGeneratedSet(items => items.map(item => item === artwork ? next : others.find(other => other.brief.formatId === item.brief.formatId) ?? item))
    setArtwork(next)
    setBrief(next.brief)
    setEditing(false)
  }

  async function saveReference(record: PrototypeDesignRecord) {
    const image = new Image()
    image.src = record.dataUrl
    await image.decode()
    const canvas = document.createElement('canvas')
    const ratio = Math.min(1, 1200 / Math.max(image.width, image.height))
    canvas.width = Math.round(image.width * ratio)
    canvas.height = Math.round(image.height * ratio)
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error()
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
    const body = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.9))
    if (!body) throw new Error()
    const response = await fetch(`/api/website-content/assets?tenant=${encodeURIComponent(tenant)}`, {
      method: 'POST', headers: { 'Content-Type': 'image/jpeg', 'x-studio-reference': record.effectiveLayout }, body,
    })
    if (!response.ok) throw new Error()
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
    if (connected && tenant) {
      const usesLibrary = [artwork, artwork.original].some(item => item?.brief.photos.some(photo => photo.source === 'library')) ||
        artwork.edits?.some(edit => edit.kind === 'photo' && edit.photo.source === 'library')
      if (usesLibrary) setToastMessage('Designs with student library photos stay in this session.')
      else void saveReference(record).catch(() => setToastMessage('Design approved. Its reference could only be kept for this session.'))
    }
    const alternate = prototypeFormatPresets.find(preset => preset.id !== artwork.brief.formatId)
    if (alternate) setExportFormatId(alternate.id)
    setStage('export')
  }

  const downloadItem = (item: GeneratedArtwork) => {
    const ext = item.dataUrl.startsWith('data:image/jpeg') ? 'jpg' : 'png'
    const slug = (item.brief.headline.trim() || 'design')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 60) || 'design'
    const link = document.createElement('a')
    link.href = item.dataUrl
    link.download = `${slug}-${item.width}x${item.height}.${ext}`
    link.click()
  }

  const handleDownload = () => {
    if (!artwork) return
    downloadItem(artwork)
  }

  const handleDownloadAll = () => {
    generatedSet.forEach((item, index) => {
      window.setTimeout(() => downloadItem(item), index * 180)
    })
    setToastMessage(`Downloading ${generatedSet.length} images.`)
  }

  const handleShare = async () => {
    if (!artwork) return
    try {
      const response = await fetch(artwork.dataUrl)
      const blob = await response.blob()
      const ext = blob.type === 'image/jpeg' ? 'jpg' : 'png'
      const file = new File([blob], `design-${artwork.width}x${artwork.height}.${ext}`, { type: blob.type || 'image/png' })
      if (typeof navigator !== 'undefined' && typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
        await navigator.share({
          files: [file],
          title: artwork.brief.headline.trim() || 'New design',
          text: [artwork.brief.headline, artwork.brief.supportingText, artwork.brief.ctaLabel].filter(Boolean).join('\n'),
        })
        return
      }
    } catch (failure) {
      if (failure instanceof Error && failure.name === 'AbortError') return
    }
    downloadItem(artwork)
    setToastMessage('Image downloaded — ready to post or share.')
  }

  const handleCopyCaption = async () => {
    if (!artwork) return
    const caption = [
      artwork.brief.headline.trim(),
      artwork.brief.supportingText.trim(),
      artwork.brief.ctaLabel.trim(),
      artwork.brief.footerText.trim(),
    ].filter(Boolean).join('\n\n')
    try {
      await navigator.clipboard.writeText(caption)
      setToastMessage('Caption copied — ready to paste into Instagram.')
    } catch {
      setError('Could not copy caption. Select and copy your text manually.')
    }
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
    await generateArtwork(resizedBrief, artwork.variant, [exportFormatId])
  }

  const handleStartFromApprovedStyle = (record: PrototypeDesignRecord) => {
    setDirectionMode('reference')
    setSelectedFormatIds([record.brief.formatId])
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
    setGeneratedSet([])
    setPreviousArtwork(null)
    setStage('brief')
    setToastMessage(`Style reference set from “${record.title}”.`)
  }

  const wireframeSelector = (
    <div
      role="group"
      aria-label="Layout style"
      className={styles.wireframeGrid}
    >
      {prototypeLayoutStyles.map(option => {
        const selected = directionMode === 'layout' && activeBrief.layoutStyle === option.id
        return (
          <ControlButton
            key={option.id}
            type="button"
            kind="card"
            selected={selected}
            aria-pressed={selected}
            disabled={directionMode !== 'layout'}
            className={styles.wireframeCard}
            onClick={() => {
              const limit = option.maxPhotos
              setDirectionMode('layout')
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
  )

  const referenceDisabled = directionMode !== 'reference'
  const referenceControls = (
    <div className={styles.referenceZone} onPaste={referenceDisabled ? undefined : handleReferencePaste}>
      <input
        ref={referenceInputRef}
        type="file"
        hidden
        disabled={referenceDisabled}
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
              <Button size="sm" variant="secondary" disabled={referenceDisabled} onClick={() => referenceInputRef.current?.click()}>
                Replace
              </Button>
              <Button size="sm" variant="ghost" disabled={referenceDisabled} onClick={() => updateBrief({ reference: null })}>
                Remove
              </Button>
            </div>
          </div>
        </SurfacePanel>
      ) : (
        <div
          className={styles.referenceDrop}
          tabIndex={referenceDisabled ? -1 : 0}
          aria-label="Drop or paste a style reference image"
          onDragOver={event => {
            if (!referenceDisabled) event.preventDefault()
          }}
          onDrop={event => {
            if (referenceDisabled) return
            event.preventDefault()
            const file = event.dataTransfer.files[0]
            if (file) handleReferenceFile(file)
          }}
        >
          <span style={helperStyle}>Drop, paste, or upload an image to match its look.</span>
          <Button size="sm" variant="secondary" disabled={referenceDisabled} onClick={() => referenceInputRef.current?.click()}>
            Upload reference
          </Button>
        </div>
      )}
      {references.length === 0 && (
        <span style={helperStyle}>
          Approved designs appear here for reuse as style references.
        </span>
      )}
      {referenceError && <Notice variant="error">{referenceError}</Notice>}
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
        {requiredPhotos > 0 && activeBrief.photos.length < requiredPhotos && (
          <Badge size="sm">
            {requiredPhotos >= 2 ? `Required (${requiredPhotos}–${maxCollagePhotos} photos)` : 'Required'}
          </Badge>
        )}
      </div>
      {photoError && <Notice variant="error">{photoError}</Notice>}
      {activeBrief.photos.length > 0 && (
        <div style={stack}>
          {activeBrief.photos.map((photo, index) => (
            <SurfacePanel key={photo.id} appearance="flat" tone="muted">
              <div className={styles.referencePreviewRow}>
                <div className={styles.referencePreviewMeta}>
                  {/* eslint-disable-next-line @next/next/no-img-element -- Approved library or local preview photo. */}
                  <img className={styles.referenceThumb} src={photo.url} alt={photo.title} />
                  <div style={{ display: 'grid', gap: spacing.xs, minWidth: 0 }}>
                    <strong style={{ ...typography.bodySmall, color: colors.text }}>{photo.title}</strong>
                    <span style={helperStyle}>
                      {photo.source === 'library' ? 'Library photo' : 'Uploaded photo'}
                    </span>
                  </div>
                </div>
                <div className={styles.actionRow}>
                  {activeBrief.photos.length > 1 && index > 0 && (
                    <Button size="sm" variant="ghost" aria-label={`Move ${photo.title} earlier`} onClick={() => movePhoto(index, -1)}>
                      Move up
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
            </SurfacePanel>
          ))}
        </div>
      )}
      {connected && (
        <span style={helperStyle}>
          All photos uploaded are approved to be used in the AI image service.
        </span>
      )}
    </div>
  )

  const copyFields = (
    <div style={stack}>
      <Select
        label="Use a starter message (optional)"
        value=""
        onChange={event => {
          const example = starterCopies.find(item => item.id === event.target.value)
          if (!example) return
          setPolishError('')
          setUndoCopy(null)
          updateBrief({
            headline: example.headline,
            supportingText: example.supportingText,
            ctaLabel: example.ctaLabel,
          })
        }}
      >
        <option value="">Choose an option…</option>
        {starterCopies.map(example => (
          <option key={example.id} value={example.id}>
            {example.label}
          </option>
        ))}
      </Select>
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
      {polishError && <Notice variant="error">{polishError}</Notice>}
    </div>
  )

  const pageTitle =
    stage === 'export'
      ? 'Export design'
      : stage === 'review'
        ? artwork?.brief.headline.trim() || 'Image Editor'
        : 'New Image'

  const breadcrumbs = [
    { label: 'Studio', href: `/dashboard/website-content/studio${tenant ? `?tenant=${encodeURIComponent(tenant)}` : ''}` },
    ...(stage === 'brief' ? [] : [{ label: 'New Image', onClick: () => { setEditing(false); setStage('brief') } }]),
    ...(stage === 'export' ? [{ label: artwork?.brief.headline.trim() || 'Image Editor', onClick: () => setStage('review') }] : []),
  ]

  return (
    <div className={studioStyles.light}>
      <main className={studioStyles.shell}>
        <PageHeader
          breadcrumbs={breadcrumbs}
          title={pageTitle}
          right={
            stage === 'export' && artwork ? (
              <div className={styles.actionRow}>
                <Button variant="secondary" onClick={() => setStage('brief')}>
                  New Image
                </Button>
                <Button onClick={handleDownload}>Download PNG</Button>
              </div>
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
            <DenseSectionPanel
              title={<SectionTitle as="h2" variant="section" style={{ marginBottom: 0 }}>Copy</SectionTitle>}
              contentStyle={sectionStack}
            >
              {copyFields}
            </DenseSectionPanel>

            <DenseSectionPanel
              title={<SectionTitle as="h2" variant="section" style={{ marginBottom: 0 }}>Visual direction</SectionTitle>}
              contentStyle={sectionStack}
            >
      {references.length > 0 && (
        <div style={{ display: 'grid', gap: spacing.xs }}>
          <span style={typography.metadataLabel}>Recent designs · Use as reference</span>
          <div className={styles.recentStrip}>
            {references.map(record => {
              const selected = activeBrief.reference?.id === record.id
              return (
                <ControlButton
                  key={record.id}
                  type="button"
                  kind="toggle"
                  selected={selected}
                  aria-pressed={selected}

                  className={styles.recentCard}
                  onClick={() => {
                    setDirectionMode('reference')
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
                  }}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element -- Approved artwork thumbnail. */}
                  <img className={styles.recentThumb} src={record.dataUrl} alt="" />
                  <span className={styles.photoTitle}>{record.title}</span>
                </ControlButton>
              )
            })}
          </div>
        </div>
      )}
              <div role="radiogroup" aria-label="Choose visual direction" className={styles.directionGrid}>
                <div
                  className={`${styles.directionOption} ${directionMode === 'layout' ? styles.directionOptionSelected : styles.directionOptionDisabled}`}
                >
                  <label className={styles.radioHeader}>
                    <input
                      type="radio"
                      name="visual-direction"
                      className={styles.radioInput}
                      checked={directionMode === 'layout'}
                      onChange={() => {
                        setDirectionMode('layout')
                        if (activeBrief.reference) updateBrief({ reference: null })
                      }}
                    />
                    <span style={{ ...typography.label, color: colors.text }}>Choose a layout style</span>
                  </label>
                  {wireframeSelector}
                </div>
                <div
                  className={`${styles.directionOption} ${directionMode === 'reference' ? styles.directionOptionSelected : styles.directionOptionDisabled}`}
                >
                  <label className={styles.radioHeader}>
                    <input
                      type="radio"
                      name="visual-direction"
                      className={styles.radioInput}
                      checked={directionMode === 'reference'}
                      onChange={() => setDirectionMode('reference')}
                    />
                    <span style={{ ...typography.label, color: colors.text }}>Match a style reference</span>
                  </label>
                  {referenceControls}
                </div>
              </div>
              <div style={{ display: 'grid', gap: spacing.xs, borderTop: `1px solid ${colors.borderLight}`, paddingTop: spacing.lg }}>
                <Textarea
                  label="Visual direction and mood (optional)"
                  rows={2}
                  maxLength={1000}
                  value={brief.prompt}
                  placeholder="e.g. Warm sunlit studio room, welcoming for young beginners, clean editorial feel…"
                  onChange={event => updateBrief({ prompt: event.target.value })}
                />
                <span style={helperStyle}>
                  Helps Studio decide on visual direction, mood, lighting, and audience.
                </span>
              </div>
            </DenseSectionPanel>

            {showPhotos && (
              <DenseSectionPanel
                title={
                  <SectionTitle as="h2" variant="section" style={{ marginBottom: 0 }}>
                    {requiredPhotos >= 2
                      ? `Photos (required: ${requiredPhotos}–${maxCollagePhotos})`
                      : requiredPhotos === 1
                        ? 'Photos (required)'
                        : 'Photos (optional)'}
                  </SectionTitle>
                }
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
            )}

            <DenseSectionPanel
              title={<SectionTitle as="h2" variant="section" style={{ marginBottom: 0 }}>Size</SectionTitle>}
              contentStyle={sectionStack}
              actions={
                selectedFormatIds.length > 1 ? (
                  <Badge size="sm">{selectedFormatIds.length} sizes selected</Badge>
                ) : undefined
              }
            >
              <div role="group" aria-label="Image sizes" className={styles.formatGrid}>
                {prototypeFormatPresets.map(preset => {
                  const selected = selectedFormatIds.includes(preset.id)
                  return (
                    <ControlButton
                      key={preset.id}
                      type="button"
                      kind="card"
                      selected={selected}
                      aria-pressed={selected}
                      className={styles.formatCard}
                      onClick={() => toggleFormatId(preset.id)}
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
                  selected={selectedFormatIds.includes('custom')}
                  aria-pressed={selectedFormatIds.includes('custom')}
                  className={styles.formatCard}
                  onClick={() => toggleFormatId('custom')}
                >
                  <div className={styles.formatTop}>
                    <span style={{ ...typography.bodySmall, fontWeight: typography.weightSemibold }}>Custom</span>
                  </div>
                  <span style={{ ...typography.metadataLabel, color: colors.textSecondary }}>Any pixels</span>
                </ControlButton>
              </div>
              {selectedFormatIds.includes('custom') && (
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

            <DenseSectionPanel
              title={<SectionTitle as="h2" variant="section" style={{ marginBottom: 0 }}>Brand</SectionTitle>}
              actions={schemes.length > 0 && <Button variant="secondary" size="sm" onClick={() => setPaletteOpen(true)}>
                {selectedScheme ? 'Change color scheme' : 'Choose color scheme'}
              </Button>}
              contentStyle={sectionStack}
            >
              {selectedScheme && <div style={{ display: 'grid', gap: spacing.sm }}>
                <span style={typography.label}>{selectedScheme.name}</span>
                <SchemeStrip choice={selectedScheme} />
              </div>}
              <SlidePanel isOpen={paletteOpen} onClose={() => setPaletteOpen(false)} width="min(100vw, 26rem)">
                <SlidePanelHeader title="Color schemes" onClose={() => setPaletteOpen(false)} />
                <SlidePanelContent tone="default" density="compact">
                  <ControlButton kind="row" aria-pressed={!selectedScheme} selected={!selectedScheme}
                    onClick={() => { updateBrief({ paletteKey: undefined }); setPaletteOpen(false) }}>
                    Automatic
                  </ControlButton>
                  {visibleSchemes.map(choice => {
                    const selected = selectedScheme?.key === choice.key
                    return <ControlButton kind="toggle" key={choice.key} selected={selected} aria-pressed={selected}
                      aria-label={choice.name} style={{ display: 'grid', width: '100%', textAlign: 'left', gap: spacing.sm, justifyContent: 'stretch' }}
                      onClick={() => { updateBrief({ paletteKey: choice.key }); setPaletteOpen(false) }}>
                      <span>{choice.name}</span>
                      <SchemeStrip choice={choice} />
                    </ControlButton>
                  })}
                </SlidePanelContent>
              </SlidePanel>
              <Checkbox
                label="Include school logo"
                checked={brief.includeLogo}
                onChange={event => updateBrief({ includeLogo: event.target.checked })}
              />
            </DenseSectionPanel>

            <div className={styles.actionRow} style={{ justifyContent: 'flex-end' }}>
              <LoadingButton
                size="lg"
                loading={generating}
                loadingLabel={generatingStatus}
                onClick={() => void generateArtwork(brief, 0)}
              >
                {selectedFormatIds.length > 1 ? `Generate ${selectedFormatIds.length} sizes` : 'Generate'}
              </LoadingButton>
            </div>
          </div>
        ) : stage === 'review' && generating ? (
          <div className={styles.reviewCanvas}>
            <div className={styles.artworkFrame} aria-busy="true">
              <div
                className={studioStyles.generationFrame}
                style={{
                  position: 'relative',
                  width: `min(100%, calc(58dvh * ${generatingRatio}))`,
                  maxWidth: '32rem',
                  '--art-ratio': generatingRatio,
                  '--glow': interaction.selected,
                  '--shine': colors.surface,
                } as CSSProperties}
              >
                <SkeletonBlock height="100%" />
                <p className={studioStyles.generationLabel}>{generatingStatus}</p>
                <div className={studioStyles.lightSweep} aria-hidden="true">
                  <Sparkle size={20} fill="currentColor" />
                  <Sparkle size={12} fill="currentColor" />
                  <Sparkle size={16} fill="currentColor" />
                </div>
              </div>
            </div>
            <span style={helperStyle}>
              Applying your school colors, typography, and logo. Usually takes about 30 seconds per size.
            </span>
          </div>
        ) : stage === 'review' && editing && artwork ? (
          <SelectiveEditor source={artwork} sizes={generatedSet} tenant={connected ? tenant : ''} brand={brand}
            upload={file => {
              const reason = describeInvalidImage(file, maxPhotoBytes, 'photo')
              if (reason) throw new Error(reason)
              return { id: crypto.randomUUID(), url: registerLocalUrl(file), title: file.name, source: 'upload' }
            }}
            onCancel={() => setEditing(false)} onSave={replaceVersion} />
        ) : stage === 'review' && artwork ? (
          <div className={styles.reviewCanvas}>
            {generatedSet.length > 1 && (
              <div role="group" aria-label="Generated sizes" className={styles.actionRow} style={{ justifyContent: 'center' }}>
                {generatedSet.map(item => {
                  const selected = item.brief.formatId === artwork.brief.formatId
                  const label = resolvePrototypeFormat(item.brief)?.label ?? 'Custom'
                  return (
                    <ControlButton
                      key={item.brief.formatId}
                      type="button"
                      kind="toggle"
                      selected={selected}
                      aria-pressed={selected}
                      onClick={() => setArtwork(item)}
                    >
                      {label} · {item.width} × {item.height}
                    </ControlButton>
                  )
                })}
              </div>
            )}
            <div className={styles.artworkFrame}>
              {/* eslint-disable-next-line @next/next/no-img-element -- Locally rendered canvas or generated artwork preview. */}
              <img className={styles.artworkImage} src={artwork.dataUrl} alt={artwork.brief.headline || 'Generated design'} />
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
              <Button variant="secondary" onClick={() => setEditing(true)}>Edit design</Button>
              <Button variant="secondary" onClick={handleDownload}>
                <Download size={16} aria-hidden="true" />
                Download
              </Button>
              {generatedSet.length > 1 && (
                <Button variant="secondary" onClick={handleDownloadAll}>
                  <Download size={16} aria-hidden="true" />
                  Download all ({generatedSet.length})
                </Button>
              )}
              <Button variant="secondary" onClick={() => void handleShare()}>
                <Share2 size={16} aria-hidden="true" />
                Share
              </Button>
              <Button variant="ghost" onClick={() => void handleCopyCaption()}>
                <Copy size={16} aria-hidden="true" />
                Copy caption
              </Button>
            </div>
            <p style={helperStyle}>Create one AI variation of this size using the current design as a reference. This uses one image generation.</p>
            <div className={styles.feedbackRow}>
              <Input
                label="What should change?"
                value={retryFeedback}
                placeholder="e.g. Make the headline bigger, try a darker background…"
                onChange={event => setRetryFeedback(event.target.value)}
              />
              <LoadingButton
                variant="secondary"
                loading={generating}
                loadingLabel="Trying again…"
                onClick={() => {
                  const updatedBrief = retryFeedback.trim()
                    ? { ...artwork.brief, prompt: `${artwork.brief.prompt.trim()}\nFeedback: ${retryFeedback.trim()}`.trim() }
                    : artwork.brief
                  void generateArtwork(updatedBrief, artwork.variant + 1, [artwork.brief.formatId], artwork)
                  setRetryFeedback('')
                }}
              >
                Create variation
              </LoadingButton>
            </div>
            <div className={styles.actionRow} style={{ justifyContent: 'center' }}>
              <Button variant="secondary" size="lg" disabled={generating} onClick={() => setStage('brief')}>
                Back to brief
              </Button>
              <Button size="lg" disabled={generating} onClick={handleApprove}>
                Approve design
              </Button>
            </div>
            {artwork.original && (
              <Button variant="ghost" size="sm" onClick={() => { if (artwork.original) replaceVersion(artwork.original) }}>
                Restore original
              </Button>
            )}
            {previousArtwork && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setGeneratedSet(items => items.some(item => item.brief.formatId === previousArtwork.brief.formatId)
                    ? items.map(item => item.brief.formatId === previousArtwork.brief.formatId ? previousArtwork : item)
                    : [previousArtwork])
                  setArtwork(previousArtwork)
                  setBrief(previousArtwork.brief)
                  setPreviousArtwork(null)
                  setToastMessage('Previous design restored.')
                }}
              >
                Restore previous
              </Button>
            )}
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
