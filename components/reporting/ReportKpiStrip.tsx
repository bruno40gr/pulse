'use client'

import { useState } from 'react'
import { SlidersHorizontal } from 'lucide-react'
import {
  Button,
  DenseSectionPanel,
  FieldGrid,
  Input,
  Modal,
  ModalBody,
  ModalFooter,
  ModalHeader,
  Select,
} from '@/components/ui'
import { ButtonBase } from '@/components/ui/ButtonBase'
import { colors, spacing, typography } from '@/lib/tokens'
import {
  MAX_REPORT_KPI_CARDS,
  type CustomKpiCardConfig,
  type KpiFilterFieldOption,
  type ReportKpiMetricDefinition,
  type ResolvedKpiCard,
} from '@/lib/reporting-kpi-cards'
import styles from './PaymentsReportView.module.css'

type ReportKpiStripProps = {
  cards: ResolvedKpiCard[]
  configs: CustomKpiCardConfig[]
  defaults: CustomKpiCardConfig[]
  catalog: readonly ReportKpiMetricDefinition[]
  filterFields?: readonly KpiFilterFieldOption[]
  onSaveConfigs: (next: CustomKpiCardConfig[]) => void
}

export function ReportKpiStrip({
  cards,
  configs,
  defaults,
  catalog,
  filterFields = [],
  onSaveConfigs,
}: ReportKpiStripProps) {
  const [modalOpen, setModalOpen] = useState(false)
  const [drafts, setDrafts] = useState<CustomKpiCardConfig[]>(configs)

  const openModal = () => {
    const padded = configs.slice(0, MAX_REPORT_KPI_CARDS).map(c => ({ ...c }))
    while (padded.length < MAX_REPORT_KPI_CARDS && defaults[padded.length]) {
      padded.push({ ...defaults[padded.length] })
    }
    setDrafts(padded)
    setModalOpen(true)
  }

  const updateSlot = (index: number, patch: Partial<CustomKpiCardConfig>) => {
    setDrafts(prev => prev.map((item, i) => {
      if (i !== index) return item
      const next = { ...item, ...patch }
      if (patch.metricId && patch.metricId !== item.metricId) {
        const def = catalog.find(m => m.id === patch.metricId)
        if (def) {
          const prevDef = catalog.find(m => m.id === item.metricId)
          if (!item.label || item.label === prevDef?.defaultLabel) {
            next.label = def.defaultLabel
          }
          if (next.filterKey && !(def.allowedFilterKeys?.includes(next.filterKey))) {
            delete next.filterKey
            delete next.filterValue
          }
        }
      }
      if (patch.filterKey === '') {
        delete next.filterKey
        delete next.filterValue
      }
      return next
    }))
  }

  return (
    <>
      <DenseSectionPanel
        title="Summary"
        headingLevel="h2"
        headerAlignment="center"
        actions={(
          <Button
            type="button"
            variant="secondary"
            size="sm"
            aria-label="Customize KPI cards"
            onClick={openModal}
          >
            <SlidersHorizontal size={14} aria-hidden="true" />
            <span>Customize cards</span>
          </Button>
        )}
      >
        <div className={styles.kpiGrid}>
          {cards.slice(0, MAX_REPORT_KPI_CARDS).map(card => {
            const labelColor = card.emphasis === 'error'
              ? colors.error
              : card.emphasis === 'success'
                ? colors.success
                : colors.textSecondary
            const body = (
              <>
                <div style={{ ...typography.metadataLabel, color: labelColor }}>{card.label}</div>
                <div className={styles.kpiValue}>{card.displayValue}</div>
                {card.subtext && (
                  <div style={{ fontSize: typography.sizeSm, color: colors.textSecondary, marginTop: spacing.xs }}>
                    {card.subtext}
                  </div>
                )}
              </>
            )
            if (card.onClick) {
              return (
                <ButtonBase
                  key={card.id}
                  type="button"
                  className={styles.kpiButton}
                  aria-pressed={Boolean(card.active)}
                  onClick={card.onClick}
                >
                  {body}
                </ButtonBase>
              )
            }
            return (
              <div key={card.id} className={styles.kpiButton}>
                {body}
              </div>
            )
          })}
        </div>
      </DenseSectionPanel>

      <Modal isOpen={modalOpen} onClose={() => setModalOpen(false)} size="md">
        <ModalHeader title="Customize KPI cards" onClose={() => setModalOpen(false)} />
        <ModalBody>
          <div style={{ display: 'grid', gap: spacing.lg }}>
            {drafts.map((slot, idx) => {
              const metricDef = catalog.find(m => m.id === slot.metricId)
              const allowedFields = filterFields.filter(
                field => metricDef?.allowedFilterKeys?.includes(field.key) && field.values.length > 0,
              )
              const activeField = allowedFields.find(f => f.key === slot.filterKey)
              return (
                <div
                  key={slot.id}
                  style={{
                    padding: spacing.md,
                    borderRadius: 8,
                    border: `1px solid ${colors.borderLight}`,
                    background: colors.surface,
                    display: 'grid',
                    gap: spacing.sm,
                  }}
                >
                  <div style={{ ...typography.metadataLabel, color: colors.textSecondary }}>
                    Card {idx + 1}
                  </div>
                  <FieldGrid columns={2}>
                    <Select
                      label="Metric"
                      value={slot.metricId}
                      onChange={event => updateSlot(idx, { metricId: event.target.value })}
                    >
                      {catalog.map(metric => (
                        <option key={metric.id} value={metric.id}>{metric.defaultLabel}</option>
                      ))}
                    </Select>
                    <Input
                      label="Card label"
                      value={slot.label}
                      maxLength={48}
                      placeholder={metricDef?.defaultLabel ?? 'Label'}
                      onChange={event => updateSlot(idx, { label: event.target.value })}
                    />
                  </FieldGrid>
                  {allowedFields.length > 0 && (
                    <FieldGrid columns={2}>
                      <Select
                        label="Filter by (optional)"
                        value={slot.filterKey ?? ''}
                        onChange={event => {
                          const nextKey = event.target.value
                          const nextField = allowedFields.find(f => f.key === nextKey)
                          updateSlot(idx, {
                            filterKey: nextKey,
                            filterValue: nextField?.values[0]?.value ?? '',
                          })
                        }}
                      >
                        <option value="">All matching records</option>
                        {allowedFields.map(field => (
                          <option key={field.key} value={field.key}>{field.label}</option>
                        ))}
                      </Select>
                      {activeField && (
                        <Select
                          label="Value"
                          value={slot.filterValue ?? ''}
                          onChange={event => updateSlot(idx, { filterValue: event.target.value })}
                        >
                          {activeField.values.map(opt => (
                            <option key={opt.value} value={opt.value}>{opt.label}</option>
                          ))}
                        </Select>
                      )}
                    </FieldGrid>
                  )}
                </div>
              )
            })}
          </div>
        </ModalBody>
        <ModalFooter>
          <Button
            type="button"
            variant="ghost"
            onClick={() => {
              onSaveConfigs(defaults.map(d => ({ ...d })))
              setModalOpen(false)
            }}
          >
            Reset defaults
          </Button>
          <Button type="button" variant="secondary" onClick={() => setModalOpen(false)}>Cancel</Button>
          <Button
            type="button"
            variant="primary"
            onClick={() => {
              onSaveConfigs(drafts.slice(0, MAX_REPORT_KPI_CARDS))
              setModalOpen(false)
            }}
          >
            Save cards
          </Button>
        </ModalFooter>
      </Modal>
    </>
  )
}
