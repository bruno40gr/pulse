'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, MoreHorizontal } from 'lucide-react'
import {
  Button,
  DenseSectionPanel,
  Modal,
  ModalBody,
  ModalFooter,
  ModalHeader,
} from '@/components/ui'
import { ButtonBase } from '@/components/ui/ButtonBase'
import { colors, spacing, typography } from '@/lib/tokens'
import {
  MAX_REPORT_KPI_CARDS,
  MAX_REPORT_KPI_PRESETS,
  type CustomKpiCardConfig,
  type ReportKpiPreset,
  type ResolvedKpiCard,
} from '@/lib/reporting-kpi-cards'
import styles from './PaymentsReportView.module.css'

type ReportKpiStripProps = {
  cards: ResolvedKpiCard[]
  configs: CustomKpiCardConfig[]
  defaults: CustomKpiCardConfig[]
  presets: readonly ReportKpiPreset[]
  onSaveConfigs: (next: CustomKpiCardConfig[]) => void
}

function presetKey(item: Pick<CustomKpiCardConfig, 'metricId' | 'filterKey' | 'filterValue'>): string {
  return `${item.metricId}::${item.filterKey ?? ''}::${item.filterValue ?? ''}`
}

function toConfig(preset: ReportKpiPreset): CustomKpiCardConfig {
  return {
    id: preset.id,
    metricId: preset.metricId,
    label: preset.label,
    ...(preset.filterKey && preset.filterValue
      ? { filterKey: preset.filterKey, filterValue: preset.filterValue }
      : {}),
  }
}

export function ReportKpiStrip({
  cards,
  configs,
  defaults,
  presets,
  onSaveConfigs,
}: ReportKpiStripProps) {
  const [menuOpen, setMenuOpen] = useState(false)
  const [modalOpen, setModalOpen] = useState(false)
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const menuRef = useRef<HTMLDivElement>(null)

  const visiblePresets = useMemo(
    () => presets.slice(0, MAX_REPORT_KPI_PRESETS),
    [presets],
  )

  const isCustomized = useMemo(() => {
    if (configs.length !== defaults.length) return true
    return configs.some((cfg, idx) => presetKey(cfg) !== presetKey(defaults[idx]))
  }, [configs, defaults])

  useEffect(() => {
    if (!menuOpen) return
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !menuRef.current?.contains(event.target)) {
        setMenuOpen(false)
      }
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [menuOpen])

  const openCustomizeModal = () => {
    const activeKeys = new Set(configs.map(presetKey))
    const matched = visiblePresets
      .filter(p => activeKeys.has(presetKey(p)))
      .map(p => p.id)
      .slice(0, MAX_REPORT_KPI_CARDS)
    setSelectedIds(matched.length > 0 ? matched : visiblePresets.slice(0, MAX_REPORT_KPI_CARDS).map(p => p.id))
    setMenuOpen(false)
    setModalOpen(true)
  }

  const togglePreset = (id: string) => {
    setSelectedIds(prev => {
      if (prev.includes(id)) {
        return prev.length > 1 ? prev.filter(item => item !== id) : prev
      }
      if (prev.length >= MAX_REPORT_KPI_CARDS) return prev
      return [...prev, id]
    })
  }

  const handleSave = () => {
    const chosen = selectedIds
      .map(id => visiblePresets.find(p => p.id === id))
      .filter((p): p is ReportKpiPreset => Boolean(p))
      .slice(0, MAX_REPORT_KPI_CARDS)
      .map(toConfig)
    if (chosen.length > 0) {
      onSaveConfigs(chosen)
    }
    setModalOpen(false)
  }

  const handleReset = () => {
    onSaveConfigs(defaults.map(d => ({ ...d })))
    setMenuOpen(false)
    setModalOpen(false)
  }

  return (
    <>
      <DenseSectionPanel>
        <div className={styles.kpiRow}>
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

          <div ref={menuRef} className={styles.kpiOverflowWrap}>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-label="Summary card options"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen(open => !open)}
            >
              <MoreHorizontal size={16} aria-hidden="true" />
            </Button>
            {menuOpen && (
              <div className={styles.kpiMenu} role="menu" aria-label="Summary card options">
                <ButtonBase
                  type="button"
                  role="menuitem"
                  className={styles.savedOption}
                  onClick={openCustomizeModal}
                >
                  <span>Customize cards</span>
                </ButtonBase>
                {isCustomized && (
                  <ButtonBase
                    type="button"
                    role="menuitem"
                    className={styles.savedOption}
                    style={{ color: colors.textSecondary }}
                    onClick={handleReset}
                  >
                    <span>Reset to defaults</span>
                  </ButtonBase>
                )}
              </div>
            )}
          </div>
        </div>
      </DenseSectionPanel>

      <Modal isOpen={modalOpen} onClose={() => setModalOpen(false)} size="sm">
        <ModalHeader title="Customize cards" onClose={() => setModalOpen(false)} />
        <ModalBody>
          <div style={{ display: 'grid', gap: spacing.md }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: typography.sizeSm, color: colors.textSecondary }}>
              <span>Choose up to {MAX_REPORT_KPI_CARDS} summary cards</span>
              <span className={styles.tabular} style={{ fontWeight: typography.weightMedium }}>
                {selectedIds.length} of {MAX_REPORT_KPI_CARDS} selected
              </span>
            </div>
            <div className={styles.presetList}>
              {visiblePresets.map(preset => {
                const selected = selectedIds.includes(preset.id)
                const disabled = !selected && selectedIds.length >= MAX_REPORT_KPI_CARDS
                return (
                  <ButtonBase
                    key={preset.id}
                    type="button"
                    className={styles.presetOption}
                    aria-pressed={selected}
                    disabled={disabled}
                    onClick={() => togglePreset(preset.id)}
                  >
                    <span className={styles.presetCheck} aria-hidden="true">
                      {selected && <Check size={12} strokeWidth={3} />}
                    </span>
                    <div style={{ display: 'grid', gap: 2, minWidth: 0 }}>
                      <div style={{ fontSize: typography.sizeBase, fontWeight: typography.weightMedium, color: colors.text }}>
                        {preset.label}
                      </div>
                      <div style={{ fontSize: typography.sizeSm, color: colors.textSecondary }}>
                        {preset.description}
                      </div>
                    </div>
                  </ButtonBase>
                )
              })}
            </div>
          </div>
        </ModalBody>
        <ModalFooter>
          <Button type="button" variant="ghost" onClick={handleReset}>
            Reset defaults
          </Button>
          <Button type="button" variant="secondary" onClick={() => setModalOpen(false)}>
            Cancel
          </Button>
          <Button
            type="button"
            variant="primary"
            disabled={selectedIds.length === 0}
            onClick={handleSave}
          >
            Save
          </Button>
        </ModalFooter>
      </Modal>
    </>
  )
}
