'use client'

import { useContext, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { Film } from 'lucide-react'
import { DashboardFocusContext } from '@/components/layout/DashboardFocusContext'
import { Button } from '@/components/ui/Button'
import { ControlButton } from '@/components/ui/ControlButton'
import { DenseSectionPanel } from '@/components/ui/DenseSectionPanel'
import { Disclosure } from '@/components/ui/Disclosure'
import { Input } from '@/components/ui/Input'
import { LoadingSkeleton } from '@/components/ui/LoadingSkeleton'
import { PageHeader } from '@/components/ui/PageHeader'
import { SectionTitle } from '@/components/ui/SectionTitle'
import { Select } from '@/components/ui/Select'
import { Textarea } from '@/components/ui/Textarea'
import { loadAccountContext } from '@/lib/account-context-client'
import { brandPortalUrl, type BrandRenderContext } from '@/lib/brand-portal'
import { getActiveTenantId } from '@/lib/tenant'
import { loadVideoProjects, saveVideoProject } from '@/lib/video-studio-library'
import { colors, spacing, typography } from '@/lib/tokens'
import { inspirationUrl, newVideoSession, parseVideoSession, validVideoCut, videoBriefErrors, videoFormat, videoLink,
  videoBrandContext, videoNeedsRender, videoPlatforms, videoRefinementInstructions, type VideoBrief, type VideoCut, type VideoRefinement, type VideoSession } from '@/lib/video-studio'
import workspace from './studio.module.css'
import styles from './VideoStudio.module.css'

/** Connect editing services here; the default shell never simulates a completed cut. */
export type VideoStudioServices = {
  render: (input: { brief: VideoBrief; previous?: VideoCut; direction: string; brand?: BrandRenderContext; signal: AbortSignal }) => Promise<VideoCut>
  download?: (cut: VideoCut) => Promise<void>
  openInCapcut?: (cut: VideoCut) => Promise<void>
}
const stack: CSSProperties = { display: 'grid', alignContent: 'start', gap: spacing.lg, minWidth: 0 }
const actions: CSSProperties = { display: 'flex', gap: spacing.sm, flexWrap: 'wrap', alignItems: 'center' }
const quiet: CSSProperties = { ...typography.bodySmall, color: colors.textSecondary, margin: 0 }

export default function VideoStudio() {
  const [tenant, setTenant] = useState('')
  const [ready, setReady] = useState(false)
  const [error, setError] = useState('')
  const [initial, setInitial] = useState<VideoSession>(newVideoSession)
  const [projectId, setProjectId] = useState('')
  const [brand, setBrand] = useState<BrandRenderContext>()
  useEffect(() => {
    let active = true
    const selected = new URLSearchParams(window.location.search).get('tenant') || getActiveTenantId()
    void loadAccountContext(selected).then(account => {
      if (!active) return
      if (!['owner', 'admin'].includes(account.roleKey ?? '')) throw new Error('Owner or Admin access required.')
      const query = new URLSearchParams(window.location.search)
      const projects = loadVideoProjects(window.localStorage, selected)
      const id = query.get('project')
      const project = id ? projects.find(item => item.id === id) : query.has('new') ? undefined : projects[0]
      if (id && !project) throw new Error('This saved video could not be found in this browser.')
      if (project) setInitial(project.session)
      setProjectId(project?.id ?? crypto.randomUUID())
      setTenant(selected)
      setReady(true)
      // The shared brand configuration is passed to the renderer; it never blocks the shell.
      void Promise.allSettled([
        fetch(`/api/brand-settings?tenant=${encodeURIComponent(selected)}&view=portal`, { cache: 'no-store' }),
        fetch(brandPortalUrl(selected), { cache: 'no-store' }),
      ]).then(async ([settingsResult, portalResult]) => {
        if (!active) return
        const settings = settingsResult.status === 'fulfilled' && settingsResult.value.ok ? await settingsResult.value.json() : null
        const portal = portalResult.status === 'fulfilled' && portalResult.value.ok ? await portalResult.value.json() : null
        if (active) setBrand(videoBrandContext(settings, portal?.design ?? null))
      })
    }).catch(failure => { if (active) { setError(failure instanceof Error ? failure.message : 'Video Studio could not be opened.'); setReady(true) } })
    return () => { active = false }
  }, [])
  return !ready ? <LoadingSkeleton label="Loading Video Studio" variant="cards" rows={2} /> : error
    ? <p role="alert">{error}</p> : <VideoStudioWorkspace key={projectId} tenant={tenant} projectId={projectId} initial={initial} brand={brand} />
}

/** The actual shell is also used with isolated service fixtures for interaction verification. */
export function VideoStudioWorkspace({ tenant, projectId, initial, services, brand }: { tenant: string; projectId?: string; initial: VideoSession; services?: VideoStudioServices; brand?: BrandRenderContext }) {
  const [id] = useState(() => projectId ?? crypto.randomUUID())
  const [session, setSession] = useState(initial)
  const [refining, setRefining] = useState(!!initial.pendingRefinement)
  const [refinement, setRefinement] = useState<VideoRefinement>(initial.pendingRefinement ?? { notes: '' })
  const [sourceUrl, setSourceUrl] = useState('')
  const [sourceName, setSourceName] = useState('')
  const [referenceUrl, setReferenceUrl] = useState('')
  const [referenceNotes, setReferenceNotes] = useState('')
  const [sourcePreview, setSourcePreview] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const controller = useRef<AbortController | null>(null)
  const focus = useContext(DashboardFocusContext)
  useLayoutEffect(() => { focus?.(true); return () => focus?.(false) }, [focus])
  useEffect(() => () => controller.current?.abort(), [])
  useEffect(() => {
    if (!dirty) return
    const leave = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = '' }
    window.addEventListener('beforeunload', leave)
    return () => window.removeEventListener('beforeunload', leave)
  }, [dirty])
  const brief = session.brief
  const cut = session.cut
  const pending = videoNeedsRender(session)
  const format = cut ?? videoFormat(brief)
  const platform = videoPlatforms.find(item => item.id === brief.platform) ?? videoPlatforms[0]
  const direction = cut ? videoRefinementInstructions(refinement) : brief.direction
  const patch = (changes: Partial<VideoBrief>) => {
    setSession(current => ({ ...current, brief: { ...current.brief, ...changes }, approved: false }))
    setDirty(true); setError(''); setNotice('')
  }
  const persist = (value: VideoSession, message: string) => {
    const saved = { ...value, pendingRefinement: !value.approved && refining && cut ? refinement : undefined }
    if (!parseVideoSession(saved)) { setError('Choose a valid platform and a duration from 5 to 120 seconds before saving.'); return false }
    try {
      saveVideoProject(window.localStorage, tenant, { id, updatedAt: new Date().toISOString(), session: saved })
      const url = new URL(window.location.href)
      url.searchParams.delete('new'); url.searchParams.set('project', id)
      window.history.replaceState(window.history.state, '', url)
      setDirty(false); setNotice(message); return true
    }
    catch { setError('The draft could not be saved in this browser. Keep this page open.'); return false }
  }
  const addSource = () => {
    const link = videoLink(sourceUrl)
    if (!link) { setError('Use a Google Drive folder/file link or a direct HTTPS MP4, MOV or WebM link.'); return }
    if (brief.sources.some(item => item.url === link.url)) { setError('This footage link is already added.'); return }
    if (brief.sources.length >= 20) { setError('Use up to 20 footage links.'); return }
    patch({ sources: [...brief.sources, { ...link, id: crypto.randomUUID(), name: sourceName.trim() || (link.kind === 'drive-folder' ? 'Drive folder' : link.kind === 'drive-file' ? 'Drive video' : 'Video clip') }] })
    setSourceUrl(''); setSourceName('')
  }
  const addReference = () => {
    const url = inspirationUrl(referenceUrl)
    if (!url) { setError('Use an HTTPS inspiration link.'); return }
    if (brief.inspiration.length >= 10) { setError('Use up to 10 inspiration links.'); return }
    if (brief.inspiration.some(item => item.url === url)) { setError('This inspiration link is already added.'); return }
    patch({ inspiration: [...brief.inspiration, { url, notes: referenceNotes.trim() }] })
    setReferenceUrl(''); setReferenceNotes('')
  }
  const render = async () => {
    if (busy || !services) return
    const errors = videoBriefErrors(brief)
    if (errors.length) { setError(errors.join(' ')); return }
    if (cut && !direction && !pending) { setError('Choose a refinement or add a direction.'); return }
    const abort = new AbortController()
    controller.current = abort
    setBusy(true); setError(''); setNotice('')
    try {
      const next = await services.render({ brief: structuredClone(brief), previous: cut, direction, brand, signal: abort.signal })
      if (abort.signal.aborted) return
      const requested = videoFormat(brief)
      if (!validVideoCut(next) || next.width !== requested?.width || next.height !== requested.height || next.duration > brief.duration + 0.1) throw new Error('The video did not match the requested size or duration.')
      setSession({ brief: structuredClone(brief), cut: next, renderedBrief: structuredClone(brief), approved: false,
        previous: cut && session.renderedBrief ? { cut, brief: structuredClone(session.renderedBrief) } : undefined })
      setRefinement({ notes: '' }); setRefining(false); setSourcePreview(undefined); setDirty(true)
    } catch (failure) { if (!abort.signal.aborted) setError(failure instanceof Error ? failure.message : 'The video could not be created.') }
    finally { if (!abort.signal.aborted) setBusy(false) }
  }
  const restore = () => {
    if (!session.previous || busy) return
    setSession({ brief: structuredClone(session.previous.brief), cut: session.previous.cut,
      renderedBrief: structuredClone(session.previous.brief), approved: false })
    setRefinement({ notes: '' }); setRefining(false); setError(''); setDirty(true)
  }
  const approve = () => {
    if (pending || busy || (refining && direction.trim())) return
    const next = { ...session, approved: true }
    if (persist(next, 'Video approved.')) { setSession(next); setRefining(false) }
  }
  const externalAction = async (action: (() => Promise<void>) | undefined) => {
    if (!action || busy) return
    setBusy(true); setError('')
    try { await action() } catch { setError('The video could not be exported. Try again.') } finally { setBusy(false) }
  }
  const optionGroup = <Key extends keyof Omit<VideoRefinement, 'notes'>>(
    key: Key, label: string, options: readonly { id: NonNullable<VideoRefinement[Key]>; label: string }[],
  ) => <fieldset style={{ ...stack, border: 0, padding: 0, margin: 0, gap: spacing.sm }}>
    <legend style={{ ...typography.label, marginBottom: spacing.sm }}>{label}</legend>
    <div style={actions}>{options.map(option => <ControlButton key={option.id} kind="toggle" type="button"
      selected={refinement[key] === option.id} aria-pressed={refinement[key] === option.id}
      onClick={() => setRefinement(current => ({ ...current, [key]: current[key] === option.id ? undefined : option.id }))}>{option.label}</ControlButton>)}</div>
  </fieldset>

  const output = <div style={stack}>
    <Select label="Platform" value={brief.platform} disabled={!!cut} onChange={event => {
      const next = videoPlatforms.find(item => item.id === event.target.value)
      if (next) patch({ platform: next.id, placement: next.placements[0].id })
    }}>{videoPlatforms.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}</Select>
    <Select label="Placement and size" value={brief.placement} disabled={!!cut} onChange={event => patch({ placement: event.target.value })}>
      {platform.placements.map(item => <option key={item.id} value={item.id}>{item.label} · {item.width} × {item.height}</option>)}
    </Select>
    <Input label="Duration (seconds)" type="number" min={5} max={120} value={brief.duration} disabled={!!cut} onChange={event => patch({ duration: Number(event.target.value) })} />
    <Select label="Video type" value={brief.type} onChange={event => patch({ type: event.target.value })}>
      <option value="performance">Performance highlight</option><option value="classroom">Classroom moment</option>
      <option value="event">Event invitation</option><option value="teacher">Teacher spotlight</option>
    </Select>
  </div>
  const footage = <div style={stack}>
    {!!brief.sources.length && <ul className={styles.sources} style={{ gap: spacing.md }}>{brief.sources.map(source => <li key={source.id} className={styles.linkRow} style={{ gap: spacing.sm }}>
      <div className={styles.linkText}><a href={source.url} target="_blank" rel="noreferrer" style={{ color: colors.link }}>{source.name}</a>
        <p style={quiet}>{source.kind === 'drive-folder' ? 'Google Drive folder' : source.kind === 'drive-file' ? 'Google Drive video' : 'Linked video'}</p></div>
      {source.kind === 'video' && !cut && <Button size="sm" variant="secondary" onClick={() => { setSourcePreview(source.url); setError('') }}>Preview source</Button>}
      <Button size="sm" variant="ghost" onClick={() => { patch({ sources: brief.sources.filter(item => item.id !== source.id) }); if (sourcePreview === source.url) setSourcePreview(undefined) }}>Remove</Button>
    </li>)}</ul>}
    <Input label="Google Drive folder or video link" type="url" value={sourceUrl} maxLength={2000} onChange={event => setSourceUrl(event.target.value)} />
    <Input label="Footage name" value={sourceName} placeholder="Headliner videos" maxLength={200} onChange={event => setSourceName(event.target.value)} />
    <div style={actions}><Button variant="secondary" onClick={addSource}>Add footage link</Button></div>
  </div>
  const content = <div style={stack}>
    <Textarea label="Opening headline" rows={2} maxLength={200} value={brief.headline} onChange={event => patch({ headline: event.target.value })} />
    <Textarea label="Supporting text" rows={3} maxLength={1000} value={brief.supportingText} onChange={event => patch({ supportingText: event.target.value })} />
    <Input label="Call to action" maxLength={200} value={brief.cta} onChange={event => patch({ cta: event.target.value })} />
    <label style={actions}><input type="checkbox" checked={brief.includeLogo} onChange={event => patch({ includeLogo: event.target.checked })} />Include school logo</label>
  </div>
  const inspiration = <div style={stack}>
    {!!brief.inspiration.length && <ul className={styles.sources} style={{ gap: spacing.md }}>{brief.inspiration.map(item => <li key={item.url} className={styles.linkRow} style={{ gap: spacing.sm }}>
      <div className={styles.linkText}><a href={item.url} target="_blank" rel="noreferrer" style={{ color: colors.link }}>{new URL(item.url).hostname}</a><p style={quiet}>{item.notes}</p></div>
      <Button variant="ghost" size="sm" onClick={() => patch({ inspiration: brief.inspiration.filter(value => value.url !== item.url) })}>Remove</Button>
    </li>)}</ul>}
    <Input label="Inspiration link" type="url" value={referenceUrl} maxLength={2000} onChange={event => setReferenceUrl(event.target.value)} />
    <Textarea label="What do you like about it?" rows={2} maxLength={1000} value={referenceNotes} onChange={event => setReferenceNotes(event.target.value)} />
    <div style={actions}><Button variant="secondary" onClick={addReference}>Add inspiration</Button></div>
  </div>

  return <div className={`${workspace.light} ${workspace.focusDesign}`}>
    <fieldset disabled={busy} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}><main className={workspace.shell}>
      <PageHeader title="Video Editor" subtitle={brief.name || undefined} breadcrumbs={[{ label: 'Studio', onClick: () => {
        if (dirty && !window.confirm('Leave this editor? Your changes are unsaved.')) return
        window.location.href = `/dashboard/website-content/studio?tenant=${encodeURIComponent(tenant)}`
      } }]}
        right={<Button variant="secondary" disabled={busy} onClick={() => persist(session, 'Video draft saved in this browser.')}>Save draft</Button>} />
      <div className={workspace.eventEditor}><div className={`${workspace.workspace} ${workspace.designWorkspace} ${workspace.reviewWorkspace}`}>
        <aside className={workspace.preview} aria-label="Video preview" style={{ gap: spacing.md }}>
          <SectionTitle style={{ margin: 0 }}>{cut ? 'Preview' : sourcePreview ? 'Source footage' : 'First cut'}</SectionTitle>
          <div className={`${workspace.printArtwork} ${styles.playerArea}`}
            style={{ containerType: 'size', maxWidth: 'none', marginInline: 0, '--video-ratio': `${format?.width ?? 1080} / ${format?.height ?? 1920}` } as CSSProperties}>
            {cut || sourcePreview ? <video key={cut?.src ?? sourcePreview} className={styles.player} controls playsInline preload="metadata"
              src={cut?.src ?? sourcePreview} aria-label={cut ? 'Video cut preview' : 'Source footage preview'}
              onError={() => setError('This video could not be played. Check the link and access.')} /> :
              <div className={styles.emptyFrame} style={{ '--video-ratio': `${format?.width ?? 1080} / ${format?.height ?? 1920}`,
                background: colors.espresso, color: colors.surface, gap: spacing.md, borderRadius: spacing.sm } as CSSProperties}>
                <Film size={40} aria-hidden="true" /><span>Your first cut</span>
                <span style={typography.bodySmall}>{brief.duration} seconds · {format?.width} × {format?.height}</span>
              </div>}
          </div>
          {sourcePreview && !cut && <p style={quiet}>Source footage</p>}
          {busy && <p role="status" style={quiet}>{cut ? 'Revising your video…' : 'Creating your first cut…'}</p>}
        </aside>
        <section className={styles.rail} aria-label="Video controls" style={stack}>
          {!!cut && !session.approved && <div style={actions}>
            <Button disabled={busy || pending || !!(refining && direction.trim())} onClick={approve}>Approve video</Button>
            <Button variant="secondary" onClick={() => {
              if (refining) {
                if (session.renderedBrief) setSession(current => ({ ...current, brief: structuredClone(session.renderedBrief ?? current.brief) }))
                setRefinement({ notes: '' })
              }
              setRefining(value => !value)
            }}>{refining ? 'Cancel' : 'Refine'}</Button>
            {session.previous && <Button variant="ghost" size="sm" onClick={restore}>Restore previous</Button>}
          </div>}
          {!!cut && <p style={quiet}>{platform.label} · {cut.width} × {cut.height} · {cut.duration} seconds</p>}
          {cut && pending && <p role="status" style={quiet}>Create a revised cut to include your changes.</p>}
          {error && <p role="alert" style={{ ...quiet, color: colors.error }}>{error}</p>}
          {notice && <p role="status" style={quiet}>{notice}</p>}
          {session.approved && cut ? <>
            <Button disabled={!services?.download || busy} onClick={() => void externalAction(services?.download && (() => services.download?.(cut) ?? Promise.resolve()))}>Download video</Button>
            <Button variant="secondary" disabled={!services?.openInCapcut || busy} onClick={() => void externalAction(services?.openInCapcut && (() => services.openInCapcut?.(cut) ?? Promise.resolve()))}>Open in CapCut</Button>
            <Button variant="ghost" onClick={() => { setSession(current => ({ ...current, approved: false })); setRefining(true); setDirty(true); setNotice('') }}>Refine video</Button>
          </> : <>
            {!cut && <>
              <Input label="Video name" maxLength={200} value={brief.name} placeholder="Band rehearsal highlights" onChange={event => patch({ name: event.target.value })} />
              <DenseSectionPanel title="Output" headingLevel="h2" unframed>{output}</DenseSectionPanel>
              <DenseSectionPanel title="Footage" headingLevel="h2" unframed>{footage}</DenseSectionPanel>
              <Disclosure summary="Content">{content}</Disclosure>
              <Disclosure summary="Inspiration">{inspiration}</Disclosure>
            </>}
            {(refining || !cut) && <>
              {cut && <>
                {optionGroup('pace', 'Pacing', [{ id: 'slower', label: 'Slower' }, { id: 'balanced', label: 'Balanced' }, { id: 'faster', label: 'Faster' }])}
                {optionGroup('focus', 'Focus', [{ id: 'performance', label: 'Performance' }, { id: 'students', label: 'Students' }, { id: 'teacher', label: 'Teacher' }])}
                {optionGroup('captions', 'Captions', [{ id: 'minimal', label: 'Minimal' }, { id: 'key-lines', label: 'Key lines' }, { id: 'full', label: 'Full dialogue' }])}
                {optionGroup('audio', 'Audio', [{ id: 'original', label: 'Original sound' }, { id: 'music', label: 'Music-led' }, { id: 'balanced', label: 'Balanced' }])}
              </>}
              <Textarea label={cut ? 'Anything else?' : 'Video direction'} rows={3} maxLength={1000} value={cut ? refinement.notes : brief.direction}
                placeholder="Start with the band playing, keep the pace lively, and finish with our logo."
                onChange={event => cut ? setRefinement(current => ({ ...current, notes: event.target.value })) : patch({ direction: event.target.value })} />
              {cut && <>
                <Disclosure summary="Content">{content}</Disclosure><Disclosure summary="Footage">{footage}</Disclosure>
                <Disclosure summary="Inspiration">{inspiration}</Disclosure>
              </>}
              {!!direction && cut && <p style={quiet}>{direction}</p>}
              {!services && <p style={quiet}>Video editing is not connected yet.</p>}
              <Button size="lg" disabled={!services || busy} onClick={() => void render()}>{busy ? 'Working…' : cut ? 'Create revised cut' : 'Create first cut'}</Button>
            </>}
          </>}
        </section>
      </div></div>
    </main></fieldset>
  </div>
}
