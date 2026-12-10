'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/Button'
import { DenseSectionPanel } from '@/components/ui/DenseSectionPanel'
import { Disclosure } from '@/components/ui/Disclosure'
import { Input } from '@/components/ui/Input'
import { Textarea } from '@/components/ui/Textarea'
import { maxVoiceSourceLength, requestBrandSource } from '@/lib/brand-portal'
import { colors, spacing, typography } from '@/lib/tokens'

export type BrandVoice = { voice: string; text: string; source: string; examples: string }

export default function BrandVoiceSettings({ tenant, initial, onSave }: {
  tenant: string
  initial: BrandVoice
  onSave: (voice: BrandVoice) => Promise<void>
}) {
  const [draft, setDraft] = useState(initial)
  const [original, setOriginal] = useState(initial)
  const [githubUrl, setGithubUrl] = useState(initial.source.startsWith('https://github.com/') ? initial.source : '')
  const [token, setToken] = useState('')
  const [work, setWork] = useState<'import' | 'analyze' | 'save' | null>(null)
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const stack = { display: 'grid', gap: spacing.md }
  const canSave = !work && JSON.stringify(draft) !== JSON.stringify(original)

  function change(patch: Partial<BrandVoice>) {
    setDraft(current => ({ ...current, ...patch }))
    setError('')
    setStatus('')
  }

  async function readFile(file: File) {
    if (!/\.(?:md|markdown|txt)$/i.test(file.name) || file.size > 4 * maxVoiceSourceLength) {
      setError('Choose a Markdown or text document up to 50,000 characters.')
      return
    }
    setWork('import')
    try {
      const text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer()).trim()
      if (!text || text.length > maxVoiceSourceLength || text.includes('\0')) throw new Error()
      change({ text, source: file.name.slice(0, 2048) })
      setStatus('Document loaded. Review and save your voice guidance.')
    } catch {
      setError('Choose a readable Markdown or text document up to 50,000 characters.')
    } finally {
      setWork(null)
    }
  }

  async function importGithub() {
    setWork('import')
    setError('')
    setStatus('')
    try {
      const result = await requestBrandSource<{ source: string; text: string }>(tenant, 'github', {
        url: githubUrl.trim(),
        ...(token ? { token } : {}),
      })
      change(result)
      setStatus('GitHub file imported. Review and save your voice guidance.')
    } catch (error) {
      setError(error instanceof Error ? error.message : 'GitHub could not import this file.')
    } finally {
      setToken('')
      setWork(null)
    }
  }

  async function suggest() {
    setWork('analyze')
    setError('')
    setStatus('')
    const form = new FormData()
    form.set('kind', 'voice')
    form.set('permission', 'true')
    form.set('text', draft.text.trim() || draft.voice.trim())
    try {
      const result = await requestBrandSource<{ guidance: string; examples: string }>(tenant, 'analyze', form)
      change({ voice: result.guidance, examples: result.examples })
      setStatus('Suggestions ready. Edit them and save when they sound right.')
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Studio could not suggest brand guidance.')
    } finally {
      setWork(null)
    }
  }

  async function save() {
    setWork('save')
    setError('')
    setStatus('')
    try {
      await onSave(draft)
      setOriginal(draft)
      setStatus('Brand voice saved.')
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Brand voice could not be saved.')
    } finally {
      setWork(null)
    }
  }

  return <DenseSectionPanel title="Brand voice" headingLevel="h2" actions={
    <Button onClick={() => void save()} disabled={!canSave}>{work === 'save' ? 'Saving…' : 'Save brand voice'}</Button>
  } style={{ marginBottom: spacing.xl }} contentStyle={stack}>
    <fieldset disabled={!!work} style={{ ...stack, border: 0, padding: 0, margin: 0 }}>
      <Textarea label="Source material" hint="Paste your brand guide, upload a document, or import a file from GitHub."
        rows={4} maxLength={maxVoiceSourceLength} value={draft.text} onChange={event => change({ text: event.target.value, source: event.target.value ? 'Pasted text' : '' })} />
      {draft.source && <p style={{ ...typography.helper, color: colors.textSecondary, margin: 0, overflowWrap: 'anywhere' }}>
        Source · {draft.source.startsWith('https://github.com/') ? <a href={draft.source} target="_blank" rel="noreferrer">{draft.source}</a> : draft.source}
      </p>}
      <Input label="Upload brand document" type="file" accept=".md,.markdown,.txt" hint="Markdown or text"
        onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; if (file) void readFile(file) }} />
      <Disclosure summary="Import from GitHub">
        <div style={{ ...stack, paddingBlock: spacing.md }}>
          <Input label="GitHub file link" type="url" value={githubUrl} maxLength={2048} onChange={event => setGithubUrl(event.target.value)}
            placeholder="https://github.com/your-org/brand/blob/main/voice.md" />
          <Input label="GitHub token for private files" type="password" autoComplete="off" value={token} maxLength={260}
            hint="Optional. Use a fine-grained read-only token. Studio uses it for this import and does not save it."
            onChange={event => setToken(event.target.value)} />
          <div><Button variant="secondary" disabled={!githubUrl.trim() || !!work} onClick={() => void importGithub()}>
            {work === 'import' ? 'Importing…' : 'Import GitHub file'}
          </Button></div>
        </div>
      </Disclosure>
      <div style={stack}>
        <div><Button variant="secondary" disabled={!!work || !(draft.text.trim() || draft.voice.trim())} onClick={() => void suggest()}>
          {work === 'analyze' ? 'Reading source…' : 'Suggest voice and examples'}
        </Button></div>
        <span style={{ ...typography.helper, color: colors.textSecondary }}>This sends the source text to OpenAI to draft guidance for your review.</span>
      </div>
      <Textarea label="Voice guidance" hint="The tone and wording Studio should use." rows={3} maxLength={10000}
        value={draft.voice} onChange={event => change({ voice: event.target.value })} />
      <Textarea label="Writing examples" hint="Edit or approve examples that sound like your brand." rows={3} maxLength={10000}
        value={draft.examples} onChange={event => change({ examples: event.target.value })} />
    </fieldset>
    {error && <p role="alert" style={{ color: colors.error, margin: 0 }}>{error}</p>}
    {status && <p role="status" style={{ color: colors.success, margin: 0 }}>{status}</p>}
  </DenseSectionPanel>
}
