'use client'

import { useEffect, useRef, useState } from 'react'
import { ArrowUp, MessageCircle } from 'lucide-react'
import { Button, DenseSectionPanel, Input } from '@/components/academy/ui'
import { SlidePanel } from '@/components/ui/SlidePanel'
import { SlidePanelHeader } from '@/components/ui/SlidePanelHeader'
import { SlidePanelContent } from '@/components/ui/SlidePanelContent'
import { LoadingSkeleton } from '@/components/ui/LoadingSkeleton'
import { spacing } from '@/lib/tokens'
import { answerFamilyQuestion, requestedRecord, type AskContext, type AskDestination, type FamilyAnswer } from '@/lib/academy/parent-ask'
import type { PortalRecords } from '@/lib/academy/parent-portal-records'
import styles from './ParentPortal.module.css'

export type AskRead = (signal: AbortSignal) => Promise<PortalRecords>
const examples = ['When is my next lesson?', 'How much do I owe?', 'How many makeup credits do I have?', 'Show my subscriptions']
const grouped = { display: 'flex', alignItems: 'center', gap: spacing.sm }

export function ParentAsk({ read, section, onOpen }: { read: AskRead; section: string; onOpen: (target: AskDestination) => boolean }) {
  const [open, setOpen] = useState(false)
  const [question, setQuestion] = useState('')
  const [answer, show] = useState<FamilyAnswer>()
  const [busy, setBusy] = useState(false)
  const previous = useRef<AskContext>({})
  const pending = useRef<AbortController | null>(null)
  useEffect(() => () => pending.current?.abort(), [])
  function close() {
    pending.current?.abort()
    previous.current = {}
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
  async function run(text: string, opening?: AskDestination) {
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
      if (signal.aborted) return
      const result = requestedRecord(current, text, previous.current) ?? answerFamilyQuestion(current, text)
      if (opening) {
        const target = result.destination
        if (!target || target.section !== opening.section || target.student !== opening.student ||
            target.invoice !== opening.invoice || result.title !== answer?.title || result.scope !== answer?.scope) {
          previous.current = {}
          show({ title: 'That record has changed or is unavailable. Please ask again.' })
          return
        }
        if (onOpen(target)) close()
        else show({ title: 'Finish or cancel the new dependent form first. Your draft is still there.' })
        return
      }
      previous.current = result.context ?? {}
      show(result)
    } catch {
      if (signal.aborted) return
      previous.current = {}
      show({ title: 'I couldn’t verify your records. Please try again.' })
    } finally {
      if (!signal.aborted) setBusy(false)
    }
  }
  const first = section === 'billing' ? 1 : section === 'makeups' ? 2 : section === 'account' ? 3 : 0
  const suggestions = [...examples.slice(first), ...examples.slice(0, first)]
  return <>
    <Button size="sm" variant="secondary" aria-haspopup="dialog" onClick={() => setOpen(true)}>
      <MessageCircle size={15} aria-hidden="true" />Ask
    </Button>
    <SlidePanel isOpen={open} onClose={close} ariaLabel="Ask" width="min(100vw, 480px)">
      <SlidePanelHeader title="Ask" onClose={close} />
      <SlidePanelContent>
        <form style={grouped} onSubmit={e => { e.preventDefault(); void run(question) }}>
          <Input aria-label="Question" placeholder="What would you like to know?" autoComplete="off" maxLength={200}
            value={question} onChange={e => { setQuestion(e.target.value); show(undefined) }} readOnly={busy} />
          <Button aria-label="Submit question" type="submit" disabled={busy || !question.trim()}><ArrowUp size={18} aria-hidden="true" /></Button>
        </form>
        {busy && <LoadingSkeleton label="Checking family records" />}
        <div aria-live="polite" hidden={!answer}>
          {answer && <DenseSectionPanel title={answer.title} headingLevel="h2"
            actions={answer.destination && <Button size="sm" variant="secondary"
              onClick={() => run(question, answer.destination)}>{answer.destination.label}</Button>}
            contentStyle={{ display: 'grid', gap: spacing.md }}>
            {answer.scope && <span className={styles.muted}>{answer.scope}</span>}
            {answer.lines?.map((line, i) => <div key={i} style={{ overflowWrap: 'anywhere' }}>
              <div>{line.text}</div>
              {line.details?.map((detail, index) => <div key={index} className={styles.muted}>{detail}</div>)}
            </div>)}
          </DenseSectionPanel>}
        </div>
        {!busy && !answer && <div style={{ display: 'grid', gap: spacing.sm, justifyItems: 'start' }}>
          {suggestions.map(q => <Button variant="secondary" size="sm" key={q} onClick={() => run(q)}>{q}</Button>)}
        </div>}
      </SlidePanelContent>
    </SlidePanel>
  </>
}
