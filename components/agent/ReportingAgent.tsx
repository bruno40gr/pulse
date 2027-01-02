'use client'

import { useEffect, useRef, useState, type CSSProperties } from 'react'
import Link from 'next/link'
import { enrollmentListPath } from '@/lib/enrollment/enrollment-routes'
import { ArrowUp } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { PageHeader } from '@/components/ui/PageHeader'
import { Textarea } from '@/components/ui/Textarea'
import { loadAccountContext, type AccountContext } from '@/lib/account-context-client'
import type { ReportingAskAnswer } from '@/lib/reporting-ask'
import { answerParams, buildReportLink, reportContext } from '@/lib/reporting-ask-context'
import { getActiveTenantId } from '@/lib/tenant'
import { colors, typography } from '@/lib/tokens'
import { canUseAgent } from '@/lib/work-area-navigation'
import { AvailabilityAnswer, EvidenceAnswer, FinancialAnswer } from './AgentAnswers'
import styles from './Agent.module.css'

const theme = {
  '--ink': colors.text, '--muted': colors.textSecondary, '--paper': colors.surface,
  '--line': colors.border, '--soft': colors.surfaceMuted, '--font': typography.fontSans,
} as CSSProperties

function displayDate(day: string) {
  return new Date(day + 'T00:00:00Z').toLocaleDateString('en-US', {
    month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC',
  })
}

function Answer({ result, latest }: { result: ReportingAskAnswer; latest: boolean }) {
  const link = buildReportLink(result)
  const period = result.interpretedPeriod
  return <article className={styles.turn}>
    <div className={styles.prompt}>{result.question}</div>
    {result.blocks?.length ? <EvidenceAnswer blocks={result.blocks} /> : result.openings ? <AvailabilityAnswer openings={result.openings} latest={latest} /> :
      <FinancialAnswer result={result} />}
    {latest && result.status === 'answered' && (result.openCalendar || result.openEnrollment) && (
      <Link href={result.openCalendar ? '/dashboard/calendar' : enrollmentListPath} prefetch={false} style={{ color: colors.text, textDecoration: 'underline' }}>{result.openCalendar ? 'Open Calendar' : 'Open enrollment'}</Link>
    )}
    {result.incompleteData?.map(line => <div key={line}>{line}</div>)}
    {result.status === 'answered' && link && <details>
      <summary style={{ cursor: 'pointer' }}>Show work</summary>
      <Link href={link} style={{ color: colors.text, textDecoration: 'underline' }}>Open {result.reportLabel}</Link>
      {period && !result.financial && <div>{displayDate(period.from)} – {displayDate(period.to)}</div>}
      {Object.entries(result.interpretedFilters ?? {}).map(([key, value]) =>
        <div key={key}>{key[0].toUpperCase() + key.slice(1).replace(/[A-Z]/g, c => ' ' + c.toLowerCase())} · {value}</div>)}
      {!result.financial && result.metrics?.map(metric => <div key={metric.label}>{metric.label} · {metric.value}</div>)}
    </details>}
  </article>
}

export function ReportingAgent() {
  const [account, setAccount] = useState<AccountContext | null>(null)
  const [error, setError] = useState('')
  const [draft, setDraft] = useState('')
  const [pending, setPending] = useState('')
  const [answers, setAnswers] = useState<ReportingAskAnswer[]>([])
  const request = useRef<AbortController | null>(null)
  const bottom = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)

  function reset() {
    request.current?.abort()
    request.current = null
    setAnswers([])
    setPending('')
    setDraft('')
    setError('')
    input.current?.focus()
  }

  useEffect(() => {
    let active = true
    const tenant = getActiveTenantId()
    function revoke() {
      active = false
      reset()
      setAccount(null)
      setError('Your school or account changed. Reload to continue.')
    }
    function checkSchool() {
      if (tenant !== getActiveTenantId()) revoke()
    }
    window.addEventListener('storage', checkSchool)
    window.addEventListener('focus', checkSchool)
    loadAccountContext(tenant).then(context => {
      if (!active) return
      if (canUseAgent(context) && tenant === getActiveTenantId()) setAccount(context)
      else setError('Agent requires administrator access to reports.')
    }).catch(() => {
      if (active) setError('Unable to check your access. Reload to try again.')
    })
    return () => {
      active = false
      request.current?.abort()
      window.removeEventListener('storage', checkSchool)
      window.removeEventListener('focus', checkSchool)
    }
  }, [])

  useEffect(() => { bottom.current?.scrollIntoView({ block: 'nearest' }) }, [answers, pending, error])

  async function ask(raw: string) {
    const q = raw.trim()
    if (!q || request.current || !account) return
    const controller = new AbortController()
    request.current = controller
    const previous = answers.findLast(a => a.status === 'answered')
    // A new workflow or a failed turn must not revive an older student's lesson.
    const schedule = previous?.schedule && ('source' in previous.schedule || 'account' in previous.schedule) && previous !== answers.at(-1) ? undefined : previous?.schedule
    const params = previous?.reportId ? reportContext(previous.reportId, answerParams(previous)) : new URLSearchParams()
    params.set('tenant', account.tenantId)
    setError('')
    setPending(q)
    setDraft('')
    const timer = setTimeout(() => controller.abort(), 20000)
    try {
      const response = account.tenantId === getActiveTenantId() ? await fetch('/api/reporting/ask?' + params, {
        method: 'POST', cache: 'no-store', signal: controller.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ q, membershipId: account.membershipId, schedule, analysis: previous?.analysis,
          history: previous?.analysis ? answers.slice(-3).filter(a => a.analysis).map(a => a.question) : undefined }),
      }) : null
      if (request.current !== controller) return
      if (!response || account.tenantId !== getActiveTenantId() || [401, 403].includes(response.status)) {
        reset()
        setAccount(null)
        setError('Check your school and reporting permissions, then reload.')
        return
      }
      if (!response.ok) throw new Error()
      const result: ReportingAskAnswer = await response.json()
      if (request.current === controller) setAnswers(history => [...history, result])
    } catch {
      if (request.current === controller) {
        setDraft(q)
        setError('Couldn’t load the report. Send your question again to retry.')
      }
    } finally {
      clearTimeout(timer)
      if (request.current === controller) {
        request.current = null
        setPending('')
        input.current?.focus()
      }
    }
  }

  const started = answers.length > 0 || !!pending
  return <section className={styles.page + ' ' + styles.dashboard} style={theme}>
    <header className={styles.bar}>
      <PageHeader title="Agent" singleLine density="compact" reserveBreadcrumbSpace={false}
        right={started ? <Button variant="secondary" size="sm" onClick={reset}>New chat</Button> : undefined} />
    </header>
    {!account ? <div className={styles.welcome} role="status">{error || 'Checking access…'}</div> : <>
      {started && <div className={styles.scroll} role="log">
        <div className={styles.column}>
          {answers.map((result, index) => <Answer key={index} result={result} latest={index === answers.length - 1} />)}
          {pending && <div className={styles.turn}><div className={styles.prompt}>{pending}</div></div>}
          <div ref={bottom} />
        </div>
      </div>}
      <div className={started ? styles.footer : styles.welcome}>
        <div className={styles.column}>
          {!started && <h1>What would you like to check?</h1>}
          {error && <p role="alert">{error}</p>}
          <form className={styles.composer} onSubmit={e => { e.preventDefault(); void ask(draft) }}>
            <Textarea ref={input} aria-label="Ask about reports" rows={started ? 2 : 3} maxLength={process.env.NEXT_PUBLIC_ODEON_AGENT === 'pilot' ? 6000 : 400}
              placeholder={started ? 'Ask a follow-up…' : 'Ask about payments, income, tuition, makeups or staff hours…'}
              style={{ padding: '14px 58px 14px 16px', resize: 'none', fontSize: 16, display: 'block' }}
              value={draft} readOnly={!!pending} onChange={e => setDraft(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault()
                  void ask(draft)
                }
              }} />
            <Button type="submit" aria-label="Send" aria-busy={!!pending} disabled={!!pending || !draft.trim()}
              style={{ width: 34, height: 34, padding: 0, borderRadius: 20 }}>
              {pending ? '…' : <ArrowUp size={18} />}
            </Button>
          </form>
          {!started && <div className={styles.actions} style={{ marginTop: 16 }}>
            {['How much did we collect last month?', 'How many makeups are owed?'].map(q =>
              <Button key={q} variant="secondary" size="sm" onClick={() => void ask(q)}>{q}</Button>)}
          </div>}
        </div>
      </div>
    </>}
  </section>
}
