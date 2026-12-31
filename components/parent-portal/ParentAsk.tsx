'use client'

import { useEffect, useRef, useState } from 'react'
import { ArrowRight, ArrowUp, MessageCircle } from 'lucide-react'
import { Button, DenseSectionPanel, Input, Select } from '@/components/academy/ui'
import { SlidePanel } from '@/components/ui/SlidePanel'
import { SlidePanelHeader } from '@/components/ui/SlidePanelHeader'
import { SlidePanelContent } from '@/components/ui/SlidePanelContent'
import { LoadingSkeleton } from '@/components/ui/LoadingSkeleton'
import { spacing } from '@/lib/tokens'
import { answerFamilyQuestion, type FamilyAnswer, type FamilySource } from '@/lib/academy/parent-ask'
import type { PortalRecords } from '@/lib/academy/parent-portal-records'
import { StudentSelector } from './ParentPortalSections'
import styles from './ParentPortal.module.css'

export type AskRead = (signal: AbortSignal) => Promise<PortalRecords>
const labels = { lessons: 'Lessons', home: 'Home', billing: 'Billing', makeups: 'Makeups' }
const examples = ['When is my next lesson?', 'How much do I owe?', 'How many makeup credits do I have?', 'Show my subscriptions']
const grouped = { display: 'flex', alignItems: 'center', gap: spacing.sm }

type Frequency = 'week' | 'month' | ''
function preference(key: string) {
  let value = ''
  try { value = localStorage.getItem(key) || '' } catch { /* Storage is optional. */ }
  const frequency: Frequency = value === 'week' || value === 'paused-week' ? 'week' :
    value === 'month' || value === 'paused-month' ? 'month' : ''
  return { frequency, paused: value.startsWith('paused-') }
}

export function ParentAsk({ family, tenant, read, section, selected, onSource }: {
  family: PortalRecords; tenant: string; read: AskRead; section: string; selected: string; onSource: (source: FamilySource) => void
}) {
  const key = JSON.stringify(['portal-lesson-summary', tenant, family.account.id, family.account.holderId])
  const [summary, setSummary] = useState(() => preference(key))
  const [saveFailed, setSaveFailed] = useState(false)
  const [open, setOpen] = useState(false)
  const [question, setQuestion] = useState('')
  const [student, choose] = useState('')
  const [answer, show] = useState<FamilyAnswer>()
  const [busy, setBusy] = useState(false)
  const pending = useRef<AbortController | null>(null)
  useEffect(() => () => pending.current?.abort(), [])
  function close() {
    pending.current?.abort()
    setOpen(false)
    setBusy(false)
    setQuestion('')
    show(undefined)
  }
  useEffect(() => {
    const hide = () => { if (document.hidden) close() }
    document.addEventListener('visibilitychange', hide)
    window.addEventListener('pagehide', close)
    window.addEventListener('popstate', close)
    return () => {
      document.removeEventListener('visibilitychange', hide)
      window.removeEventListener('pagehide', close)
      window.removeEventListener('popstate', close)
    }
  }, [])
  async function run(text: string, scope = student) {
    if (!text.trim() || busy) return
    pending.current?.abort()
    const controller = new AbortController()
    pending.current = controller
    const { signal } = controller
    setQuestion(text)
    show(undefined)
    setBusy(true)
    try {
      const current = await read(signal)
      if (!signal.aborted) show(answerFamilyQuestion(current, text, scope))
    } catch {
      if (!signal.aborted) show({ title: 'I couldn’t verify your records. Please try again.' })
    } finally {
      if (!signal.aborted) setBusy(false)
    }
  }
  function configure(frequency: Frequency, paused: boolean) {
    try {
      if (frequency) localStorage.setItem(key, (paused ? 'paused-' : '') + frequency)
      else localStorage.removeItem(key)
      setSaveFailed(false)
    } catch { setSaveFailed(true); return }
    setSummary({ frequency, paused })
    if (frequency && !paused) void run('Lessons this ' + frequency)
    else { setQuestion(''); show(undefined) }
  }
  function launch() {
    const saved = preference(key)
    setSummary(saved)
    choose(selected)
    setOpen(true)
    if (saved.frequency && !saved.paused) void run('Lessons this ' + saved.frequency, selected)
  }
  const first = section === 'billing' ? 1 : section === 'makeups' ? 2 : section === 'account' ? 3 : 0
  const suggestions = [...examples.slice(first), ...examples.slice(0, first)]
  function link(source: FamilySource) {
    return <Button variant="secondary" size="sm" onClick={() => { close(); onSource(source) }}>
      {source.invoice ? 'View invoice' : 'View ' + labels[source.section]} <ArrowRight size={14} aria-hidden="true" />
    </Button>
  }
  return <>
    <Button size="sm" variant="secondary" aria-haspopup="dialog" onClick={launch}>
      <MessageCircle size={15} aria-hidden="true" />Ask
    </Button>
    <SlidePanel isOpen={open} onClose={close} ariaLabel="Ask" width="min(100vw, 480px)">
      <SlidePanelHeader title="Ask" onClose={close} />
      <SlidePanelContent>
        {family.children.length > 1 && <StudentSelector students={family.children} selected={student}
          onSelect={id => { pending.current?.abort(); setBusy(false); choose(id); show(undefined) }} />}
        <form style={grouped} onSubmit={e => { e.preventDefault(); void run(question) }}>
          <Input aria-label="Question" placeholder="What would you like to know?" autoComplete="off" maxLength={200}
            value={question} onChange={e => { setQuestion(e.target.value); show(undefined) }} readOnly={busy} />
          <Button aria-label="Submit question" type="submit" disabled={busy || !question.trim()}><ArrowUp size={18} aria-hidden="true" /></Button>
        </form>
        {busy && <LoadingSkeleton label="Checking family records" />}
        <div aria-live="polite" hidden={!answer}>
          {answer && <DenseSectionPanel title={answer.title} headingLevel="h2" contentStyle={{ display: 'grid', gap: spacing.md }}
            actions={answer.source && link(answer.source)}>
            {answer.scope && <span className={styles.muted}>{answer.scope}</span>}
            {answer.lines?.map((line, i) => <div key={i} style={{ ...grouped, flexWrap: 'wrap' }}>
              <span>{line.text}</span>{line.source && link(line.source)}
            </div>)}
          </DenseSectionPanel>}
        </div>
        {!busy && <div style={{ display: 'grid', gap: spacing.sm, justifyItems: 'start' }}>
          {suggestions.filter(q => q !== question).map(q =>
            <Button variant="secondary" size="sm" key={q} onClick={() => run(q)}>{q}</Button>)}
        </div>}
        <div style={{ ...grouped, alignItems: 'end', flexWrap: 'wrap' }}>
          <Select label="Lesson summary when Ask opens on this device" disabled={busy}
            value={summary.frequency} onChange={e => configure(e.target.value as Frequency, false)}>
            <option value="">Off</option><option value="week">This week</option><option value="month">This month</option>
          </Select>
          {summary.frequency && <>
            <Button size="sm" variant="secondary" disabled={busy} onClick={() => configure(summary.frequency, !summary.paused)}>
              {summary.paused ? 'Resume summary' : 'Pause summary'}
            </Button>
            <Button size="sm" variant="secondary" disabled={busy} onClick={() => configure('', false)}>Stop summary</Button>
          </>}
          {saveFailed && <div role="alert">This browser couldn’t save your preference.</div>}
        </div>
      </SlidePanelContent>
    </SlidePanel>
  </>
}
