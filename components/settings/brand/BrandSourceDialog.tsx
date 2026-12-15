'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { LoadingButton } from '@/components/ui/LoadingButton'
import { Modal, ModalBody, ModalFooter, ModalHeader } from '@/components/ui/Modal'
import { Notice } from '@/components/ui/Notice'
import { Select } from '@/components/ui/Select'
import { Textarea } from '@/components/ui/Textarea'
import BrandWebsiteImport from '@/components/settings/BrandWebsiteImport'
import { maxVoiceSourceLength, requestBrandSource } from '@/lib/brand-portal'
import { colors, radius, spacing, typography } from '@/lib/tokens'

type SourceMethod = 'github' | 'upload' | 'paste' | 'website'
export type WebsiteIdentity = { url: string; canEmbed: boolean; colors: string[]; heading: string; body: string }

const excerpt = (text: string) => {
  const trimmed = text.trim()
  return trimmed.length > 600 ? `${trimmed.slice(0, 600).trimEnd()}…` : trimmed
}

/** Source management: import first, review what arrived, then place it in the writing guidelines. */
export function BrandSourceDialog({ tenant, website, onClose, onUseWriting, onApplyWebsite }: {
  tenant: string
  website: string
  onClose: () => void
  onUseWriting: (source: { text: string; source: string; name: string }) => void
  onApplyWebsite: (identity: WebsiteIdentity) => Promise<void>
}) {
  const [method, setMethod] = useState<SourceMethod>('github')
  const [githubUrl, setGithubUrl] = useState('')
  const [token, setToken] = useState('')
  const [pasted, setPasted] = useState('')
  const [review, setReview] = useState<{ text: string; source: string; name: string } | null>(null)
  const [identity, setIdentity] = useState<WebsiteIdentity | null>(null)
  const [busy, setBusy] = useState<'github' | ''>('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const choose = (next: SourceMethod) => {
    setMethod(next); setError(''); setReview(null); setIdentity(null)
  }

  const importGithub = async () => {
    setBusy('github'); setError('')
    try {
      const result = await requestBrandSource<{ source: string; text: string }>(tenant, 'github', {
        url: githubUrl.trim(), ...(token ? { token } : {}),
      })
      const name = result.source.split('/').pop() || 'Imported document'
      setReview({ text: result.text, source: result.source, name })
      setToken('')
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'GitHub could not import this file.') }
    finally { setBusy('') }
  }

  const readFile = async (file: File) => {
    setError('')
    if (!/\.(md|markdown|txt)$/i.test(file.name) || file.size > 4 * maxVoiceSourceLength) {
      setError('Choose a Markdown or text document up to 50,000 characters.'); return
    }
    try {
      const text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer()).trim()
      if (!text || text.length > maxVoiceSourceLength) throw new Error()
      setReview({ text, source: file.name.slice(0, 2048), name: file.name })
    } catch { setError('Choose a readable Markdown or text document up to 50,000 characters.') }
  }

  const applyWebsite = async () => {
    if (!identity) return
    setSaving(true); setError('')
    try { await onApplyWebsite(identity) } catch (failure) { setError(failure instanceof Error ? failure.message : 'The website could not be applied.') }
    finally { setSaving(false) }
  }

  return <Modal isOpen onClose={busy || saving ? undefined : onClose} layout="fixed" ariaLabel="Add source">
    <ModalHeader title="Add source" onClose={onClose} />
    <ModalBody>
      <div style={{ display: 'grid', gap: spacing.lg }}>
        <Select label="Add from" value={method} onChange={event => choose(event.target.value as SourceMethod)}>
          <option value="github">GitHub</option>
          <option value="upload">Upload document</option>
          <option value="paste">Paste text</option>
          <option value="website">Website</option>
        </Select>
        {method === 'github' && <div style={{ display: 'grid', gap: spacing.md }}>
          <Input label="GitHub file link" type="url" maxLength={2048} value={githubUrl} placeholder="https://github.com/your-org/brand/blob/main/voice.md"
            onChange={event => setGithubUrl(event.target.value)} />
          <Input label="Token for a private file" type="password" autoComplete="off" maxLength={260} value={token}
            hint="Optional. Used for this import only and never saved." onChange={event => setToken(event.target.value)} />
          <div><LoadingButton loading={busy === 'github'} loadingLabel="Importing…" variant="secondary"
            disabled={busy !== '' || !githubUrl.trim()} onClick={() => void importGithub()}>
            {busy === 'github' ? 'Importing…' : 'Import from GitHub'}
          </LoadingButton></div>
        </div>}
        {method === 'upload' && <div>
          <Input label="Document" type="file" accept=".md,.markdown,.txt" hint="Markdown or text, up to 50,000 characters."
            onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; if (file) void readFile(file) }} />
        </div>}
        {method === 'paste' && <div style={{ display: 'grid', gap: spacing.md }}>
          <Textarea label="Paste your guidelines" rows={8} maxLength={maxVoiceSourceLength} value={pasted}
            onChange={event => setPasted(event.target.value)} />
          <div><Button variant="secondary" disabled={!pasted.trim()} onClick={() => setReview({ text: pasted.trim(), source: 'Pasted text', name: 'Pasted text' })}>
            Use this text
          </Button></div>
        </div>}
        {method === 'website' && <div style={{ display: 'grid', gap: spacing.md }}>
          <BrandWebsiteImport tenant={tenant} website={website} onApply={setIdentity} />
          {identity && <div style={{ padding: spacing.md, border: `1px solid ${colors.border}`, borderRadius: radius.md, display: 'grid', gap: spacing.xs }}>
            <span style={{ ...typography.label, color: colors.text, overflowWrap: 'anywhere' }}>{identity.url}</span>
            <span style={{ ...typography.helper, color: colors.textMuted }}>
              {identity.colors.length} colours · {identity.heading || 'default heading font'} · {identity.body || 'default body font'}
            </span>
          </div>}
        </div>}
        {review && <div style={{ display: 'grid', gap: spacing.sm, padding: spacing.md, border: `1px solid ${colors.border}`, borderRadius: radius.md }}>
          <span style={{ ...typography.label, color: colors.text, overflowWrap: 'anywhere' }}>{review.name}</span>
          <span style={{ ...typography.helper, color: colors.textMuted }}>Review before it replaces anything.</span>
          <p style={{ margin: 0, ...typography.bodySmall, color: colors.textSecondary, whiteSpace: 'pre-wrap', maxHeight: 200, overflow: 'auto' }}>{excerpt(review.text)}</p>
        </div>}
        {error && <Notice variant="error">{error}</Notice>}
      </div>
    </ModalBody>
    <ModalFooter>
      <Button variant="secondary" onClick={onClose} disabled={!!busy || saving}>Cancel</Button>
      {method === 'website'
        ? <LoadingButton loading={saving} loadingLabel="Applying…" disabled={!identity || saving} onClick={() => void applyWebsite()}>
          Apply to visual identity
        </LoadingButton>
        : <Button disabled={!review || !!busy} onClick={() => review && onUseWriting(review)}>Use this source</Button>}
    </ModalFooter>
  </Modal>
}

