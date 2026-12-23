'use client'

import { CheckboxInput } from './Checkbox'
import { ButtonBase } from '@/components/ui/ButtonBase'


import { useEffect, useRef, type CSSProperties, type ChangeEvent, type MouseEvent, type ReactNode } from 'react'
import { interaction, colors, radius, spacing, typography } from '@/lib/tokens'
import { useIsMobile } from '@/lib/useMediaQuery'
import { EmptyState } from './EmptyState'
import styles from './DataGridTable.module.css'

export type DataTableSortDirection = 'asc' | 'desc'

export type DataTableSort<SortKey extends string> = {
  key: SortKey
  direction: DataTableSortDirection
}

export type DataTableColumn<Row, SortKey extends string> = {
  id: string
  header: ReactNode
  width: string
  align?: 'left' | 'center' | 'right'
  sortable?: boolean
  sortKey?: SortKey
  sortLabel?: string
  defaultSortDirection?: DataTableSortDirection
  render: (row: Row, index: number) => ReactNode
}

export type DataTableSelection<Row> = {
  selectedKeys: ReadonlySet<string>
  isSelectable?: (row: Row) => boolean
  showCheckbox?: (row: Row) => boolean
  onToggle: (row: Row, index: number, event: ChangeEvent<HTMLInputElement>) => void
  onDoubleClick?: (row: Row, index: number) => void
  onToggleAll: () => void
  allSelected: boolean
  someSelected?: boolean
  selectAllLabel: string
  selectAllDisabled?: boolean
  getRowLabel: (row: Row) => string
}

export interface ResponsiveDataTableProps<Row, SortKey extends string> {
  rows: Row[]
  columns: DataTableColumn<Row, SortKey>[]
  getRowKey: (row: Row) => string
  sort?: DataTableSort<SortKey>
  onSortChange?: (sort: DataTableSort<SortKey>) => void
  selection?: DataTableSelection<Row>
  /** Current record in a list/detail workspace, without adding checkbox selection. */
  activeRowKey?: string
  loading?: boolean
  skeletonRows?: number
  emptyContent: ReactNode
  minDesktopWidth?: number | string
  mobileBreakpoint?: number
  /** Align a non-selectable table with the checkbox's left edge in selectable tables. */
  alignToSelectionInset?: boolean
  stickyHeaderOffset?: number
  /** Embedded tables scroll with their panel rather than pinning over its rows. */
  stickyHeader?: boolean
  onRowClick?: (row: Row, index: number, event: MouseEvent<HTMLElement>) => void
  getRowStyle?: (row: Row, index: number) => CSSProperties | undefined
  rowAlignment?: 'start' | 'center'
  getDetailRows?: (row: Row, index: number) => { key: string; cells: ReactNode[]; style?: CSSProperties; selection?: {
    checked: boolean; disabled?: boolean; label: string; onChange: (event: ChangeEvent<HTMLInputElement>) => void
  } }[]
  /** Opt-in inquiry grouping; other tables retain their existing row density. */
  groupedRows?: boolean
  /** Opt-in spacious inquiry rows; existing consumers retain compact grouping. */
  density?: 'comfortable' | 'compact'
  ariaLabel?: string
  style?: CSSProperties
}

interface DataGridTableProps {
  columns: string
  header: ReactNode
  children: ReactNode
  style?: CSSProperties
}

interface DataGridRowProps {
  columns: string
  children: ReactNode
  style?: CSSProperties
  as?: 'div' | 'button'
  onClick?: () => void
}

function IndeterminateCheckbox({
  indeterminate = false,
  ...props
}: React.InputHTMLAttributes<HTMLInputElement> & { indeterminate?: boolean }) {
  const ref = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (ref.current) ref.current.indeterminate = indeterminate
  }, [indeterminate])

  return <CheckboxInput ref={ref} {...props} />
}

function isInteractiveTarget(target: EventTarget | null, container: EventTarget | null) {
  if (!(target instanceof Element)) return false
  const interactive = target.closest('button, a, input, select, textarea, [role="button"]')
  return Boolean(interactive && interactive !== container)
}

function getNextSort<SortKey extends string>(
  column: DataTableColumn<unknown, SortKey>,
  current?: DataTableSort<SortKey>,
): DataTableSort<SortKey> | null {
  if (!column.sortable || !column.sortKey) return null
  if (current?.key === column.sortKey) {
    return { key: column.sortKey, direction: current.direction === 'asc' ? 'desc' : 'asc' }
  }
  return { key: column.sortKey, direction: column.defaultSortDirection || 'asc' }
}

function SortIndicator({ active, direction }: { active: boolean, direction?: DataTableSortDirection }) {
  return <span aria-hidden="true">{active ? (direction === 'asc' ? '↑' : '↓') : '↕'}</span>
}

export function ResponsiveDataTable<Row, SortKey extends string>({
  rows,
  columns,
  getRowKey,
  sort,
  onSortChange,
  selection,
  activeRowKey,
  loading = false,
  skeletonRows = 6,
  emptyContent,
  minDesktopWidth = 960,
  mobileBreakpoint = 960,
  alignToSelectionInset = false,
  stickyHeaderOffset,
  stickyHeader = true,
  onRowClick,
  getRowStyle,
  rowAlignment = 'center',
  getDetailRows,
  groupedRows = false,
  density = 'compact',
  ariaLabel = 'Data table',
  style,
}: ResponsiveDataTableProps<Row, SortKey>) {
  const isMobile = useIsMobile(mobileBreakpoint)
  const comfortable = groupedRows && density === 'comfortable'
  const groupedRowStyle = { minHeight: comfortable ? 44 : 32, paddingTop: 0, paddingBottom: 0, borderBottom: 'none', opacity: 1 }
  const groupEdgeSpacing = comfortable ? spacing.sm : spacing.xs
  const headerScrollRef = useRef<HTMLDivElement>(null)
  const bodyScrollRef = useRef<HTMLDivElement>(null)
  const columnTemplate = `${selection ? '48px ' : ''}${columns.map((column) => column.width).join(' ')}`
  const desktopMinWidth = typeof minDesktopWidth === 'number' ? `${minDesktopWidth}px` : minDesktopWidth
  const someSelected = selection?.someSelected ?? Boolean(selection && selection.selectedKeys.size > 0 && !selection.allSelected)
  // The shared selection cell is 48px wide and centers an 18px checkbox.
  const selectionInset = alignToSelectionInset && !selection ? { paddingLeft: `calc(${spacing.md} + 15px)` } : undefined

  const updateSort = (column: DataTableColumn<Row, SortKey>) => {
    const next = getNextSort(column as DataTableColumn<unknown, SortKey>, sort)
    if (next) onSortChange?.(next)
  }

  return (
    <div
      role="table"
      aria-label={ariaLabel}
      style={{
        ...desktopTableStyle,
        ...({ '--table-row-hover': colors.tableRowHover } as CSSProperties),
        width: '100%',
        minWidth: 0,
        maxWidth: '100%',
        ...style,
      }}
    >
      <div
        ref={headerScrollRef}
        onScroll={event => {
          // Focus and scrollIntoView can move the clipped header independently.
          const body = bodyScrollRef.current
          if (body && body.scrollLeft !== event.currentTarget.scrollLeft) body.scrollLeft = event.currentTarget.scrollLeft
        }}
        style={{
          ...stickyHeaderViewportStyle,
          position: stickyHeader ? 'sticky' : 'static',
          top: stickyHeaderOffset ?? (isMobile ? 56 : 0),
        }}
      >
        <div
          role="row"
          style={{
            ...desktopHeaderStyle,
            ...selectionInset,
            gridTemplateColumns: columnTemplate,
            minWidth: desktopMinWidth,
          }}
        >
          {selection && (
            <div
              role="columnheader"
              style={desktopSelectionCellStyle}
            >
              <IndeterminateCheckbox
                checked={selection.allSelected}
                indeterminate={someSelected}
                onChange={selection.onToggleAll}
                aria-label={selection.selectAllLabel}
                disabled={selection.selectAllDisabled}
                style={checkboxStyle}
              />
            </div>
          )}
          {columns.map((column) => {
            const active = Boolean(column.sortKey && sort?.key === column.sortKey)
            return (
              <div
                key={column.id}
                role="columnheader"
                aria-sort={column.sortable ? (active ? (sort?.direction === 'asc' ? 'ascending' : 'descending') : 'none') : undefined}
                style={{
                  ...desktopCellStyle,
                  justifyContent: alignToJustify(column.align),
                }}
              >
                {column.sortable ? (
                  <ButtonBase
                    type="button"
                    onClick={() => updateSort(column)}
                    style={{ ...sortableHeaderStyle, justifyContent: alignToJustify(column.align) }}
                    aria-label={`${column.sortLabel || column.header}${active ? `, sorted ${sort?.direction === 'asc' ? 'ascending' : 'descending'}` : ''}`}
                  >
                    <span>{column.header}</span>
                    <SortIndicator active={active} direction={sort?.direction} />
                  </ButtonBase>
                ) : column.header}
              </div>
            )
          })}
        </div>
      </div>

      <div
        ref={bodyScrollRef}
        onScroll={(event) => {
          const header = headerScrollRef.current
          if (header && header.scrollLeft !== event.currentTarget.scrollLeft) header.scrollLeft = event.currentTarget.scrollLeft
        }}
        style={{
          ...tableBodyScrollerStyle,
          ...(isMobile ? mobileTableScrollerStyle : undefined),
        }}
      >
        <div style={{ minWidth: desktopMinWidth }}>

          {loading ? (
            Array.from({ length: skeletonRows }).map((_, rowIndex) => (
              <div key={rowIndex} role="row" style={{ ...desktopRowStyle, ...selectionInset, gridTemplateColumns: columnTemplate }}>
                {selection && (
                  <div>
                    <SkeletonBlock compact />
                  </div>
                )}
                {columns.map((column, columnIndex) => (
                  <div key={column.id}>
                    <SkeletonBlock compact={columnIndex !== 0} />
                  </div>
                ))}
              </div>
            ))
          ) : rows.length === 0 ? (
            <EmptyTableRegion content={emptyContent} />
          ) : rows.map((row, index) => {
            const rowKey = getRowKey(row)
            const selected = selection?.selectedKeys.has(rowKey) || activeRowKey === rowKey
            const selectable = selection?.isSelectable?.(row) ?? true
            const customRowStyle = getRowStyle?.(row, index)
            const rowBackground = customRowStyle?.background || (selected ? colors.surfaceMuted : colors.surface)
            const details = getDetailRows?.(row, index) || []
            return (
              <div key={rowKey} role="rowgroup" style={groupedRows ? { paddingBlock: groupEdgeSpacing, borderTop: index ? `1px solid ${colors.border}` : undefined, opacity: customRowStyle?.opacity, background: details.some(detail => detail.selection) ? undefined : rowBackground } : undefined}>
              <div
                key={rowKey}
                className={styles.row}
                role="row"
                aria-selected={selection || activeRowKey !== undefined ? selected : undefined}
                onClick={(event) => {
                  if (!onRowClick || isInteractiveTarget(event.target, event.currentTarget)) return
                  onRowClick(row, index, event)
                }}
                style={{
                  ...desktopRowStyle,
                  alignItems: rowAlignment,
                  ...(!groupedRows ? { minHeight: density === 'comfortable' ? 60 : 44, paddingTop: density === 'comfortable' ? spacing.lg : spacing.sm, paddingBottom: density === 'comfortable' ? spacing.lg : spacing.sm } : undefined),
                  ...selectionInset,
                  gridTemplateColumns: columnTemplate,
                  background: rowBackground,
                  cursor: onRowClick ? 'pointer' : 'default',
                  ...customRowStyle,
                  ...(groupedRows ? groupedRowStyle : undefined),
                }}
              >
                {selection && (
                  <div
                    role="cell"
                    style={desktopSelectionCellStyle}
                    onClick={(event) => event.stopPropagation()}
                  >
                    {(selection.showCheckbox?.(row) ?? true) && <CheckboxInput
                      checked={selected}
                      disabled={!selectable}
                      onChange={(event) => selection.onToggle(row, index, event)}
                      onDoubleClick={() => selection.onDoubleClick?.(row, index)}
                      aria-label={`Select ${selection.getRowLabel(row)}`}
                      style={{ ...checkboxStyle, cursor: selectable ? 'pointer' : 'not-allowed' }}
                    />}
                  </div>
                )}
                {columns.map((column) => (
                  <div
                    key={column.id}
                    role="cell"
                    style={{
                      ...desktopCellStyle,
                      justifyContent: alignToJustify(column.align),
                    }}
                  >
                    {column.render(row, index)}
                  </div>
                ))}
              </div>
              {details.map((detail) => <div key={detail.key} className={styles.row} role="row" aria-selected={detail.selection?.checked} onClick={event => {
                if (onRowClick && !isInteractiveTarget(event.target, event.currentTarget)) onRowClick(row, index, event)
              }} style={{ ...desktopRowStyle, alignItems: rowAlignment, ...selectionInset, gridTemplateColumns: columnTemplate, background: rowBackground, borderBottom: groupedRows ? 'none' : customRowStyle?.borderBottom || desktopRowStyle.borderBottom, ...(groupedRows ? { ...groupedRowStyle, color: colors.textSecondary } : undefined), cursor: onRowClick ? 'pointer' : 'default', ...detail.style }}>
                {selection && <div role="cell" style={desktopSelectionCellStyle} onClick={event => event.stopPropagation()}>
                  {detail.selection && <IndeterminateCheckbox checked={detail.selection.checked} disabled={detail.selection.disabled}
                    aria-label={detail.selection.label} onChange={detail.selection.onChange} style={checkboxStyle} />}
                </div>}
                {columns.map((column, columnIndex) => <div key={column.id} role="cell" style={{ ...desktopCellStyle, justifyContent: alignToJustify(column.align) }}>{detail.cells[columnIndex]}</div>)}
              </div>)}
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}

function alignToJustify(align: DataTableColumn<unknown, string>['align']) {
  if (align === 'center') return 'center'
  if (align === 'right') return 'flex-end'
  return 'flex-start'
}

function SkeletonBlock({ compact = false }: { compact?: boolean }) {
  return <div style={{ ...skeletonBlockStyle, width: compact ? '64%' : '82%' }} />
}

// Low-level grid primitives retained for custom layouts.
export function DataGridTable({ columns, header, children, style }: DataGridTableProps) {
  return (
    <div style={{ background: colors.surface, border: `1px solid ${colors.border}`, borderRadius: radius.xl, overflow: 'hidden', width: '100%', ...style }}>
      <div style={{ display: 'grid', gridTemplateColumns: columns, gap: spacing.md, padding: spacing.md, borderBottom: `1px solid ${colors.border}`, background: colors.surfaceMuted, color: colors.textSecondary, fontSize: typography.sizeXs, fontFamily: typography.fontSans, minWidth: 0, whiteSpace: 'normal', overflowWrap: 'anywhere' }}>
        {header}
      </div>
      {children}
    </div>
  )
}

export function DataGridRow({ columns, children, style, as = 'div', onClick }: DataGridRowProps) {
  const sharedStyle: CSSProperties = {
    ...({ '--table-row-hover': colors.tableRowHover } as CSSProperties),
    display: 'grid', gridTemplateColumns: columns, gap: spacing.md, padding: spacing.md,
    borderBottom: `1px solid ${colors.borderLight}`, alignItems: 'center', textAlign: 'left',
    width: '100%', minWidth: 0, fontFamily: typography.fontSans, fontSize: typography.sizeBase,
    fontWeight: typography.weightNormal, lineHeight: 1.45, whiteSpace: 'normal', overflowWrap: 'anywhere',
    background: colors.surface, ...style,
  }
  if (as === 'button') return <ButtonBase className={styles.row} type="button" onClick={onClick} style={sharedStyle}>{children}</ButtonBase>
  return <div className={styles.row} style={sharedStyle}>{children}</div>
}

const desktopTableStyle: CSSProperties = { background: colors.surface, border: `1px solid ${colors.border}`, borderRadius: radius.xl, width: '100%', boxSizing: 'border-box', fontFamily: typography.fontSans }
const desktopHeaderStyle: CSSProperties = { display: 'grid', gap: spacing.md, padding: spacing.md, borderBottom: `1px solid ${colors.border}`, background: colors.surfaceMuted, color: colors.textSecondary, fontSize: typography.sizeXs, fontWeight: typography.weightMedium, alignItems: 'center' }
const desktopRowStyle: CSSProperties = { display: 'grid', gap: spacing.md, padding: spacing.md, borderBottom: `1px solid ${colors.borderLight}`, alignItems: 'start', width: '100%', minWidth: 0, boxSizing: 'border-box', color: colors.text, fontSize: typography.sizeBase, lineHeight: 1.45, transition: 'background 0.1s ease' }
const desktopCellStyle: CSSProperties = { display: 'flex', alignItems: 'center', minWidth: 0, whiteSpace: 'normal', overflowWrap: 'anywhere' }
const desktopSelectionCellStyle: CSSProperties = { display: 'flex', alignItems: 'center', justifyContent: 'center' }
const sortableHeaderStyle: CSSProperties = { display: 'inline-flex', alignItems: 'center', gap: spacing.xs, width: '100%', padding: 0, border: 'none', background: 'transparent', color: colors.textSecondary, fontFamily: typography.fontSans, fontSize: typography.sizeXs, fontWeight: typography.weightMedium, cursor: 'pointer', textAlign: 'left' }
const mobileTableScrollerStyle: CSSProperties = { touchAction: 'pan-x pan-y', WebkitOverflowScrolling: 'touch', overscrollBehaviorX: 'contain' }
const stickyHeaderViewportStyle: CSSProperties = { position: 'sticky', zIndex: 3, overflow: 'hidden', borderRadius: `${radius.xl} ${radius.xl} 0 0`, background: colors.surfaceMuted, boxShadow: `0 1px 0 ${colors.border}` }
const tableBodyScrollerStyle: CSSProperties = { overflowX: 'auto', borderRadius: `0 0 ${radius.xl} ${radius.xl}` }
const checkboxStyle: CSSProperties = { accentColor: interaction.selected, width: 18, height: 18, margin: 0, cursor: 'pointer' }
const skeletonBlockStyle: CSSProperties = { height: 14, borderRadius: radius.sm, background: colors.borderLight, animation: 'skeletonPulse 1.4s ease-in-out infinite' }

/** A plain-text empty is the shared title; a node carries its own density and spacing. */
function EmptyTableRegion({ content }: { content: ReactNode }) {
  const region = typeof content === 'string' ? (content.trim() ? <EmptyState title={content} /> : null) : content
  return region ? <div role="status">{region}</div> : null
}