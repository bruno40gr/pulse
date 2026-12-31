'use client'

import { useCallback, useRef, useState } from 'react'
import Link from 'next/link'
import { ArrowRight, MessageSquare } from 'lucide-react'
import {
  Badge,
  Button,
  DenseSectionPanel,
  Input,
  Notice,
  SlidePanel,
  SlidePanelHeader,
} from '@/components/ui'
import { ButtonBase } from '@/components/ui/ButtonBase'
import { LoadingSkeleton, SkeletonBlock } from '@/components/ui/LoadingSkeleton'
import { getActiveTenantId } from '@/lib/tenant'
import { colors, spacing, typography } from '@/lib/tokens'
import { reportContext } from '@/lib/reporting-ask-context'
import type { ReportingAskAnswer, ReportingAskTarget } from '@/lib/reporting-ask'
import styles from './PaymentsReportView.module.css'

const SAMPLE_QUESTIONS = [
  'How much is overdue right now?',
  'Which accounts have failed payments?',
  'How much did we collect last month?',
  'What changed in recurring tuition this month?',
  'How many makeups are still owed?',
]

function answerParams(answer: ReportingAskAnswer) {
  const params = new URLSearchParams()
  if (answer.interpretedPeriod?.preset) {
    params.set('period', answer.interpretedPeriod.preset)
  }
  if (answer.interpretedPeriod?.preset === 'custom') {
    params.set('from', answer.interpretedPeriod.from)
    params.set('to', answer.interpretedPeriod.to)
  }
  if (answer.interpretedFilters) {
    for (const [k, v] of Object.entries(answer.interpretedFilters)) {
      if (v) params.set(k, v)
    }
  }
  return params
}

function buildReportLink(answer: ReportingAskAnswer): string | null {
  if (!answer.reportHref) return null
  const qs = answerParams(answer).toString()
  return qs ? `${answer.reportHref}?${qs}` : answer.reportHref
}

type AskTransport = (question: string, previous: ReportingAskAnswer | null, signal: AbortSignal) => Promise<Response>

export function AskReportingDrawer({ report, params, transport }: {
  report: ReportingAskTarget
  params: URLSearchParams
  transport?: AskTransport
}) {
  const context = reportContext(report, params).toString()
  const tenant = params.get('tenant')
  return <ReportQuestions key={JSON.stringify([tenant, context])} context={context} transport={transport} />
}

function ReportQuestions({ context, transport }: { context: string; transport?: AskTransport }) {
  const [open, setOpen] = useState(false)
  const [question, setQuestion] = useState('')
  const [loading, setLoading] = useState(false)
  const [answer, setAnswer] = useState<ReportingAskAnswer | null>(null)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const lastReport = useRef<ReportingAskAnswer | null>(null)
  const abortRef = useRef<AbortController | null>(null)

  function close() {
    lastReport.current = null
    abortRef.current?.abort()
    setLoading(false)
    setAnswer(null)
    setErrorMessage(null)
    setQuestion('')
    setOpen(false)
  }

  const runQuestion = useCallback(async (raw: string) => {
    const trimmed = raw.trim()
    setQuestion(trimmed)
    setErrorMessage(null)
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    setLoading(true)

    try {
      const tenantId = getActiveTenantId()
      const params = answer?.status === 'answered' && answer.reportId
        ? reportContext(answer.reportId, answerParams(answer))
        : new URLSearchParams(context)
      params.set('tenant', tenantId)
      params.set('q', trimmed)
      const response = transport
        ? await transport(trimmed, lastReport.current, controller.signal)
        : await fetch(`/api/reporting/ask?${params.toString()}`, {
            cache: 'no-store',
            signal: controller.signal,
          })
      const body = await response.json().catch(() => ({})) as ReportingAskAnswer & { error?: string }
      if (controller.signal.aborted) return
      if (!response.ok) {
        setAnswer(null)
        setErrorMessage(body.error || 'Could not answer that reporting question.')
        return
      }
      if (transport && body.status === 'answered') lastReport.current = body
      setAnswer(body)
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return
      setAnswer(null)
      setErrorMessage('Could not answer that reporting question.')
    } finally {
      if (!controller.signal.aborted) setLoading(false)
    }
  }, [answer, context, transport])

  const reportLink = answer && !transport ? buildReportLink(answer) : null
  const filterEntries = answer?.interpretedFilters
    ? Object.entries(answer.interpretedFilters).filter(([key, value]) => Boolean(value) && !['compare', 'compareFrom', 'compareTo'].includes(key))
    : []

  return (
    <>
      <Button
        type="button"
        variant="secondary"
        size="toolbar"
        onClick={() => setOpen(true)}
      >
        <MessageSquare size={15} aria-hidden="true" />
        <span>Ask</span>
      </Button>

      <SlidePanel
        isOpen={open}
        onClose={close}
        width="min(460px, 100vw)"
        ariaLabel="Ask Reporting"
      >
        <SlidePanelHeader
          title="Ask Reporting"
          onClose={close}
        />
        <div className={styles.drawerBody}>
          <form
            onSubmit={event => {
              event.preventDefault()
              void runQuestion(question)
            }}
            style={{ display: 'grid', gap: spacing.sm }}
          >
            <Input
              label="Question"
              placeholder="Ask about overdue balances, income, tuition, or makeups"
              value={question}
              onChange={event => setQuestion(event.target.value)}
            />
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <Button type="submit" variant="primary" size="sm" disabled={loading}>
                {loading ? 'Checking…' : 'Ask'}
              </Button>
            </div>
          </form>

          {errorMessage && <Notice variant="error">{errorMessage}</Notice>}

          {loading ? (
            <LoadingSkeleton label="Checking report">
              <DenseSectionPanel>
                <div style={{ display: 'grid', gap: spacing.sm }}>
                  <SkeletonBlock width="45%" height={14} />
                  <SkeletonBlock width="100%" height={40} />
                  <SkeletonBlock width="80%" height={24} />
                </div>
              </DenseSectionPanel>
            </LoadingSkeleton>
          ) : answer ? (
            <div style={{ display: 'grid', gap: spacing.md }}>
              {answer.status === 'unavailable' ? (
                <Notice variant="warning">{answer.answer}</Notice>
              ) : (
                <DenseSectionPanel>
                  <div style={{ display: 'grid', gap: spacing.md }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm, flexWrap: 'wrap' }}>
                      {answer.reportLabel && <Badge size="sm" variant="info">{answer.reportLabel}</Badge>}
                      {answer.interpretedPeriod && (
                        <span style={{ fontSize: typography.sizeSm, color: colors.textSecondary }}>
                          {answer.interpretedPeriod.from} to {answer.interpretedPeriod.to} ({answer.interpretedPeriod.timeZone})
                        </span>
                      )}
                    </div>

                    <div style={{ fontSize: typography.sizeBase, color: colors.text, lineHeight: 1.5 }}>
                      {answer.answer}
                    </div>

                    {answer.metrics && answer.metrics.length > 0 && (
                      <div style={{ display: 'grid', gap: spacing.sm, borderTop: `1px solid ${colors.border}`, paddingTop: spacing.md }}>
                        {answer.metrics.map(metric => (
                          <div
                            key={metric.label}
                            style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: spacing.md }}
                          >
                            <span style={{ fontSize: typography.sizeSm, color: colors.textSecondary }}>{metric.label}</span>
                            <span className={styles.tabular} style={{ fontWeight: typography.weightSemibold, color: colors.text }}>
                              {metric.value}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}

                    {filterEntries.length > 0 && (
                      <div style={{ display: 'flex', gap: spacing.xs, flexWrap: 'wrap' }}>
                        {filterEntries.map(([key, val]) => (
                          <Badge key={key} size="sm" variant="neutral">{key}: {val}</Badge>
                        ))}
                      </div>
                    )}

                    {reportLink && answer.reportLabel && (
                      <div style={{ borderTop: `1px solid ${colors.border}`, paddingTop: spacing.sm }}>
                        <Link
                          href={reportLink}
                          onClick={close}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: spacing.xs,
                            color: colors.link,
                            fontSize: typography.sizeSm,
                            fontWeight: typography.weightMedium,
                            textDecoration: 'none',
                          }}
                        >
                          <span>Open {answer.reportLabel}</span>
                          <ArrowRight size={14} aria-hidden="true" />
                        </Link>
                      </div>
                    )}
                  </div>
                </DenseSectionPanel>
              )}

              {answer.incompleteData && answer.incompleteData.length > 0 && (
                <Notice variant="warning">
                  Incomplete data: {answer.incompleteData.join(' · ')}
                </Notice>
              )}

              {answer.suggestions && answer.suggestions.length > 0 && (
                <div style={{ display: 'grid', gap: spacing.xs }}>
                  <div style={{ ...typography.metadataLabel, color: colors.textSecondary }}>Try asking</div>
                  {answer.suggestions.map(suggestion => (
                    <ButtonBase
                      key={suggestion}
                      type="button"
                      className={styles.savedOption}
                      style={{ border: `1px solid ${colors.borderLight}`, padding: `${spacing.sm} ${spacing.md}` }}
                      onClick={() => { void runQuestion(suggestion) }}
                    >
                      <span>{suggestion}</span>
                    </ButtonBase>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div style={{ display: 'grid', gap: spacing.xs }}>
              <div style={{ ...typography.metadataLabel, color: colors.textSecondary }}>Common questions</div>
              {SAMPLE_QUESTIONS.map(sample => (
                <ButtonBase
                  key={sample}
                  type="button"
                  className={styles.savedOption}
                  style={{ border: `1px solid ${colors.borderLight}`, padding: `${spacing.sm} ${spacing.md}` }}
                  onClick={() => { void runQuestion(sample) }}
                >
                  <span>{sample}</span>
                </ButtonBase>
              ))}
            </div>
          )}
        </div>
      </SlidePanel>
    </>
  )
}
