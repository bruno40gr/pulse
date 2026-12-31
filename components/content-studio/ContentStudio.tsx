'use client'

import { useContext, useEffect, useLayoutEffect, useRef, useState, type ChangeEvent, type ReactNode, type CSSProperties } from 'react'
import { Sparkle, CalendarDays, Clock, Frame, LayoutTemplate, Megaphone, Newspaper, Link as LinkIcon, ArrowLeft, Guitar, Drum, Mic, NotebookPen } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { LoadingButton } from '@/components/ui/LoadingButton'
import { ControlButton } from '@/components/ui/ControlButton'
import { ConfirmActionButton } from '@/components/ui/ConfirmActionButton'
import { ActionConfirmation } from '@/components/ui/ActionConfirmation'
import { SectionTitle } from '@/components/ui/SectionTitle'
import { DenseSectionPanel } from '@/components/ui/DenseSectionPanel'
import { Notice } from '@/components/ui/Notice'
import { Select } from '@/components/ui/Select'
import { EmptyState } from '@/components/ui/EmptyState'
import { SurfacePanel } from '@/components/ui/SurfacePanel'
import { Badge } from '@/components/ui/Badge'
import { LoadingSkeleton, SkeletonBlock } from '@/components/ui/LoadingSkeleton'
import { Input } from '@/components/ui/Input'
import { Textarea } from '@/components/ui/Textarea'
import { PageHeader } from '@/components/ui/PageHeader'
import { DashboardFocusContext } from '@/components/layout/DashboardFocusContext'
import { colors, interaction, motion, spacing, typography } from '@/lib/tokens'
import { canonicalCommunityUrl } from '@/lib/community-posts'
import { anotherSizeDraft, articleCover, contentKinds, newStudioDraft, nextDesignVersion, placements, publishErrors, studioSteps, studioStepErrors, safeCta, eventThemes, eventTreatment, eventTimes, posterLogoFilter, websiteStatus, supportsFlyer, type StudioDraft } from '@/lib/content-studio'
import LocationField from './LocationField'
import ArticlePolishField from './ArticlePolishField'
import SuggestWithAi from './SuggestWithAi'
import StudioBrandReferences, { useStudioBrand } from './StudioBrandReferences'
import { hasGeneratedDesign, isApprovedDesign, studioArtworkNeedsRegeneration } from '@/lib/studio-composition'
import EventFlyerEditor from './EventFlyerEditor'
import FlyerTemplatePicker from './FlyerTemplatePicker'
import ReferenceTemplateEditor, { generateReferenceTemplate, type StudioLayoutBatch, type TemplateEditorSave } from './ReferenceTemplateEditor'
import StudioTemplateReferences, { type TemplateSource } from './StudioTemplateReferences'
import FlyerCanvas from './FlyerCanvas'
import { flyerUsageUrl } from '@/lib/headliner-flyer'
import { flyerFormat, flyerPlatforms, instagramFeedFlyerOutput, maxFlyerEdge, minFlyerEdge, websiteOutputFor, type FlyerOutput } from '@/lib/flyer-formats'
import { flyerTemplates, isFlyerTemplate, maxDesignTemplateNameLength, newDesignTemplate, templateCategories } from '@/lib/flyer-templates'
import { brandPortalUrl, type BrandContext } from '@/lib/brand-portal'
import { templateLibrary } from '@/lib/studio-library'
import StudentPhotoPicker from './StudentPhotoPicker'
import { maxPhotoBytes, photoCropId, photoLibraryUrl, photoPaths, photoTypes, photoUses, type PhotoUse } from '@/lib/student-photos'
import { pastedImage } from '@/lib/clipboard-image'
import { getActiveTenantId } from '@/lib/tenant'
import { websiteViews, type WebsiteViewKind } from '@/lib/work-area-navigation'
import { loadVideoProjects, videoEditorHref, type VideoProject } from '@/lib/video-studio-library'
import styles from './studio.module.css'

const icons = [CalendarDays, Clock, Megaphone, Newspaper, LinkIcon]
const storageKey = 'pulse-content-studio-prototype-v1'
type StudioSection = 'designs' | 'newDesign' | 'templates' | 'createTemplate' | 'editor' | 'reviewTemplate' | 'export'
// A template is the saved output; the uploaded image it comes from is an input in the create flow.
type TemplateSession = { template: StudioDraft; source?: TemplateSource; reference?: StudioDraft['templateReference']; review?: StudioLayoutBatch }
const studioTitles: Record<StudioSection, string> = { designs: 'Studio', newDesign: 'New Image', templates: 'New Image', createTemplate: 'Create template', editor: 'Image Editor', reviewTemplate: 'Review template', export: 'Export design' }

export default function ContentStudio({ connected = false, contentKind, startNewImage = false }: { connected?: boolean; contentKind?: WebsiteViewKind; startNewImage?: boolean }) {
  const [items, setItems] = useState<StudioDraft[]>([])
  const [videos, setVideos] = useState<VideoProject[]>([])
  const [videoError, setVideoError] = useState('')
  const [draft, setDraft] = useState<StudioDraft | null>(null)
  const [studioSection, setStudioSection] = useState<StudioSection>(startNewImage ? 'newDesign' : 'designs')
  const [step, setStep] = useState(0)
  const [ready, setReady] = useState(false)
  const [recovered, setRecovered] = useState(false)
  const [busy, setBusy] = useState(false)
  const [choosingPhoto, setChoosingPhoto] = useState(false)
  const [templateSession, setTemplateSession] = useState<TemplateSession | null>(null)
  const [templateWorking, setTemplateWorking] = useState(false)
  const [generatingTemplate, setGeneratingTemplate] = useState(false)
  const [savingReference, setSavingReference] = useState(false)
  const [exportDesign, setExportDesign] = useState<StudioDraft | null>(null)
  // Templates stay readable before a design is open; the picker still previews itself
  // against a draft, so give it a neutral one rather than hiding the library.
  const [libraryDraft] = useState<StudioDraft>(() => newStudioDraft('design'))
  const [exportOutput, setExportOutput] = useState<FlyerOutput | null>(null)
  const [flyerPhotoPreview, setFlyerPhotoPreview] = useState<string | null>(null)
  const [uploadingPhoto, setUploadingPhoto] = useState(false)
  const [operation, setOperation] = useState<'approve' | 'save' | 'download' | null>(null)
  const [refining, setRefining] = useState(false)
  const [retry, setRetry] = useState<'save' | 'approve' | null>(null)
  const [generatingDesign, setGeneratingDesign] = useState(false)
  const printArtworkRef = useRef<HTMLDivElement>(null)
  const newDesignBaseline = useRef<StudioDraft | null>(null)
  const directEditor = connected && contentKind === 'design'
  const focusedDesign = directEditor && studioSection === 'editor'
  const focusedWorkspace = directEditor && studioSection !== 'designs'
  const setDashboardFocus = useContext(DashboardFocusContext)
  const [publishedResult, setPublishedResult] = useState<StudioDraft | null>(null)
  const revision = useRef(0)
  const [tenant, setTenant] = useState('')
  const enabledKinds = connected ? contentKinds.filter(type => type.kind !== 'social') : contentKinds
  const [message, setMessage] = useState('')
  const [notice, setNotice] = useState('')
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  // A confirmation is a moment, not a status line: it clears itself.
  const flash = (text: string) => {
    if (directEditor) { setNotice(text); return }
    setMessage(text)
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => setMessage(current => current === text ? '' : current), 4000)
  }
  useEffect(() => {
    if (!notice) return
    const hide = setTimeout(() => setNotice(''), 4000)
    return () => clearTimeout(hide)
  }, [notice])
  const [errors, setErrors] = useState<string[]>([])
  const activeView = websiteViews.find(view => view.kind === contentKind)
  const visibleItems = items.filter(item => contentKind ? item.kind === contentKind : item.kind !== 'design')
  const savedDesigns = directEditor ? visibleItems.filter(item => item.status !== 'archived' && !item.isDesignTemplate) : []
  const { templates: savedTemplates, drafts: templateDrafts } = templateLibrary(items)
  const designsWithVersions = new Set(savedDesigns.map(item => item.designVersion?.originalId))
  const savedDesignOpen = !!draft && savedDesigns.some(item => item.id === draft.id)
  const recoveryKey = `pulse:website-editor:${tenant}:${contentKind || 'all'}`
  const studioFlyer = connected && !!draft && supportsFlyer(draft.kind) && draft.artwork === 'template' &&
    (draft.kind === 'event' || draft.kind === 'design' || !!draft.flyerOutput)
  const contextualFlyer = studioFlyer && !directEditor
  const flyerSize = studioFlyer ? flyerFormat(draft.flyerOutput) : null
  const exportFormat = flyerFormat(exportDesign?.flyerOutput ?? instagramFeedFlyerOutput)
  const exportPlatform = exportOutput && exportOutput.platform !== 'custom'
    ? flyerPlatforms.find(platform => platform.id === exportOutput.platform) : undefined
  const legacyArticleCover = draft?.kind === 'article' && !draft.flyerOutput
  const clearLegacyArticleCover = legacyArticleCover ? { image: '', imageAlt: '', imageFileName: '', imageFileType: '' } : {}
  const currentTemplate = draft?.flyerTemplate
    ? isFlyerTemplate(draft.flyerTemplate) ? flyerTemplates[draft.flyerTemplate].name : savedTemplates.find(item => item.id === draft.flyerTemplate)?.title
    : undefined
  const brand = useStudioBrand(tenant, connected && (step === 1 || studioFlyer) ? draft?.kind : undefined, draft?.id)
  const persisted = draft && (items.find(item => item.id === draft.id) ??
    (newDesignBaseline.current?.id === draft.id ? newDesignBaseline.current : undefined))
  const dirty = !!draft && JSON.stringify(draft) !== JSON.stringify(persisted)
  const referencePreview = templateSession?.source?.preview
  useEffect(() => () => { if (referencePreview?.startsWith('blob:')) URL.revokeObjectURL(referencePreview) }, [referencePreview])

  useLayoutEffect(() => {
    if (!focusedWorkspace || !setDashboardFocus) return
    setDashboardFocus(true)
    return () => setDashboardFocus(false)
  }, [focusedWorkspace, setDashboardFocus])

  // Keep an interrupted editor recoverable when sidebar routes unmount it.
  useEffect(() => {
    if (!connected || !ready || !tenant) return
    try {
      if (draft && (!directEditor || dirty || savedDesignOpen)) sessionStorage.setItem(recoveryKey, JSON.stringify({ draft, step }))
      else sessionStorage.removeItem(recoveryKey)
    } catch { /* The navigation guard still protects unsaved edits when storage is unavailable. */ }
  }, [connected, ready, tenant, recoveryKey, draft, step, directEditor, dirty, savedDesignOpen])

  useEffect(() => {
    if (!connected || !dirty) return
    const beforeUnload = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = '' }
    const leave = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
      const anchor = (event.target as Element).closest('a[href]')
      if (!anchor || anchor.getAttribute('target') === '_blank') return
      const href = (anchor as HTMLAnchorElement).href
      if (href === window.location.href) return
      if (!window.confirm('Leave this editor? Your changes are unsaved. A recovery copy is kept in this tab when browser storage is available.')) {
        event.preventDefault(); event.stopPropagation()
      }
    }
    window.addEventListener('beforeunload', beforeUnload)
    document.addEventListener('click', leave, true)
    return () => { window.removeEventListener('beforeunload', beforeUnload); document.removeEventListener('click', leave, true) }
  }, [connected, dirty])
  useEffect(() => {
    if (connected) {
      const selected = new URLSearchParams(window.location.search).get('tenant') || getActiveTenantId()
      setTenant(selected)
      if (directEditor) {
        try { setVideos(loadVideoProjects(window.localStorage, selected)); setVideoError('') }
        catch (failure) { setVideoError(failure instanceof Error ? failure.message : 'Saved videos could not be loaded.') }
      }
      let cancelled = false
      fetch(`/api/website-content?tenant=${selected}`, { cache: 'no-store' }).then(async response => {
        const result = await response.json()
        if (!response.ok) throw new Error(result.error || 'Content could not be loaded.')
        if (!cancelled) {
          setItems(result.items); revision.current = result.revision
          let recoveredDraft: StudioDraft | undefined
          try {
            const recovered = JSON.parse(sessionStorage.getItem(`pulse:website-editor:${selected}:${contentKind || 'all'}`) || 'null')
            const candidate = recovered?.draft
            const supported = directEditor ? candidate?.kind === 'design' && !candidate.isDesignTemplate :
              contentKinds.some(type => type.kind === candidate?.kind && type.kind !== 'social')
            if (supported && typeof candidate?.id === 'string' && (!contentKind || candidate.kind === contentKind)) {
              recoveredDraft = candidate
              setStep(Number.isInteger(recovered.step) && recovered.step >= 0 && recovered.step <= 2 ? recovered.step : 0)
            }
          } catch { /* Ignore invalid or unavailable recovery data. */ }
          if (recoveredDraft) {
            setDraft(recoveredDraft)
            const recoveredJson = JSON.stringify(recoveredDraft)
            const needsRecovery = !result.items.some((item: StudioDraft) => item.id === recoveredDraft.id && JSON.stringify(item) === recoveredJson)
            // Studio opens on Designs. Uncommitted work waits behind Resume, never an automatic jump.
            if (directEditor) setRecovered(needsRecovery)
            else if (needsRecovery) setStudioSection('editor')
          }
          setReady(true)
        }
      }).catch(error => { if (!cancelled) setErrors([error.message]) })
      return () => { cancelled = true }
    }
    try {
      const saved = JSON.parse(sessionStorage.getItem(storageKey) || '[]')
      if (Array.isArray(saved)) setItems(saved.filter(item => item && typeof item.id === 'string' && contentKinds.some(type => type.kind === item.kind)))
    } catch { /* An unavailable browser store starts an empty session. */ }
    setReady(true)
  }, [connected, contentKind, directEditor])

  const update = (changes: Partial<StudioDraft>) => {
    setRetry(null)
    setDraft(current => current ? { ...current, ...changes } : null)
    setErrors([])
    setMessage('')
  }
  const persist = (next: StudioDraft[]) => {
    setItems(next)
    try { sessionStorage.setItem(storageKey, JSON.stringify(next)) }
    catch { setMessage('Saved in memory only: browser storage is full or unavailable. Keep this tab open.') }
  }
  const command = async (item: StudioDraft, action: string, openVersion = false, intent?: 'save' | 'approve') => {
    if (busy) return false
    setRetry(null)
    setBusy(true)
    let retryable = !!intent
    try {
      const response = await fetch(`/api/website-content?tenant=${tenant}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ item, action, revision: revision.current }) })
      if (response.status >= 400 && response.status < 500) retryable = false
      const result = await response.json()
      if (!response.ok) throw new Error(result.error || 'Content could not be saved.')
      if (intent && !result.items?.some((row: StudioDraft) => row.id === item.id && row.designReview === item.designReview &&
        (row.artworkImage || '') === (item.artworkImage || ''))) throw new Error('Missing saved design')
      setItems(result.items); revision.current = result.revision
      const saved = result.items.find((row: StudioDraft) => row.id === item.id)
      setDraft(current => openVersion || current?.id === item.id ? saved : current)
      setErrors([])
      if (action === 'publish') setPublishedResult(result.items.find((row: StudioDraft) => row.id === item.id) || item)
      if (!focusedDesign) flash(openVersion ? `Version ${item.designVersion?.number} saved.` : item.isDesignTemplate ? (item.templateApproval ? 'Template draft saved.' : 'Template saved.') : item.kind === 'design' && action === 'save' ? 'Design saved.' :
        action === 'publish' ? '' : item.kind === 'design' && action === 'archive' ? 'Draft removed.' : action === 'unpublish' || action === 'archive' ? 'Removed from the live website.' : 'Draft saved. Any previously published version is unchanged.')
      return true
    } catch (error) {
      if (intent && retryable) {
        setRetry(intent)
        setErrors(["We couldn't save your design. Try again."])
      } else setErrors([error instanceof Error ? error.message : 'Content could not be saved.'])
      return false
    }
    finally { setBusy(false) }
  }
  const saveDesign = async (item: StudioDraft, intent: 'save' | 'approve') => {
    if (busy || generatingDesign || (intent === 'approve' && studioArtworkNeedsRegeneration(item))) return false
    const next: StudioDraft = { ...item, designReview: intent === 'approve' ? 'approved' : 'draft' }
    setOperation(intent)
    setErrors([])
    const saved = await command(next, 'save', false, intent)
    setOperation(null)
    if (!saved) return false
    setFlyerPhotoPreview(null)
    setMessage('')
    if (intent === 'approve') {
      setExportDesign(next)
      setExportOutput(next.flyerOutput ?? instagramFeedFlyerOutput)
      setStudioSection('export')
    } else {
      setNotice('Draft saved.')
      setStudioSection('designs')
    }
    return true
  }
  const save = async (status: StudioDraft['status']) => {
    if (!draft) return
    if (connected) { await command(draft, status === 'published' ? 'publish' : 'save'); return }
    if (status === 'published') {
      const problems = publishErrors(draft, items.filter(item => item.id !== draft.id && item.kind === 'social' && item.status === 'published' && item.featured).length)
      if (problems.length) { setErrors(problems); return }
    }
    const saved = { ...draft, status, publishedAt: status === 'published' ? draft.publishedAt || new Date().toISOString() : draft.publishedAt }
    setMessage(status === 'published' ? '' : 'Draft saved in this browser tab only.')
    persist([...items.filter(item => item.id !== saved.id), saved])
    setDraft(saved)
    if (status === 'published') setPublishedResult(saved)
    setErrors([])
  }
  const storeWebsiteImage = async (image: Blob, crop?: string | null) => {
    const response = await fetch(`/api/website-content/assets?tenant=${tenant}`, {
      method: 'POST', body: image,
      headers: { 'Content-Type': image.type, ...(crop ? { 'x-studio-photo-crop': crop } : {}) },
    })
    const result = await response.json()
    if (!response.ok) throw new Error(result.error || 'Image upload failed.')
    return result.url as string
  }
  const uploadFile = async (file: File, artwork: boolean) => {
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 4 * 1024 * 1024) {
      setErrors(['Choose a JPG, PNG, or WebP image smaller than 4 MB.']); return
    }
    const targetId = draft?.id
    const fileDetails = artwork ? { ...clearLegacyArticleCover, artworkFileName: file.name, artworkFileType: file.type, artworkAlt: '' } : { imageFileName: file.name, imageFileType: file.type }
    if (connected) {
      setBusy(true)
      try {
        const url = await storeWebsiteImage(file)
        setDraft(current => current && current.id === targetId ? { ...current, ...fileDetails, ...(artwork ? { artworkImage: url } : { image: url }) } : current)
        setErrors([])
      } catch (error) { setErrors([error instanceof Error ? error.message : 'Image upload failed.']) }
      finally { setBusy(false) }
      return
    }
    const reader = new FileReader()
    reader.onload = () => setDraft(current => current && current.id === targetId ? { ...current, ...fileDetails, ...(artwork ? { artworkImage: String(reader.result) } : { image: String(reader.result) }) } : current)
    reader.onerror = () => setErrors(['The image could not be read. Please try another file.'])
    reader.readAsDataURL(file)
  }
  const upload = async (event: ChangeEvent<HTMLInputElement>, artwork: boolean) => {
    const file = event.target.files?.[0]
    if (!file) return
    await uploadFile(file, artwork)
    event.target.value = ''
  }
  // A screenshot is usually already on the clipboard; taking it straight from there saves
  // saving it to disk and picking it. Pasted text and links are left alone.
  const pastePhoto = (event: React.ClipboardEvent<HTMLDivElement>, artwork: boolean) => {
    const file = pastedImage(event.clipboardData)
    if (!file) return
    event.preventDefault()
    void uploadFile(file, artwork)
  }
  const titleField = (label: string, hint?: string) => <div>
    <div className={styles.fieldHeader}>
      <label htmlFor="studio-title">{label}</label>
      {connected && draft && (draft.kind === 'article' || draft.kind === 'deadline' || !supportsFlyer(draft.kind)) && <div className={styles.fieldActions}><SuggestWithAi tenant={tenant} field="title" label="Suggest title" source={{ summary: draft?.summary, body: draft?.body }} onText={title => update({ title })} onStatus={setMessage} /></div>}
    </div>
    <Input id="studio-title" type="text" value={String(draft?.title ?? '')} onChange={event => update({ title: event.target.value })} hint={hint} />
  </div>
  const field = (key: keyof StudioDraft, label: string, type = 'text', hint?: string) => <div><label htmlFor={`studio-${key}`}>{label}</label><Input id={`studio-${key}`} type={type} value={String(draft?.[key] ?? '')} onChange={event => update({ [key]: event.target.value })} hint={hint} /></div>
  const uploadReferences = async (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files || [])
    const targetId = draft?.id
    if (files.length + (draft?.styleReferences?.length || 0) > 5 || files.some(file => !['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 4 * 1024 * 1024)) { setErrors(['Choose up to five JPG, PNG, or WebP references, each under 4 MB.']); return }
    try {
      const references = await Promise.all(files.map(file => new Promise<{ name: string; image: string }>((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve({ name: file.name, image: String(reader.result) }); reader.onerror = reject; reader.readAsDataURL(file) })))
      setDraft(current => current && current.id === targetId ? { ...current, styleReferences: [...(current.styleReferences || []), ...references].slice(0, 5) } : current)
    } catch { setErrors(['The reference image could not be read.']) }
    event.target.value = ''
  }
  const text = (key: 'summary' | 'body', label: string, rows = 3, hint?: string) => <div><label htmlFor={`studio-${key}`}>{label}</label><Textarea id={`studio-${key}`} rows={rows} value={draft?.[key] ?? ''} onChange={event => update({ [key]: event.target.value })} hint={hint} /></div>
  const banner = draft ? ['event', 'deadline', 'announcement'].includes(draft.kind) : false
  const articleArtwork = connected && draft?.kind === 'article' && draft.artwork === 'upload'
  const uploadedArtwork = draft?.artwork === 'upload' && (banner || articleArtwork)
  const goHome = async () => {
    if (connected && draft && !await command(draft, 'save')) return
    if (!connected && draft) persist([...items.filter(item => item.id !== draft.id), draft])
    setDraft(null)
    setStep(0)
    setErrors([])
  }
  const startDraft = (kind: StudioDraft['kind']) => {
    setDraft({ ...newStudioDraft(kind), ...(connected && kind !== 'article' ? { artwork: 'upload' as const } : {}) })
    setStep(0); setErrors([]); setMessage('')
  }
  const openDesign = async (id?: string, template?: Partial<StudioDraft>) => {
    if (!ready || busy) return
    if (id && id === draft?.id) { setStudioSection('editor'); return }
    if (draft && dirty && !await command(draft, 'save')) return
    const saved = id ? savedDesigns.find(item => item.id === id) : undefined
    const next = saved ?? { ...newStudioDraft('design'), flyerOutput: instagramFeedFlyerOutput, flyerGenerated: false }
    newDesignBaseline.current = saved ? null : template ? { ...next, ...template } : next
    setFlyerPhotoPreview(null)
    setDraft(template ? { ...next, ...template } : next)
    setStudioSection('editor')
    setMessage('')
    setErrors([])
  }
  const editTemplate = (session: TemplateSession) => {
    setErrors([])
    setMessage('')
    setTemplateSession(session)
    setStudioSection('reviewTemplate')
  }
  const openReferenceTemplate = async (source: TemplateSource) => {
    const session: TemplateSession = { source: { ...source, preview: URL.createObjectURL(source.file) }, template: {
      ...newDesignTemplate(newStudioDraft('design'), source.title.slice(0, maxDesignTemplateNameLength)),
      templateApproval: 'draft',
    } }
    editTemplate(session)
    setGeneratingTemplate(true)
    try {
      const review = await generateReferenceTemplate(tenant, source.file)
      setTemplateSession({ ...session, review })
    } catch (failure) {
      setErrors([failure instanceof Error ? failure.message : 'The template could not be generated.'])
    } finally { setGeneratingTemplate(false) }
  }
  const saveTemplate = async ({ name, categories, settings, review, approve }: TemplateEditorSave) => {
    if (!templateSession || busy || savingReference || templateWorking) return
    const { template, source } = templateSession
    setErrors([])
    let reference = source ? templateSession.reference : template.templateReference
    if (!reference && source) {
      const form = new FormData()
      form.set('image', source.file)
      form.set('title', source.title)
      form.set('notes', review.prompt)
      form.set('observations', review.observations)
      form.set('retired', 'true')
      form.append('formats', categories.includes('banners') ? 'banner' : 'flyer')
      setSavingReference(true)
      try {
        const response = await fetch(brandPortalUrl(tenant), { method: 'POST', body: form })
        const result = await response.json()
        if (!response.ok) throw new Error(result.error || 'The reference could not be saved.')
        reference = { id: result.id, revision: result.revision, title: result.title, observations: review.observations, prompt: review.prompt }
        setTemplateSession({ ...templateSession, reference })
      } catch (failure) {
        setErrors([failure instanceof Error ? failure.message : 'The reference could not be saved.'])
        return
      } finally { setSavingReference(false) }
    }
    const templateReference = reference && { ...reference, observations: review.observations, prompt: review.prompt, suggestedUses: review.suggestedUses }
    if (await command({ ...template, ...settings, title: name, templateCategories: categories,
      templateReference, templateApproval: approve ? undefined : 'draft' }, 'save')) {
      setTemplateSession(null)
      setStudioSection('templates')
    }
  }
  const uploadStudioPhoto = async (file: File, use: PhotoUse, apply?: (changes: Partial<StudioDraft>) => void) => {
    if (!draft || busy) return
    if (!photoTypes.includes(file.type) || file.size > maxPhotoBytes) {
      throw new Error('Choose a JPG, PNG, or WebP photo up to 4 MB.')
    }
    const targetId = draft.id
    const title = file.name.trim().slice(0, 120) || 'Studio photo'
    const form = new FormData()
    form.set('image', file)
    form.set('title', title)
    setBusy(true)
    setUploadingPhoto(true)
    setErrors([])
    setMessage('')
    try {
      const upload = await fetch(photoLibraryUrl(tenant, { studio: true }), { method: 'POST', body: form })
      const photo = await upload.json()
      if (!upload.ok) throw new Error(photo.error || 'The photo could not be uploaded.')
      const placement = await fetch(`${photoLibraryUrl(tenant, { id: photo.id, use })}&action=crop`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ frame: 'original' }),
      })
      const result = await placement.json()
      if (!placement.ok || !photoCropId(result.url ?? '', tenant)) {
        throw new Error('The photo was uploaded. Open the library to place it in this design.')
      }
      // Alt text belongs to the finished flyer, so uploading a photo does not set it.
      const patch = { image: result.url, imageAlt: '', imageFileName: title,
        imageFileType: 'image/jpeg', flyerPhotoX: 50, flyerPhotoY: 50 }
      if (apply) apply(patch)
      else setDraft(current => current?.id === targetId ? { ...current, ...patch } : current)
    }
    finally { setBusy(false); setUploadingPhoto(false) }
  }
  const approveOutput = async (paths: string[], use: PhotoUse) => {
    const cropPaths = [...new Set(paths.filter(path => photoCropId(path, tenant)))]
    const checks = await Promise.all(cropPaths.map(path => fetch(`${path}&use=${use}`, { method: 'HEAD', cache: 'no-store' })))
    if (checks.some(check => check.status !== 204)) {
      const label = photoUses.find(option => option.value === use)?.label.toLowerCase()
      throw new Error(`Every student photo must be approved for ${label}. Review approvals in Settings → Brand.`)
    }
  }

  const exportFlyer = async (download = false, savedDesign?: StudioDraft) => {
    const item = savedDesign ?? draft
    if (!item || busy) return
    const usesFlyer = !!savedDesign || studioFlyer
    const size = usesFlyer ? flyerFormat(item.flyerOutput) : null
    const artwork = printArtworkRef.current
    if (!artwork) return
    setBusy(true)
    if (download) setOperation('download')
    setErrors([])
    try {
      if (studioArtworkNeedsRegeneration(item)) throw new Error('Regenerate to include your latest changes before exporting.')
      if (!savedDesign && flyerPhotoPreview) throw new Error('Save or discard the photo edit before exporting.')
      const rendered = artwork.querySelector<HTMLCanvasElement>('canvas[data-event-flyer="ready"]')
      const storedArtwork = download && item.artworkImage ? item.artworkImage : ''
      if (usesFlyer && !storedArtwork && (!size || !rendered)) throw new Error('Wait for the flyer to finish rendering.')
      const include = usesFlyer ? [item.image] : photoPaths(item)
      await approveOutput(include, download ? size?.use ?? 'print' : 'print')
      if (download && storedArtwork) {
        // The generated artwork is the deliverable: download the stored file untouched.
        const response = await fetch(storedArtwork, { cache: 'no-store' })
        if (!response.ok) throw new Error('The artwork could not be downloaded.')
        const blob = await response.blob()
        // The stored artwork is a JPEG, so the file must carry the extension it really is.
        const extension = blob.type === 'image/png' ? 'png' : blob.type === 'image/webp' ? 'webp' : 'jpg'
        // Name the file from the picture itself, so the name can never disagree with its pixels.
        const measured = await new Promise<{ width: number; height: number } | null>(resolve => {
          const image = new Image()
          image.onload = () => resolve({ width: image.naturalWidth, height: image.naturalHeight })
          image.onerror = () => resolve(null)
          image.src = URL.createObjectURL(blob)
        })
        const pixels = measured ?? { width: size?.width ?? 0, height: size?.height ?? 0 }
        const url = URL.createObjectURL(blob)
        const link = document.createElement('a')
        link.href = url
        link.download = `${item.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80) || 'design'}-${pixels.width}x${pixels.height}.${extension}`
        link.click()
        void fetch(flyerUsageUrl(tenant), {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ draftId: item.id }), keepalive: true,
        }).catch(() => {})
        window.setTimeout(() => URL.revokeObjectURL(url), 1000)
      } else if (download && rendered) {
        const file = await new Promise<Blob | null>(resolve => rendered.toBlob(resolve, 'image/png'))
        if (!file) throw new Error('The PNG could not be generated.')
        const url = URL.createObjectURL(file)
        const link = document.createElement('a')
        link.href = url
        link.download = `${item.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80) || 'flyer'}-${rendered.width}x${rendered.height}.png`
        link.click()
        void fetch(flyerUsageUrl(tenant), {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ draftId: item.id }), keepalive: true,
        }).catch(() => {})

        window.setTimeout(() => URL.revokeObjectURL(url), 1000)
      } else {
        artwork.dataset.photoPrintApproved = 'true'
        window.addEventListener('afterprint', () => { delete artwork.dataset.photoPrintApproved }, { once: true })
        window.print()
      }
    } catch (failure) {
      setErrors([failure instanceof Error ? failure.message : 'The flyer could not be exported.'])
    } finally {
      setBusy(false)
      setOperation(null)
    }
  }

  const attachStudioArtwork = async () => {
    if (!contextualFlyer || !draft || busy || flyerPhotoPreview) return
    setBusy(true)
    setErrors([])
    try {
      const canvas = printArtworkRef.current?.querySelector<HTMLCanvasElement>('canvas[data-event-flyer="ready"]')
      if (!canvas || !flyerSize || canvas.width !== flyerSize.width || canvas.height !== flyerSize.height) throw new Error('Wait for the flyer to finish rendering at the selected size.')
      if (draft.image && !draft.imageAlt.trim()) throw new Error('Describe the image for accessibility.')
      const crop = photoCropId(draft.image, tenant)
      const render = (type: string) => new Promise<Blob | null>(resolve => canvas.toBlob(resolve, type, 0.92))
      let image = await render('image/png')
      if (image && image.size > 4 * 1024 * 1024) image = await render('image/webp')
      if (!image || image.size > 4 * 1024 * 1024) throw new Error('Choose a smaller flyer size to attach website artwork.')
      const imageType = image.type
      const url = await storeWebsiteImage(image, crop)
      const artworkAlt = (canvas.getAttribute('aria-label') || draft.title).slice(0, 1000)
      setDraft(current => current?.id === draft.id ? { ...current, artwork: 'upload', artworkImage: url, artworkAlt,
        artworkFileName: imageType === 'image/webp' ? 'Studio artwork.webp' : 'Studio artwork.png', artworkFileType: imageType } : current)
      setMessage('Studio artwork attached.')
    } catch (failure) { setErrors([failure instanceof Error ? failure.message : 'The artwork could not be attached.']) }
    finally { setBusy(false) }
  }
  // Another size starts from a saved design at export time and waits for Generate.
  const createAnotherSize = async () => {
    if (!exportDesign || !exportOutput || busy) return
    if (!flyerFormat(exportOutput)) { setErrors(['Choose a valid size.']); return }
    const next = { ...anotherSizeDraft(exportDesign, visibleItems), flyerOutput: exportOutput }
    if (!await command(next, 'save', true)) return
    setFlyerPhotoPreview(null)
    setMessage('')
    setErrors([])
    setStudioSection('editor')
  }
  const imageLayoutControls = draft?.image ? <fieldset className={styles.imageOptions}><legend>Photo placement</legend>{(['separate', 'overlay'] as const).map(value => <label key={value}><input type="radio" name="image-layout" value={value} checked={(draft.imageLayout || 'separate') === value} onChange={() => update({ imageLayout: value })} />{value === 'separate' ? 'Separate' : 'Overlay'}</label>)}</fieldset> : null
  const references = <div><label htmlFor="studio-references">Style references</label><div className={styles.upload}><span>Upload references</span><input id="studio-references" type="file" multiple accept="image/jpeg,image/png,image/webp" onChange={uploadReferences} /></div><div className={styles.referenceGrid}>{draft?.styleReferences?.map((reference, index) => <div key={`${reference.name}-${index}`}>
    {/* eslint-disable-next-line @next/next/no-img-element */}
    <img src={reference.image} alt={reference.name} /><Button variant="ghost" size="sm" onClick={() => update({ styleReferences: draft.styleReferences?.filter((_, position) => position !== index) })}>Remove</Button></div>)}</div></div>
  const imageUpload = (artwork = false) => {
    const cover = artwork && draft?.kind === 'article' ? articleCover(draft) : null
    const src = cover ? cover.src : artwork ? draft?.artworkImage ?? draft?.image : draft?.image
    const alt = cover ? cover.alt : artwork ? draft?.artworkAlt : draft?.imageAlt
    const name = artwork ? draft?.artworkFileName : draft?.imageFileName
    const mime = artwork ? draft?.artworkFileType : draft?.imageFileType
    const format = mime?.replace('image/', '').toUpperCase() || src?.match(/\.(png|jpe?g|webp)(?:[?#]|$)/i)?.[1].toUpperCase()
    const label = draft?.kind === 'article' ? 'Article image' : artwork ? 'Artwork' : draft?.kind === 'social' ? 'Preview image (optional)' : 'Supporting photo (optional)'
    const remove = artwork
      ? () => update({ ...clearLegacyArticleCover, artworkImage: '', artworkAlt: '', artworkFileName: '', artworkFileType: '' })
      : () => update({ image: '', imageAlt: '', imageFileName: '', imageFileType: '' })
    return <div onPaste={event => pastePhoto(event, artwork)}>
      <label htmlFor="studio-image">{label}</label>{src ? <SurfacePanel appearance="flat">
      <div className={styles.uploadedPhoto}>
        {/* eslint-disable-next-line @next/next/no-img-element -- Authenticated and browser-local image URLs. */}
        <img className={styles.thumbnail} src={src} alt={alt || ''} />
        <div className={styles.fileDetails}><strong>{artwork ? 'Artwork uploaded' : 'Photo uploaded'}</strong>{name && <span>{name}</span>}{format && <span className={styles.small}>{format}</span>}</div>
        <div className={styles.photoActions}>
          <Button variant="secondary" size="sm" type="button" onClick={() => document.getElementById('studio-image')?.click()}>{artwork ? 'Replace artwork' : 'Replace photo'}</Button>
          <Button variant="ghost" size="sm" type="button" onClick={remove}>{artwork ? 'Remove artwork' : 'Remove photo'}</Button>
          {connected && !photoCropId(src, tenant) && <SuggestWithAi tenant={tenant} field="imageAlt" label="Describe photo" ariaLabel={`Describe the ${artwork ? 'artwork' : 'photo'} with AI`} asset={src.startsWith('/api/website-content/assets?') ? src : null} source={{ title: draft?.title, summary: draft?.summary, body: draft?.body }} onText={text => update(artwork ? { artworkAlt: text } : { imageAlt: text })} onStatus={setMessage} />}
        </div>
      </div>
      <input className={styles.hiddenFile} tabIndex={-1} id="studio-image" aria-label={label} type="file" accept="image/jpeg,image/png,image/webp" onChange={event => void upload(event, artwork)} />
    </SurfacePanel> : <div className={styles.upload}><span>{artwork ? 'Upload artwork' : 'Upload photo'}</span><input id="studio-image" type="file" accept="image/jpeg,image/png,image/webp" onChange={event => void upload(event, artwork)} /></div>}
      <p className={styles.small}>Or paste a photo from your clipboard.</p>
    </div>
  }
  const imageFields = <>
    {imageUpload()}
    {draft?.image && field('imageAlt', 'Image description')}
  </>
  const navigateStudio = (destination: StudioSection) => {
    if (dirty && !window.confirm('Leave this editor? Your changes are unsaved. A recovery copy is kept in this tab when browser storage is available.')) return
    if (startNewImage && destination === 'designs') {
      window.location.href = `/dashboard/website-content/studio?tenant=${encodeURIComponent(tenant)}`
      return
    }
    setRetry(null)
    setTemplateSession(null)
    setExportDesign(null)
    setErrors([])
    setStudioSection(destination)
  }
  const newImageHref = tenant ? `/dashboard/website-content/studio/image?tenant=${encodeURIComponent(tenant)}` : '/dashboard/website-content/studio/image'
  const newDesignAction = <Button disabled={!ready || busy} onClick={() => { window.location.href = newImageHref }}>New Image</Button>
  const designSetup = directEditor && !!draft && draft.kind === 'design' && !hasGeneratedDesign(draft) && !generatingDesign

  return <div className={focusedDesign ? `${styles.light} ${styles.focusDesign}` : styles.light}><fieldset disabled={busy || savingReference} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}><main className={styles.shell}>
    {!directEditor && <div className={styles.notice}>{connected ? <><strong>Website Content</strong> · Drafts are private. Publishing updates the public website. Design a flyer or upload finished artwork.</> : <><strong>Prototype</strong> · Publishing is simulated.</>}</div>}
    {studioSection !== 'reviewTemplate' && <PageHeader
      breadcrumbs={focusedWorkspace ? [{ label: studioSection === 'createTemplate' ? 'New Image' : 'Studio', onClick: () => {
        if (generatingDesign || templateWorking || generatingTemplate || busy || savingReference) return
        navigateStudio(studioSection === 'createTemplate' ? 'newDesign' : 'designs')
      } }] : undefined}
      onBack={focusedWorkspace ? () => {
        if (generatingDesign || templateWorking || generatingTemplate || busy || savingReference) return
        navigateStudio(studioSection === 'createTemplate' ? 'newDesign' : 'designs')
      } : undefined} backLabel={studioSection === 'createTemplate' ? 'Back to New Image' : 'Back to Studio'}
      title={directEditor ? (studioSection === 'editor' ? draft?.title?.trim() || 'Image Editor' : studioTitles[studioSection]) : draft ? contentKinds.find(item => item.kind === draft.kind)?.label || 'Content' :
      connected ? activeView?.label || 'All content' : 'Content Studio'}
      subtitle={directEditor && studioSection === 'newDesign' ? undefined : draft || directEditor ? currentTemplate : connected ? activeView ? `Manage your website ${activeView.label.toLowerCase()}. Drafts stay private until you publish.` :
        'All your website content in one place. Choose a content type in the sidebar to create something new.' : 'What are you updating at Headliner?'}
      right={directEditor && draft && studioSection === 'editor' ? <div className={styles.contentActions}>
        {dirty && <LoadingButton variant="ghost" loading={operation === 'save'} loadingLabel="Saving…" disabled={!!flyerPhotoPreview || generatingDesign}
          onClick={() => void saveDesign(draft, 'save')}>{operation === 'save' ? 'Saving…' : 'Save as draft'}</LoadingButton>}
      </div> : studioSection === 'export' && exportDesign ? <div className={styles.contentActions}>
        {flyerFormat(exportDesign.flyerOutput)?.use === 'print' &&
          <Button variant="secondary" onClick={() => void exportFlyer(false, exportDesign)}>Print or save PDF</Button>}
        <LoadingButton loading={operation === 'download'} loadingLabel="Downloading…" onClick={() => void exportFlyer(true, exportDesign)}>{operation === 'download' ? 'Downloading…' : 'Download'}</LoadingButton>
      </div> : directEditor && (studioSection === 'newDesign' || studioSection === 'templates') ?
        <Button onClick={() => setStudioSection('createTemplate')}>Create template</Button> :
        directEditor && ready && studioSection === 'designs' ?
        <div className={styles.contentActions}>
          {newDesignAction}
          <Button variant="secondary" onClick={() => { window.location.href = videoEditorHref(tenant) }}>New Video</Button>
        </div> : connected && !draft && activeView && !directEditor ?
        <Button disabled={!ready || busy} onClick={() => startDraft(activeView.kind)}>Create {activeView.singular}</Button> : undefined} />}
    {notice && <div style={{ marginBottom: spacing.md }}><Notice variant="success" onDismiss={() => setNotice('')}>{notice}</Notice></div>}
    {!directEditor && (busy || savingReference || message) && <Notice variant="info">{busy || savingReference ? 'Saving…' : message}</Notice>}
    {connected && studioSection !== 'reviewTemplate' && (directEditor || !draft) && !!errors.length && (directEditor ? <Notice variant="error">{errors.join(' ')}
      {focusedDesign && draft && retry && <Button size="sm" variant="secondary" style={{ marginLeft: spacing.sm }}
        onClick={() => void saveDesign(draft, retry)}>Retry</Button>}
    </Notice> : <ul role="alert" className={styles.errors}>{errors.map(error => <li key={error}>{error}</li>)}</ul>)}
    {directEditor && ready && studioSection === 'designs' && recovered && draft && <DenseSectionPanel title="Unsaved changes in this tab"
      actions={<div className={styles.contentActions}>
        <Button variant="secondary" onClick={() => setStudioSection('editor')}>Resume</Button>
        <Button variant="ghost" onClick={() => { setDraft(null); setRecovered(false); try { sessionStorage.removeItem(recoveryKey) } catch { /* nothing to clear */ } }}>Discard</Button>
      </div>}>
      <p className={styles.small}>{draft.title?.trim() || 'Untitled design'} was not saved before this tab closed.</p>
    </DenseSectionPanel>}
    {directEditor && ready && studioSection === 'designs' && <>
      {videoError && <Notice variant="error">{videoError}</Notice>}
      {savedDesigns.length ? <ul className={styles.list}>{savedDesigns.map(item => {
        const size = flyerFormat(item.flyerOutput)
        const generated = hasGeneratedDesign(item)
        const approved = isApprovedDesign(item)
        const title = item.title || 'Untitled design'
        return <li key={item.id}><DenseSectionPanel headerAlignment="center" title={<div className={styles.contentSummary} style={{ gap: spacing.lg }}>
          {generated && item.artworkImage && <DesignThumbnail key={item.artworkImage} src={item.artworkImage} />}
          <div style={{ minWidth: 0 }}>
            <SectionTitle as="h3" variant="card">{title}</SectionTitle>
            {size && <span style={{ ...typography.helper, color: colors.textSecondary }}>{size.label} · {size.width} × {size.height}</span>}
          </div>
        </div>} contentStyle={{ display: !approved || item.designVersion || designsWithVersions.has(item.id) ? 'flex' : 'none', flexWrap: 'wrap', gap: spacing.sm }}
          actions={<div className={styles.contentActions}>
            {approved ? <>
              <Button disabled={studioArtworkNeedsRegeneration(item)} variant="secondary" onClick={() => {
                setErrors([]); setMessage(''); setExportDesign(item)
                setExportOutput(item.flyerOutput ?? instagramFeedFlyerOutput); setStudioSection('export')
              }}>Export</Button>
              <Button variant="secondary" onClick={async () => {
                if (draft && dirty && !await command(draft, 'save')) return
                if (await command(nextDesignVersion(item, visibleItems), 'save', true)) setStudioSection('editor')
              }}>Save as new version</Button>
              <Button variant="secondary" onClick={() => void openDesign(item.id)}>Open design</Button>
            </> : <>
              <Button variant="secondary" disabled={busy} onClick={() => void openDesign(item.id)}>Resume</Button>
              <Button variant="ghost" disabled={busy} onClick={async () => {
                await command(item, 'archive')
              }}>Remove</Button>
            </>}
          </div>}>
          {!approved && <Badge size="sm">Draft</Badge>}
          {item.designVersion && <Badge size="sm">Version {item.designVersion.number}</Badge>}
          {designsWithVersions.has(item.id) && <Badge size="sm">Original</Badge>}
        </DenseSectionPanel></li>
      })}</ul> : !videos.length && <EmptyState density="compact" icon={<Frame />} title="No saved images or videos yet" />}
      {!!videos.length && <ul className={styles.list}>{videos.map(project => <li key={project.id}>
        <DenseSectionPanel title={project.session.brief.name || 'Untitled video'} actions={<Button variant="secondary"
          onClick={() => { window.location.href = videoEditorHref(tenant, project.id) }}>Open video</Button>}>
          <Badge size="sm">{project.session.approved ? 'Video' : 'Video draft'}</Badge>
        </DenseSectionPanel>
      </li>)}</ul>}
    </>}
    {studioSection === 'export' && exportDesign && <div className={styles.eventEditor} style={{ display: 'grid', gap: spacing.xl }}>
      <section className={styles.final} aria-label="Saved artwork preview">
        <div className={styles.printArtwork} ref={printArtworkRef}
          data-student-photos={photoCropId(exportDesign.image, tenant) ? 'true' : undefined}>
          {exportDesign.artworkImage
            // Generated artwork is exported as stored. Re-drawing it on the canvas would
            // re-flow the copy and clip text and the call to action.
            // eslint-disable-next-line @next/next/no-img-element -- Private generated artwork.
            ? <img className={styles.artwork} src={exportDesign.artworkImage} alt={exportDesign.artworkAlt || 'Generated design artwork'} />
            : <FlyerCanvas draft={exportDesign} brand={brand.context} />}
        </div>
      </section>
      {exportOutput && <DenseSectionPanel title="Create another size" headingLevel="h2"
        contentStyle={{ display: 'grid', gap: spacing.md, minWidth: 0, maxWidth: '32rem' }}>
        <Select label="Platform" value={exportOutput.platform} onChange={event => {
          const chosen = flyerPlatforms.find(platform => platform.id === event.target.value)
          if (event.target.value === 'custom') setExportOutput({ platform: 'custom', width: exportFormat?.width ?? 1080, height: exportFormat?.height ?? 1350, use: exportFormat?.use ?? 'website' })
          else if (chosen) setExportOutput({ platform: chosen.id, size: chosen.sizes[0].id })
        }}>
          {flyerPlatforms.map(platform => <option key={platform.id} value={platform.id}>{platform.label}</option>)}
          <option value="custom">Custom size</option>
        </Select>
        {exportPlatform && exportOutput.platform !== 'custom' && <Select label="Placement and size" value={exportOutput.size}
          onChange={event => setExportOutput({ platform: exportPlatform.id, size: event.target.value })}>
          {exportPlatform.sizes.map(size => <option key={size.id} value={size.id}>{size.label} · {size.width} × {size.height}</option>)}
        </Select>}
        {exportOutput.platform === 'custom' && <>
          <Select label="Use this artwork for" value={exportOutput.use} onChange={event => {
            const use = photoUses.find(option => option.value === event.target.value)
            if (use) setExportOutput({ ...exportOutput, use: use.value })
          }}>
            {photoUses.map(use => <option key={use.value} value={use.value}>{use.label}</option>)}
          </Select>
          <Input label="Width (px)" type="number" min={minFlyerEdge} max={maxFlyerEdge} value={exportOutput.width || ''}
            onChange={event => setExportOutput({ ...exportOutput, width: Number(event.target.value) })} />
          <Input label="Height (px)" type="number" min={minFlyerEdge} max={maxFlyerEdge} value={exportOutput.height || ''}
            onChange={event => setExportOutput({ ...exportOutput, height: Number(event.target.value) })} />
        </>}
        <div><Button disabled={!flyerFormat(exportOutput)} onClick={() => void createAnotherSize()}>Create another size</Button></div>
      </DenseSectionPanel>}
    </div>}
    {directEditor && ready && studioSection === 'newDesign' && (savedTemplates.length
      ? <FlyerTemplatePicker tenant={tenant} draft={{ ...(draft ?? libraryDraft), flyerTemplate: undefined }} brand={brand.context}
          savedTemplates={savedTemplates} onEdit={template => editTemplate({ template })} placeholders={false} onChange={settings => void openDesign(undefined, settings)} />
      : <EmptyState density="compact" icon={<LayoutTemplate />} title="No templates yet" />)}
    {directEditor && ready && (studioSection === 'newDesign' || studioSection === 'templates') && <>
      {studioSection === 'templates' &&
      <FlyerTemplatePicker tenant={tenant} draft={{ ...(draft ?? libraryDraft), flyerTemplate: undefined }} brand={brand.context} savedTemplates={savedTemplates}
        onEdit={template => editTemplate({ template })} placeholders={false} onChange={settings => void openDesign(undefined, settings)} />}
      {!!templateDrafts.length && <DenseSectionPanel title="Template drafts" headingLevel="h2">
        <ul className={styles.list}>{templateDrafts.map(item => <li key={item.id}><DenseSectionPanel title={item.title}
          actions={<Button variant="secondary" size="sm" onClick={() => editTemplate({ template: item })}>Continue editing</Button>}>
          <div className={styles.contentActions}>{templateCategories.filter(category => item.templateCategories?.includes(category.id))
            .map(category => <Badge key={category.id} size="sm">{category.label}</Badge>)}</div>
        </DenseSectionPanel>
        </li>)}</ul>
      </DenseSectionPanel>}
    </>}
    {directEditor && studioSection === 'createTemplate' && <StudioTemplateReferences onGenerate={source => void openReferenceTemplate(source)} />}
    {directEditor && studioSection === 'reviewTemplate' && templateSession && <ReferenceTemplateEditor key={templateSession.template.id}
      tenant={tenant} brand={brand.context} draft={templateSession.template} source={templateSession.source}
      initialReview={templateSession.review} generating={generatingTemplate}
      breadcrumbs={[{ label: 'New Image', onClick: () => { if (!busy && !savingReference && !templateWorking && !generatingTemplate) navigateStudio('newDesign') } }]}
      onBack={() => { if (!busy && !savingReference && !templateWorking && !generatingTemplate) navigateStudio('newDesign') }}
      onReplace={source => setTemplateSession(current => current ? { ...current, source, reference: undefined } : current)} saving={busy || savingReference} saveError={errors[0]} onBusyChange={working => { setTemplateWorking(working); if (working) setErrors([]) }} onSave={input => void saveTemplate(input)} />}
    {!draft ? directEditor ? (!ready && !errors.length && <LoadingSkeleton label="Loading Studio" variant="cards" rows={2} />) : <>
      {/* Choosing what to make belongs on All content, where there is no single type to
          Create yet. It used to render only in the unconnected prototype, so the connected
          All-content screen offered nothing to click at all. */}
      {!activeView && <div className={styles.choices}>{enabledKinds.map(type => {
        const Icon = icons[contentKinds.findIndex(kind => kind.kind === type.kind)]
        return <ControlButton type="button" kind="card" key={type.kind} disabled={!ready || busy} onClick={() => startDraft(type.kind)}><Icon size={24} aria-hidden="true" /><strong>{type.label}</strong><span>{type.description}</span></ControlButton>
      })}</div>}
      {connected && !ready && !errors.length && <p role="status">Loading content…</p>}
      {connected && ready && !visibleItems.length && <p>No {activeView?.label.toLowerCase() || 'content'} yet.{activeView ? ` Create your first ${activeView.singular} to get started.` : ' Choose a content type above to get started.'}</p>}
      {!!visibleItems.length && <SectionTitle as="h2">Your Content</SectionTitle>}
      <ul className={styles.list}>{visibleItems.map(item => {
        const preview = item.kind === 'article' || item.kind === 'social' ? item.image : item.artworkImage || item.image
        return <li key={item.id}><DenseSectionPanel title={item.title || 'Untitled draft'} actions={<div className={styles.contentActions}>{connected && item.hasPublishedVersion && <Button variant="ghost" size="sm" disabled={busy} onClick={() => void command(item, 'unpublish')}>Remove from website</Button>}<Button variant="secondary" size="sm" onClick={() => { setDraft(item); setStep(0); setErrors([]) }}>Open</Button><Button variant="ghost" size="sm" onClick={() => connected ? void command(item, item.status === 'archived' ? 'save' : 'archive') : persist(items.map(row => row.id === item.id ? { ...row, status: row.status === 'archived' ? 'draft' : 'archived' } : row))}>{item.status === 'archived' ? 'Restore draft' : 'Archive'}</Button></div>}><div className={styles.contentSummary}>
          {/* eslint-disable-next-line @next/next/no-img-element -- Authenticated and browser-local image URLs. */}
          {preview && <img className={styles.thumbnail} src={preview} alt={item.kind === 'article' || item.kind === 'social' ? item.imageAlt || '' : item.artworkAlt || item.imageAlt || ''} loading="lazy" />}
          <div className={styles.fileDetails}><div><Badge size="sm">{contentKinds.find(type => type.kind === item.kind)?.label}</Badge></div><span className={styles.small}>{connected ? websiteStatus(item) : item.status === 'published' ? 'Published (simulation)' : item.status}</span></div>
        </div></DenseSectionPanel></li>
      })}</ul>
      {!connected && !!items.length && <Button variant="ghost" onClick={() => { if (window.confirm('Clear all prototype drafts in this tab?')) persist([]) }}>Reset prototype workspace</Button>}
    </> : <div className={styles.eventEditor} hidden={directEditor && studioSection !== 'editor'}>
      {!directEditor && <>
      <Button variant="ghost" size="sm" onClick={goHome}><ArrowLeft size={16} />{connected ? 'Back to Website Content' : 'Content Studio'}</Button>
      <ol className={styles.wizardSteps} aria-label="Content creation steps">{studioSteps(draft.kind).map((label, index) => <li key={label} aria-current={step === index ? 'step' : undefined} data-active={step === index}><span>{index + 1}</span>{label}</li>)}</ol>
      {connected && <p className={styles.small}>{websiteStatus(draft)}</p>}
      </>}
      {!directEditor && step === 0 && <section className={`${styles.panel} ${styles.fields} ${styles.details}`} aria-label="Content details">
        {titleField(draft.kind === 'social' ? 'Internal post title' : 'Headline', draft.kind === 'article' ? 'The title readers will see on the website and at the top of this article.' : undefined)}
        {draft.kind === 'article' && connected ? <ArticlePolishField key={`${draft.id}-summary`} tenant={tenant} field="summary" label="Short introduction" rows={3} value={draft.summary} onChange={summary => update({ summary })} hint="One or two sentences that help readers decide to open the story. This appears on the homepage article card." actions={<SuggestWithAi tenant={tenant} field="summary" label="Suggest introduction" source={{ title: draft.title, body: draft.body }} onText={summary => update({ summary })} onStatus={setMessage} />} /> : draft.kind !== 'social' && text('summary', draft.kind === 'article' ? 'Short introduction' : 'Supporting text')}
        {draft.kind === 'event' && <><div className={styles.pair}>{field('date', 'Event date', 'date')}<div><label htmlFor="studio-time">Event time</label><select id="studio-time" className={styles.select} value={draft.time} onChange={event => update({ time: event.target.value })}><option value="">Select time</option>{draft.time && !eventTimes.some(option => option.value === draft.time) && <option value={draft.time} disabled>{draft.time} — choose a new time</option>}{eventTimes.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</select></div></div><LocationField value={draft.location} onChange={location => update({ location })} /></>}
        {draft.kind === 'deadline' && field('date', 'Deadline date', 'date')}
        {draft.kind === 'announcement' && field('expires', 'Expiration (optional)', 'date')}
        {draft.kind === 'article' && <>
          {field('category', 'Category (optional)', 'text', 'A short label shown with the story, for example: Student story, Academy news, or Community event. Leave blank if you don’t need one.')}
          {connected && field('publicationDate', 'Date shown on the article (optional)', 'date', 'Choose a date to display with the story. Leave blank to use the first publish date.')}
          {connected ? <ArticlePolishField key={`${draft.id}-body`} tenant={tenant} field="body" label="Full story" rows={10} value={draft.body} onChange={body => update({ body })} /> : text('body', 'Full story', 10)}
          <details key={`${draft.id}-link`} open={draft.ctaLabel || draft.ctaUrl ? true : undefined}>
            <summary>Add a text link (optional)</summary>
            {field('ctaLabel', 'Text to display', 'text', 'The words readers click at the end of the story, such as View event details or Read the original story.')}
            {field('ctaUrl', 'Link to', 'url')}
            {(draft.ctaLabel || draft.ctaUrl) && <Button type="button" variant="ghost" onClick={() => update({ ctaLabel: '', ctaUrl: '' })}>Remove link</Button>}
          </details>
          {draft.bodyImages?.map((image, index) => <div key={image.src}><p>Additional article image: {image.alt}</p><Button variant="ghost" onClick={() => update({ bodyImages: draft.bodyImages?.filter((_, position) => position !== index) })}>Remove additional image</Button></div>)}
        </>}
        {banner && field('ctaLabel', 'Banner CTA (optional)')}
        {draft.kind === 'social' && <>{field('socialUrl', 'Original Instagram / TikTok post URL', 'url')}<label><input type="checkbox" checked={draft.permission} onChange={event => update({ permission: event.target.checked })} /> Permission confirmed</label><label><input type="checkbox" checked={draft.featured} onChange={event => update({ featured: event.target.checked })} /> Feature on homepage</label></>}
      </section>}
      {(directEditor || step === 1) && <div className={directEditor ? `${styles.workspace} ${styles.designWorkspace}${designSetup ? ` ${styles.workspaceSingle}` : ` ${styles.reviewWorkspace} ${styles.imageReview}${refining ? ` ${styles.refining}` : ''}`}` : styles.workspace}
        style={directEditor ? { '--review-gap': spacing.md, '--review-motion': motion.quick } as CSSProperties : undefined}>
        <section className={directEditor ? undefined : `${styles.panel} ${styles.fields}`} aria-label="Content design" tabIndex={directEditor ? 0 : undefined}>
          {!directEditor && connected && supportsFlyer(draft.kind) && <div className={styles.actions}>
            <Button variant={studioFlyer ? 'primary' : 'secondary'} aria-pressed={studioFlyer} onClick={() => {
              if (studioFlyer) return
              const wasLegacyBanner = banner && draft.artworkImage === undefined && !!draft.image && !photoCropId(draft.image, tenant)
              const previousCover = legacyArticleCover && !draft.artworkImage ? articleCover(draft) : null
              update({ artwork: 'template', flyerOutput: draft.flyerOutput ?? websiteOutputFor(draft.kind),
                ...(previousCover ? { artworkImage: previousCover.src, artworkAlt: previousCover.alt } : {}),
                ...(wasLegacyBanner ? { artworkImage: draft.image, artworkAlt: draft.imageAlt, image: '', imageAlt: '' } : {}) })
            }}>Use Studio</Button>
            <Button variant={draft.artwork === 'upload' ? 'primary' : 'secondary'} aria-pressed={draft.artwork === 'upload'} onClick={() => update({ artwork: 'upload' })}>Upload image</Button>
          </div>}
          {banner && !connected && <div className={styles.actions}>{(['template', 'upload'] as const).map(value => <Button key={value} variant={draft.artwork === value ? 'primary' : 'secondary'} aria-pressed={draft.artwork === value} onClick={() => update({ artwork: value })}>{value === 'template' ? 'Use Template' : 'Upload artwork'}</Button>)}</div>}
          {studioFlyer ? <EventFlyerEditor key={focusedDesign ? 'studio-design' : `${draft.id}:${draft.image}`} draft={draft}
            onRefining={setRefining} onReplace={next => {
              setRetry(null); setErrors([])
              const protect = directEditor && next.designReview === 'draft' && savedDesigns.some(item => item.id === next.id && isApprovedDesign(item))
              setDraft(protect ? nextDesignVersion(next, visibleItems) : next)
            }} approving={operation === 'approve'} tenant={tenant} brand={brand.context} onChange={update}
            onApprove={approved => saveDesign(approved, 'approve')}
            onPreview={setFlyerPhotoPreview} onStatus={text => { setRetry(null); setErrors([]); setMessage(text) }} onChoosePhoto={() => setChoosingPhoto(true)}
            uploadingPhoto={uploadingPhoto} onGenerating={setGeneratingDesign}
            savedTemplates={savedTemplates} onUploadPhoto={uploadStudioPhoto} />
            : uploadedArtwork ? <>{imageUpload(true)}{(articleArtwork ? articleCover(draft).src : draft.artworkImage ?? draft.image) && <div>
              <label htmlFor="studio-artworkAlt">Image description</label>
              <Input id="studio-artworkAlt" value={articleArtwork ? articleCover(draft).alt : draft.artworkAlt ?? draft.imageAlt}
                onChange={event => update(articleArtwork && !draft.artworkImage ? { imageAlt: event.target.value } : { artworkAlt: event.target.value })} />
            </div>}</> : <>
            {banner && <><label><input type="checkbox" checked={draft.includeLogo !== false} onChange={event => update({ includeLogo: event.target.checked })} /> Include Logo</label><div><label>Design</label><div className={styles.designPicker}>{eventThemes.map(theme => <ControlButton type="button" kind="toggle" key={theme.id} aria-label={`Choose ${theme.label} design`} aria-pressed={eventTreatment(draft).id === theme.id} selected={eventTreatment(draft).id === theme.id} onClick={() => update({ designId: theme.id, posterLayout: undefined })}><div className={styles.designThumbnail} style={{ background: theme.background, color: theme.foreground }}><strong>{theme.label}</strong>{theme.layout === 'workshop' ? <NotebookPen /> : theme.layout === 'portrait' ? <Mic /> : <Guitar />}</div><span>{theme.label}</span></ControlButton>)}</div></div></>}
            {imageFields}
            {banner && imageLayoutControls}
          </>}
          {draft.kind === 'article' && field('credit', 'Photo / contributor credit (optional)')}
          {connected && !studioFlyer && <>
            {banner && draft.image && photoCropId(draft.image, tenant) && <SurfacePanel appearance="flat">
              <div className={styles.uploadedPhoto}>
                {/* eslint-disable-next-line @next/next/no-img-element -- The private crop uses this session. */}
                <img className={styles.thumbnail} src={draft.image} alt="" />
                <span>{draft.imageFileName || 'Supporting photo'}</span>
                <Button variant="ghost" size="sm" onClick={() => update({ image: '', imageFileName: '', imageFileType: '', imageAlt: '' })}>Remove supporting photo</Button>
              </div>
            </SurfacePanel>}
            <div><Button variant="secondary" onClick={() => setChoosingPhoto(true)}>{banner ? 'Choose supporting photo' : 'Choose approved photo'}</Button></div>
          </>}
          {!directEditor && (connected ? <StudioBrandReferences tenant={tenant} kind={draft.kind} {...brand} /> : references)}
        </section>
        {!designSetup && <aside id="studio-live-preview" className={styles.preview} style={directEditor ? { gap: spacing.sm } : undefined}
          aria-label="Live preview" tabIndex={directEditor ? 0 : undefined}>
          {!directEditor && <h2>Preview</h2>}
          <div className={directEditor ? `${styles.printArtwork} ${styles.fitArtwork}` : undefined} ref={directEditor && studioSection === 'editor' ? printArtworkRef : undefined}
            data-student-photos={directEditor && photoCropId(draft.image, tenant) ? 'true' : undefined}>
            {directEditor && generatingDesign && flyerSize && <div className={styles.generationFrame}
              style={{ '--art-ratio': flyerSize.width / flyerSize.height, '--glow': interaction.selected,
                '--shine': colors.surface } as CSSProperties} aria-hidden="true">
              {!hasGeneratedDesign(draft) && <SkeletonBlock height="100%" />}
              <p className={styles.generationLabel}>{hasGeneratedDesign(draft) ? 'Refining your design…' : 'Creating your design…'}</p>
              <div className={styles.lightSweep}>
                <Sparkle size={20} fill="currentColor" /><Sparkle size={12} fill="currentColor" /><Sparkle size={16} fill="currentColor" />
              </div>
            </div>}
            {(!directEditor || !generatingDesign || hasGeneratedDesign(draft) || !flyerSize) &&
              <ContentPreview draft={studioFlyer && flyerPhotoPreview ? { ...draft, image: flyerPhotoPreview } : draft}
                mode={draft.kind === 'article' ? 'story' : 'digital'} studioFlyer={studioFlyer} brand={brand.context} />}
          </div>
          {directEditor && flyerSize && <span style={{ ...typography.helper, color: colors.textSecondary, textAlign: 'center' }}>
            {flyerPlatforms.find(item => item.id === draft.flyerOutput?.platform)?.label ?? 'Custom'} · {flyerSize.width} × {flyerSize.height}
          </span>}
        </aside>}
      </div>}
      {!directEditor && step === 2 && <section className={styles.final} aria-label="Final preview"><h2>Final Preview</h2><div className={styles.printArtwork} ref={printArtworkRef} data-student-photos={connected && photoPaths(draft).some(path => photoCropId(path, tenant)) ? 'true' : undefined}><ContentPreview draft={draft} mode={draft.kind === 'article' ? 'story' : 'digital'} studioFlyer={studioFlyer} brand={brand.context} /></div><div className={styles.actions}>{!studioFlyer && placements(draft).map(place => <span className={styles.eyebrow} key={place}>{place}</span>)}</div></section>}
      {!directEditor && !!errors.length && <ul role="alert" className={styles.errors}>{errors.map(error => <li key={error}>{error}</li>)}</ul>}
      {!directEditor && <footer className={styles.wizardFooter}><Button variant="secondary" onClick={() => { setErrors([]); if (step > 0) setStep(step - 1); else goHome() }}>Back</Button><div className={styles.footerForward}><Button variant="ghost" onClick={() => save('draft')}>Save draft</Button>{step === 2 ? <>{contextualFlyer && <Button disabled={!!flyerPhotoPreview} onClick={() => void attachStudioArtwork()}>Use this artwork</Button>}{studioFlyer && <Button variant="secondary" onClick={() => void exportFlyer(true)}>Download PNG</Button>}{banner && (!studioFlyer || flyerSize?.use === 'print') && <Button variant="secondary" onClick={() => void exportFlyer()}>{studioFlyer ? 'Print or save PDF' : 'Print'}</Button>}{!contextualFlyer && <ConfirmActionButton disabled={busy} loadingLabel="Publishing" onClick={() => save('published')}>Publish to Website</ConfirmActionButton>}</> : <Button onClick={() => { const problems = studioFlyer && step === 1 && flyerPhotoPreview ? ['Save or discard the photo edit before continuing.'] : studioFlyer && step === 1 && !flyerSize ? ['Choose a valid flyer size.'] : studioStepErrors(draft, step); if (problems.length) setErrors(problems); else { setErrors([]); setStep(step + 1) } }}>Next</Button>}</div></footer>}
    </div>}

  </main></fieldset>
    {choosingPhoto && draft && <StudentPhotoPicker key={draft.id} tenant={tenant} portrait={banner} keepFullFrame={studioFlyer} requestedUse={studioFlyer ? flyerSize?.use : undefined}
    onClose={() => setChoosingPhoto(false)} onChoose={({ url, title }) => {
      update(articleArtwork
        ? { ...clearLegacyArticleCover, artworkImage: url, artworkFileName: title, artworkFileType: 'image/jpeg', artworkAlt: '' }
        : { image: url, imageFileName: title, imageFileType: 'image/jpeg', imageAlt: '',
          ...(banner && !studioFlyer ? { artworkImage: draft.artworkImage ?? (photoCropId(draft.image, tenant) ? '' : draft.image) } : {}) })
      setChoosingPhoto(false)
    }} />}{publishedResult && <ActionConfirmation message={connected ? `“${publishedResult.title}” published.` : `“${publishedResult.title}” published in this prototype only. Nothing was sent to the website.`} onClose={() => { setPublishedResult(null); setDraft(null); setStep(0); setMessage(''); setErrors([]) }} />}</div>
}

function ContentPreview({ draft, mode, studioFlyer, brand }: { draft: StudioDraft; mode: string; studioFlyer?: boolean; brand?: BrandContext }) {
  // A generated design already carries the official logo from the server compositor, so the
  // canvas overlay is gated here. Contextual renderers without stored artwork keep their logo.
  if (studioFlyer && draft.artworkImage) {
    // eslint-disable-next-line @next/next/no-img-element -- Private generated artwork.
    return <img key={draft.artworkImage} className={styles.artwork} src={draft.artworkImage} alt={draft.artworkAlt || 'Generated design artwork'} />
  }
  if (studioFlyer) return <FlyerCanvas draft={draft} brand={brand} />
  const cover = draft.kind === 'article' ? articleCover(draft) : { src: draft.image, alt: draft.imageAlt }
  // Browser-local data URLs must stay local; do not send prototype uploads to an image optimizer.
  // eslint-disable-next-line @next/next/no-img-element
  const image = cover.src ? <img className={styles.artwork} src={cover.src} alt={cover.alt || 'Uploaded artwork preview'} /> : <div className={styles.placeholder}>Your supplied image will appear here.</div>
  const cta: ReactNode = draft.ctaLabel && safeCta(draft.ctaUrl) ? <a href={draft.ctaUrl} target="_blank" rel="noreferrer" style={{ color: colors.link }}>{draft.ctaLabel} ↗</a> : null
  if (['event', 'deadline', 'announcement'].includes(draft.kind) && draft.artwork === 'upload') {
    const artwork = draft.artworkImage ?? draft.image
    // eslint-disable-next-line @next/next/no-img-element
    return artwork ? <img className={styles.artwork} src={artwork} alt={draft.artworkAlt ?? draft.imageAlt} /> : <div className={styles.placeholder}>Upload artwork</div>
  }
  if (draft.kind === 'social') {
    let post: ReturnType<typeof canonicalCommunityUrl> | null = null
    try { post = canonicalCommunityUrl(draft.socialUrl) } catch { /* Show a neutral preview until the URL is valid. */ }
    return <div className={styles.panel}><p className={styles.eyebrow}>{post?.platform || 'Social post'} · preview reference</p>{image}<h3>{draft.title || 'Curated community post'}</h3>{post ? <a href={post.url} target="_blank" rel="noreferrer" style={{ color: colors.link }}>Open original {post.platform} post ↗</a> : null}</div>
  }
  if (draft.kind === 'article') return <article className={`${styles.panel} ${styles.story}`}>{image}<p className={styles.eyebrow}>{draft.category || 'Article'}{draft.publishedAt ? ` · ${new Date(draft.publishedAt).toLocaleDateString('en-US')}` : ''}</p><h3>{draft.title || 'Your story headline'}</h3>{draft.credit && <p className={styles.small}>{draft.credit}</p>}<p>{draft.summary || 'A short introduction to the story.'}</p>{mode === 'story' && <><p>{draft.body || 'The full story will appear here.'}</p>{cta}</>}</article>
  return <EventPoster draft={draft} />
}

function EventPoster({ draft }: { draft: StudioDraft }) {
  const theme = eventTreatment(draft)
  const layout = theme.layout
  const date = /^\d{4}-\d{2}-\d{2}$/.test(draft.date) ? new Date(`${draft.date}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' }) : draft.kind === 'announcement' ? '' : 'Date to be announced'
  const time = /^\d{2}:\d{2}$/.test(draft.time) ? new Date(`2000-01-01T${draft.time}:00Z`).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' }) : ''
  return <article className={`${styles.eventPoster} ${styles[layout]} ${draft.imageLayout === 'overlay' ? styles.overlayPhoto : styles.separatePhoto}`} style={{ backgroundColor: theme.background, color: theme.foreground, '--poster-background': theme.background } as CSSProperties} aria-label={`${theme.label} poster`}>
    {draft.image ? /* Browser-local supporting photos stay out of the image optimizer. */
      // eslint-disable-next-line @next/next/no-img-element
      <img className={styles.supportingPhoto} src={draft.image} alt={draft.imageAlt || 'Supporting photo preview'} /> : null}
    <div className={styles.posterContent}><h3>{draft.title || 'Your headline'}</h3>{!draft.image && <div className={styles.musicGraphic} aria-hidden="true">{layout === 'workshop' ? <NotebookPen /> : layout === 'portrait' ? <Mic /> : layout === 'instruments' || layout === 'ensemble' ? <><Guitar /><Drum /><Guitar /></> : <><Mic /><Guitar /></>}</div>}<div className={styles.posterDetails}><strong>{date}{time && <><br />{time}</>}</strong>{draft.summary && <p>{draft.summary}</p>}{draft.location && <p className={styles.posterLocation}>{draft.location}</p>}{draft.ctaLabel.trim() && <p className={styles.posterCta}>{draft.ctaLabel}</p>}</div>
      {draft.includeLogo !== false && <div className={styles.posterBrand}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img style={{ filter: posterLogoFilter(theme.foreground) }}
          src="https://res.cloudinary.com/diy08lj9x/image/upload/v1780713493/Asset_1_2x_a5hm0v.png" alt="Headliner Music Academy" />
      </div>}
    </div>
  </article>
}

function DesignThumbnail({ src }: { src: string }) {
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading')
  if (state === 'failed') return null
  return <div className={styles.thumbnail} style={{ position: 'relative', display: 'block', background: colors.surfaceMuted }}>
    {state === 'loading' && <SkeletonBlock height="100%" />}
    {/* eslint-disable-next-line @next/next/no-img-element -- Authenticated finished artwork, never a raw or source photo. */}
    <img src={src} alt="" loading="lazy" decoding="async" onLoad={() => setState('ready')} onError={() => setState('failed')}
      style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'contain' }} />
  </div>
}
