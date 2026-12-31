'use client'

import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { ArrowUp, CalendarDays, Expand, History, Plus, X } from 'lucide-react'
import { ConfirmActionButton } from '@/components/ui/ConfirmActionButton'
import { ControlButton } from '@/components/ui/ControlButton'
import { DenseSectionPanel } from '@/components/ui/DenseSectionPanel'
import { ResponsiveDataTable } from '@/components/ui/DataGridTable'
import { DetailField } from '@/components/ui/DetailField'
import { LessonSummary } from '@/components/ui/LessonSummary'
import { SectionTitle } from '@/components/ui/SectionTitle'
import { PageHeader } from '@/components/ui/PageHeader'
import { CalendarBookingBlock } from '@/components/enrollment/CalendarBookingBlock'
import { Button } from '@/components/ui/Button'
import { LoadingSkeleton } from '@/components/ui/LoadingSkeleton'
import { Modal } from '@/components/ui/Modal'
import { Textarea } from '@/components/ui/Textarea'
import { colors, typography } from '@/lib/tokens'
import { getActiveTenantId } from '@/lib/tenant'
import { loadAccountContext } from '@/lib/account-context-client'
import {
  createWorkspace,
  dismiss,
  respond,
  confirm,
  date,
  time,
  lessons,
  lessonRange,
} from '@/scripts/scheduling-mcp/workspace.mjs'
import { converse } from '@/scripts/scheduling-mcp/dialogue-agent.mjs'
import { topic } from '@/scripts/scheduling-mcp/topic.mjs'
import type { ReportingAskAnswer } from '@/lib/reporting-ask'
import styles from './Agent.module.css'

declare global {
  interface Window {
    odeonGenerate?: (input: unknown) => Promise<{ text: string }>
    odeonAdminReport?: (question: string, previous?: ReportingAskAnswer) => Promise<ReportingAskAnswer>
  }
}

type Lesson = {
  student: string
  start: string
  minutes: number
  teacher: string
  room: string
  subject: string
}
type Offer = { original: Lesson; proposed: Lesson; reference: string; action: string }
type Context = { student?: string; day?: number; at?: number; requested?: number; finishBy?: number }
type Turn = {
  report?: ReportingAskAnswer
  prompt: string
  text: string
  choices?: string[]
  offer?: Offer
  saved?: boolean
  keepOffer?: boolean
  context?: Context
}
type Thread = { lastReport?: ReportingAskAnswer; turns: Turn[]; context: Context; draft: string }
type Workspace = { school: ReturnType<typeof createWorkspace>['school']; threads: Thread[] }
const fresh = (): Thread => ({ turns: [], context: {}, draft: '' })
const theme = {
  '--ink': colors.text,
  '--muted': colors.textSecondary,
  '--paper': colors.surface,
  '--line': colors.border,
  '--soft': colors.surfaceMuted,
  '--font': typography.fontSans,
} as CSSProperties
const examples = ['Move Sarah’s piano lesson to Friday at 4', 'How much did we collect last month?']
const path = '/dashboard/agent'

const dateFormat = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
function reportText(answer: string) {
  return answer.replace(/\b\d{4}-\d{2}-\d{2}\b/g, value => dateFormat.format(new Date(value)))
}

function MoveReview({
  offer,
  choices,
  onConfirm,
}: {
  offer: Offer
  choices: string[]
  onConfirm: () => void
}) {
  const { original, proposed, action } = offer
  const review = action === 'Submit for review'
  const selected = time(proposed.start)
  const alternatives = choices.filter((t) => t !== selected)
  const shortDate = (l: Lesson) => date(l.start).replace(/^([A-Za-z]{3})[a-z]+/, '$1')
  const rows = [
    { label: 'Date', current: shortDate(original), proposed: shortDate(proposed) },
    { label: 'Time', current: lessonRange(original), proposed: lessonRange(proposed) },
    { label: 'Teacher', current: original.teacher, proposed: proposed.teacher },
    { label: 'Room', current: original.room, proposed: proposed.room },
  ]
  return (
    <DenseSectionPanel
      unframed
      title={
        <SectionTitle as="h3" variant="card">
          {original.student} · <LessonSummary instrument={original.subject} duration={original.minutes} />
        </SectionTitle>
      }
      contentStyle={{ display: 'grid', gap: 12 }}
    >
      <ResponsiveDataTable
        ariaLabel="Lesson comparison"
        rows={rows}
        getRowKey={(row) => row.label}
        emptyContent={null}
        minDesktopWidth={0}
        stickyHeader={false}
        columns={[
          { id: 'label', header: '', width: '4em', render: (row) => row.label },
          { id: 'current', header: 'Current', width: '1fr', render: (row) => row.current },
          {
            id: 'proposed',
            header: 'Proposed',
            width: '1fr',
            render: (row) => (row.current === row.proposed ? row.proposed : <strong>{row.proposed}</strong>),
          },
        ]}
      />
      <p>Only this lesson moves.</p>
      {review && (
        <p>
          Staff approval is required because the lesson starts within 24 hours. The current time stays booked
          until approval.
        </p>
      )}
      <div className={styles.actions}>
        <ConfirmActionButton key={offer.reference} onClick={onConfirm}>
          {review ? `Hold to request ${selected}` : `Hold to reschedule to ${selected}`}
        </ConfirmActionButton>
      </div>
      {alternatives.length > 0 && (
        <p style={typography.bodySmall}>
          {proposed.teacher} is also available at {alternatives.join(' and ')}.
        </p>
      )}
    </DenseSectionPanel>
  )
}

function Block({ lesson, label }: { lesson: Lesson; label: string }) {
  return (
    <DetailField label={label}>
      <CalendarBookingBlock>
        {date(lesson.start)} · {time(lesson.start)}
        <div>
          <LessonSummary instrument={lesson.subject} duration={lesson.minutes} />
        </div>
        <div>
          {lesson.teacher} · {lesson.room} room
        </div>
      </CalendarBookingBlock>
    </DetailField>
  )
}

export function AgentShortcut() {
  const pathname = usePathname()
  const [open, setOpen] = useState(false)
  useEffect(() => {
    setOpen(false)
    function shortcut(e: KeyboardEvent) {
      if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== 'j') return
      e.preventDefault()
      if (e.repeat) return
      if (pathname === path) document.getElementById('agent-input')?.focus()
      else setOpen((v) => !v)
    }
    window.addEventListener('keydown', shortcut)
    return () => window.removeEventListener('keydown', shortcut)
  }, [pathname])
  return (
    <Modal isOpen={open} size="lg" ariaLabel="Agent" onClose={() => setOpen(false)}>
      <Agent close={() => setOpen(false)} />
    </Modal>
  )
}

export function Agent({
  standalone = false,
  close,
  student,
  expand,
}: {
  standalone?: boolean
  close?: () => void
  student?: string
  expand?: () => void
}) {
  const pathname = usePathname()
  const router = useRouter()
  const [selected, setSelected] = useState('')
  const [overlay, setOverlay] = useState(false)
  const [revision, reload] = useState(0)
  const [thinking, setThinking] = useState(false)
  const request = useRef(0)
  useEffect(
    () => () => {
      request.current++
    },
    [],
  )
  const lastSaved = useRef<string | null>(null)
  const [key, setKey] = useState('')
  const [data, setData] = useState<Workspace>()
  const [error, setError] = useState('')
  const [view, setView] = useState<'chat' | 'history' | 'schedule'>('chat')
  const input = useRef<HTMLTextAreaElement>(null)
  const scroll = useRef<HTMLDivElement>(null)
  const current = data?.threads[0]
  const count = current?.turns.length
  const area = pathname.startsWith('/dashboard/calendar')
    ? 'Calendar'
    : pathname.startsWith('/dashboard/contacts')
      ? 'Contacts'
      : ''
  useEffect(() => {
    let live = true
    async function load() {
      const tenant = getActiveTenantId()
      const scope = standalone ? 'demo' : tenant + ':' + (await loadAccountContext(tenant)).membershipId
      if (!live) return
      const storageKey = 'odeon:fictional-admin:v2:' + scope
      const raw = localStorage.getItem(storageKey)
      lastSaved.current = raw
      const saved: Workspace = raw ? JSON.parse(raw) : createWorkspace()
      if (!Array.isArray(saved.threads) || !saved.school?.lessons) throw Error()
      if (!saved.threads.length) saved.threads.push(fresh())
      if (student && saved.threads[0].context.student !== student) {
        saved.threads.unshift({ ...fresh(), context: { student } })
      }
      setKey(storageKey)
      // Older local threads stored every preview. Only the latest is actionable.
      for (const thread of saved.threads) {
        const last = thread.turns.at(-1)
        if (last?.offer && !last.choices?.includes(time(last.offer.proposed.start)))
          last.choices = [time(last.offer.proposed.start), ...(last.choices ?? [])]
      }
      setData(saved)
    }
    load().catch(() => {
      if (live) setError('Could not open local history. Check browser storage and reload.')
    })
    return () => {
      live = false
    }
  }, [standalone, revision, student])
  useEffect(() => {
    if (view === 'chat' && key) {
      if (scroll.current) scroll.current.scrollTop = scroll.current.scrollHeight
      if (close || count) input.current?.focus({ preventScroll: true })
    }
  }, [count, key, view, close])
  useEffect(() => {
    if (!standalone || close) return
    function focus(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'j') {
        e.preventDefault()
        if (view === 'schedule') {
          if (!e.repeat) setOverlay((open) => !open)
          return
        }
        setView('chat')
        input.current?.focus()
      }
    }
    window.addEventListener('keydown', focus)
    return () => window.removeEventListener('keydown', focus)
  }, [standalone, close, view])
  if (error) return <p role="alert">{error}</p>
  if (!current || !data) return <LoadingSkeleton label="Loading conversations" />
  const workspace = data
  function save(next: Workspace) {
    request.current++
    setThinking(false)
    try {
      if (lastSaved.current !== localStorage.getItem(key)) {
        setError('Another tab updated this school. Reload before continuing.')
        return
      }
      const serialized = JSON.stringify(next)
      localStorage.setItem(key, serialized)
      lastSaved.current = serialized
      setData(next)
    } catch {
      setError('Could not save this change. Check browser storage and reload.')
    }
  }
  function activate(thread: Thread) {
    save({
      ...workspace,
      threads: [thread, ...workspace.threads.filter((t) => t !== thread && t.turns.length)],
    })
    setView('chat')
  }
  function selectTime(choice: string, clearDraft = false) {
    const next = structuredClone(workspace)
    const thread = next.threads[0]
    if (clearDraft) thread.draft = ''
    const active = thread.turns.at(-1)
    if (!active?.offer) return
    if (choice === time(active.offer.proposed.start)) return save(next)
    const result: Turn = { prompt: active.prompt, ...respond(next.school, thread.context, choice) }
    if (
      !result.offer ||
      result.offer.original.student !== active.offer.original.student ||
      time(result.offer.proposed.start) !== choice
    ) {
      active.text = 'That time is no longer available. Which time should I check?'
      active.offer = undefined
      active.choices = undefined
    } else {
      if (!active.keepOffer) active.text = result.text
      active.offer = result.offer
      thread.context = result.context ?? thread.context
    }
    save(next)
  }
  async function ask(prompt: string) {
    const thread = workspace.threads[0]
    prompt = prompt.trim()
    if (!prompt || thinking) return
    const id = ++request.current
    setThinking(true)
    const route = topic(prompt, Boolean(thread.context.student || thread.context.day != null))
    try {
      if (route !== 'schedule') {
        const previous = thread.lastReport
        const result = route === 'individual'
          ? { status: 'unavailable' as const, question: prompt, answer: 'Family billing and credit records are unavailable in this trial.' }
          : window.odeonAdminReport
            ? await window.odeonAdminReport(prompt, previous).catch(() => ({
                status: 'unavailable' as const, question: prompt, answer: 'Report unavailable. Try again.',
              }))
            : (await import('./demo-report')).demoReport(prompt, previous)
        if (request.current !== id) return
        const next = structuredClone(workspace)
        const current = next.threads[0]
        const last = current.turns.at(-1)
        if (last) {
          dismiss(next.school, last.offer)
          last.offer = undefined
          last.choices = undefined
        }
        current.context = {}
        current.draft = ''
        if (result.status === 'answered') current.lastReport = result
        if (route === 'individual') current.lastReport = undefined
        current.turns.push({ prompt, text: reportText(result.answer), report: result.status === 'answered' ? result : undefined })
        save(next)
        return
      }
      const result = await converse(workspace.school, thread, prompt, window.odeonGenerate ?? (async () => ({ text: '' })))
      if (request.current !== id) return
      if ('choice' in result) return selectTime(result.choice, true)
      if ('text' in result) return send(prompt, undefined, undefined, result.text)
      send(prompt, undefined, result.query, undefined, 'by' in result ? result.by : undefined)
    } catch {
      if (request.current === id) send(prompt, undefined, undefined, 'Unable to check that right now.')
    } finally {
      if (request.current === id) setThinking(false)
    }
  }
  function send(prompt: string, offer?: Offer, query = prompt, answer?: string, finishBy?: number) {
    if (!prompt.trim()) return
    const active = workspace.threads[0].turns.at(-1)
    if (offer && (thinking || active?.offer?.reference !== offer.reference)) return
    if (!offer && active?.offer) {
      const requested = prompt.replace(/\s/g, '').toUpperCase()
      const choice = active.choices?.find((value) => {
        const label = value.replace(/\s/g, '')
        return label === requested || label.slice(0, -2) === requested
      })
      if (choice) return selectTime(choice, true)
    }
    const next = structuredClone(workspace)
    const thread = next.threads[0]
    thread.lastReport = undefined
    const result = offer
      ? confirm(next.school, offer)
      : answer
        ? { text: answer, keepOffer: true, context: thread.context }
        : respond(next.school, thread.context, query.trim(), Date.now(), finishBy)
    const turn: Turn = { prompt: prompt.trim(), ...result }
    const previous = thread.turns.at(-1)
    if (turn.offer) {
      const selected = time(turn.offer.proposed.start)
      const sameDay = previous?.offer?.proposed.start.slice(0, 10) === turn.offer.proposed.start.slice(0, 10)
      if (
        previous?.offer &&
        previous.offer.original.student === turn.offer.original.student &&
        sameDay &&
        finishBy === undefined &&
        previous.choices?.includes(selected)
      ) {
        turn.choices = previous.choices
      } else turn.choices = [selected, ...(turn.choices ?? [])]
    }
    if (
      !offer &&
      !turn.offer &&
      previous?.offer &&
      turn.context?.student === previous.offer.original.student &&
      turn.keepOffer
    ) {
      turn.offer = previous.offer
      turn.choices = previous.choices
    }
    if (previous) {
      if (previous.offer && !offer && previous.offer.reference !== turn.offer?.reference) dismiss(next.school, previous.offer)
      previous.offer = undefined
      previous.choices = undefined
    }
    thread.context = turn.context ?? thread.context
    if (offer && previous) {
      if (previous.keepOffer) thread.turns.push({ ...turn, prompt: '' })
      else {
        previous.text = turn.text
        previous.saved = turn.saved
      }
    } else thread.turns.push(turn)
    thread.draft = ''
    save(next)
    setView('chat')
  }
  function dismissOverlay() {
    setOverlay(false)
    reload((r) => r + 1)
  }
  const composer = (
    <form
      className={styles.composer}
      onSubmit={(e) => {
        e.preventDefault()
        void ask(current.draft)
      }}
    >
      {thinking && (
        <span role="status" className={styles.note}>
          Checking…
        </span>
      )}
      <Textarea
        ref={input}
        id="agent-input"
        aria-label="Message Agent"
        aria-busy={thinking}
        readOnly={thinking}
        rows={count ? 2 : 3}
        maxLength={600}
        placeholder={count ? 'Ask a follow-up…' : 'Message Agent…'}
        style={{ padding: '14px 58px 14px 16px', resize: 'none', fontSize: 16 }}
        value={current.draft}
        onChange={(e) =>
          save({ ...data, threads: [{ ...current, draft: e.target.value }, ...data.threads.slice(1)] })
        }
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault()
            void ask(current.draft)
          }
        }}
      />
      <Button
        type="submit"
        disabled={thinking || !current.draft.trim()}
        aria-label="Send"
        style={{ width: 34, height: 34, padding: 0, borderRadius: 20 }}
      >
        <ArrowUp size={18} />
      </Button>
    </form>
  )
  const icon = (label: string, child: React.ReactNode, action: () => void) => (
    <ControlButton kind="icon" title={label} aria-label={label} onClick={action}>
      {child}
    </ControlButton>
  )
  return (
    <div
      style={theme}
      className={[styles.page, close ? styles.overlay : standalone ? '' : styles.dashboard].join(' ')}
    >
      <header className={styles.bar}>
        <PageHeader
          title="Agent"
          subtitle={'Fictional school' + (area ? ' · ' + area : '')}
          density="compact"
          singleLine
          reserveBreadcrumbSpace={false}
          right={
            <div className={styles.actions}>
              {standalone &&
                !close &&
                icon('Fictional schedule', <CalendarDays size={18} />, () => setView('schedule'))}
              {icon('History', <History size={18} />, () => setView(view === 'history' ? 'chat' : 'history'))}
              {icon('New chat', <Plus size={19} />, () => activate(fresh()))}
              {close && (
                <>
                  {icon(
                    'Open in Agent',
                    <Expand size={17} />,
                    expand ??
                      (() => {
                        close()
                        router.push(path)
                      }),
                  )}
                  {icon('Close', <X size={18} />, close)}
                </>
              )}
            </div>
          }
        />
      </header>
      {overlay && (
        <Modal isOpen size="lg" ariaLabel="Agent" onClose={dismissOverlay}>
          <Agent
            standalone
            student={selected}
            close={dismissOverlay}
            expand={() => {
              dismissOverlay()
              setView('chat')
            }}
          />
        </Modal>
      )}
      {view !== 'chat' ? (
        <div className={styles.scroll}>
          <div className={styles.column}>
            <div className={styles.actions} style={{ justifyContent: 'space-between', marginBottom: 20 }}>
              <strong>{view === 'history' ? 'Conversations' : 'Fictional schedule'}</strong>
              <Button variant="ghost" onClick={() => setView('chat')}>
                Back to chat
              </Button>
            </div>
            {view === 'history' ? (
              <div className={styles.menu}>
                {!data.threads.some((t) => t.turns.length) && 'No conversations yet.'}
                {data.threads.map(
                  (t, i) =>
                    t.turns.length > 0 && (
                      <Button
                        key={i}
                        variant="secondary"
                        style={{ justifyContent: 'start' }}
                        onClick={() => activate(t)}
                      >
                        {t.turns[0].prompt}
                      </Button>
                    ),
                )}
              </div>
            ) : (
              <div className={styles.blocks}>
                {lessons(data.school).map((l: Lesson) => (
                  <div key={l.student}>
                    <Block label={l.student} lesson={l} />
                    {standalone && !close && (
                      <Button
                        style={{ marginTop: 8 }}
                        variant={selected === l.student ? 'primary' : 'secondary'}
                        aria-pressed={selected === l.student}
                        onClick={() => setSelected(l.student)}
                      >
                        Select {l.student}
                      </Button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : !count ? (
        <div className={styles.welcome}>
          <div className={styles.column}>
            <h1>
              {current.context.student
                ? current.context.student + '’s piano lesson'
                : area === 'Calendar'
                  ? 'Find a time with Alex'
                  : area === 'Contacts'
                    ? 'Whose lesson should we check?'
                    : 'What would you like to check?'}
            </h1>
            {composer}
            <div className={styles.actions} style={{ marginTop: 16 }}>
              {(current.context.student
                ? ['Move this lesson to Friday at 4', 'When is the current lesson?']
                : area === 'Contacts'
                  ? [...examples].reverse()
                  : examples
              ).map((q) => (
                <Button key={q} size="sm" variant="secondary" onClick={() => void ask(q)}>
                  {q}
                </Button>
              ))}
            </div>
          </div>
        </div>
      ) : (
        <>
          <div className={styles.scroll} ref={scroll}>
            <div className={styles.column} role="log" aria-label="Conversation">
              {current.turns.map((turn, i) => (
                <div className={styles.turn} key={i}>
                  {turn.prompt && <div className={styles.prompt}>{turn.prompt}</div>}
                  <p>{turn.text}</p>
                  {turn.report?.metrics?.filter(({ label, value }) => !(['Net collected', 'Invoiced', 'Funded to bank'].includes(label) && turn.text.includes(value))).map(({label, value}, index) => (
                    <p key={index}>{label} · {value}</p>
                  ))}
                  {turn.report?.incompleteData?.map(note => <p className={styles.note} key={note}>{note}</p>)}
                  {i === count - 1 && !thinking && turn.offer && (
                    <MoveReview
                      offer={turn.offer}
                      choices={turn.choices ?? []}
                      onConfirm={() => turn.offer && send(turn.offer.action, turn.offer)}
                    />
                  )}
                  {i === count - 1 && !turn.offer && (
                    <div className={styles.actions}>
                      {turn.choices?.map((q) => (
                        <Button key={q} variant="secondary" onClick={() => send(q)}>
                          {q}
                        </Button>
                      ))}
                      {turn.saved && (
                        <Button variant="secondary" onClick={() => setView('schedule')}>
                          View fictional schedule
                        </Button>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
          <div className={styles.footer}>
            <div className={styles.column}>{composer}</div>
          </div>
        </>
      )}
    </div>
  )
}
