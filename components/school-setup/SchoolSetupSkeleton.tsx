import { colors, radius, spacing } from '@/lib/tokens'
import styles from '@/components/ui/LoadingSkeleton.module.css'

/** Sections that open as a list of records; the rest open as a form. */
const LIST_SECTIONS = new Set(['services', 'plans', 'teachers', 'locations', 'events'])

/**
 * The shape of the school settings screen: the sidebar, the progress row, the page header, then
 * whatever that section actually renders - a table, the overview tiles, or a form's cards. A skeleton
 * is only useful if the real screen lands where the blocks were.
 */
export function SchoolSetupSkeleton({ label = 'Loading school settings', section = null }: { label?: string; section?: string | null }) {
  const bar = (width: string | number, height: number, key?: string | number) =>
    <div key={key} className={styles.block} style={{ width, height, borderRadius: radius.sm, background: colors.borderLight }} />
  const field = (key: number) => <div key={key} style={{ display: 'grid', gap: 6 }}>{bar('30%', 12)}{bar('100%', 40)}</div>
  const card = (key: number) => <div key={key} aria-hidden="true" style={{ display: 'grid', gap: spacing.md, padding: 18, border: `1px solid ${colors.borderLight}`, borderRadius: radius.md, background: colors.surface }}>{bar('38%', 20)}{field(1)}{field(2)}</div>
  const row = (key: number) => <div key={key} aria-hidden="true" style={{ display: 'grid', gridTemplateColumns: '24px minmax(140px, 1.2fr) 1fr 1fr 1fr', alignItems: 'start', gap: spacing.md, padding: `${spacing.md} 0`, borderBottom: `1px solid ${colors.borderLight}` }}>
    {bar(18, 18)}{bar('70%', 14)}
    <div style={{ display: 'grid', gap: 6 }}>{bar('55%', 12)}{bar('45%', 12)}</div>
    <div style={{ display: 'grid', gap: 6 }}>{bar('60%', 12)}{bar('40%', 12)}</div>
    {bar('70%', 12)}
  </div>
  const table = <div aria-hidden="true" style={{ display: 'grid', gap: spacing.lg }}>
    {bar(140, 18)}
    <div style={{ border: `1px solid ${colors.borderLight}`, borderRadius: radius.md, background: colors.surface, padding: `0 ${spacing.lg}` }}>
      <div style={{ display: 'grid', gridTemplateColumns: '24px minmax(140px, 1.2fr) 1fr 1fr 1fr', gap: spacing.md, padding: `${spacing.md} 0`, background: colors.surfaceMuted }}>{[0, 1, 2, 3, 4].map(index => bar('60%', 10, index))}</div>
      {[0, 1, 2, 3].map(index => row(index))}
    </div>
  </div>
  const tiles = <div aria-hidden="true" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: spacing.xl }}>
    {[0, 1, 2, 3].map(index => <div key={index} style={{ display: 'grid', gap: spacing.sm, padding: 18, border: `1px solid ${colors.borderLight}`, borderRadius: radius.md, background: colors.surface }}>{bar('55%', 18)}{bar('35%', 12)}</div>)}
  </div>
  const body = section === null ? tiles : LIST_SECTIONS.has(section) ? table : <>{card(1)}{card(2)}</>

  return <div role="status" aria-label={label} aria-busy="true" style={{ display: 'flex', minHeight: '100dvh', background: colors.surfaceMuted }}>
    <aside aria-hidden="true" style={{ width: 252, flexShrink: 0, display: 'grid', alignContent: 'start', gap: spacing.md, padding: spacing.xl, borderRight: `1px solid ${colors.borderLight}`, background: colors.surface }}>
      {bar('120px', 24)}
      {bar('100%', 36)}
      {[0, 1, 2, 3, 4, 5, 6].map(index => bar('100%', 16, index))}
    </aside>
    <main aria-hidden="true" style={{ flex: 1, minWidth: 0, display: 'grid', alignContent: 'start', gap: spacing.xl, padding: spacing.xl }}>
      <div style={{ display: 'grid', gap: spacing.sm }}>
        <div style={{ display: 'flex', justifyContent: 'space-between' }}>{bar('220px', 12)}{bar('48px', 12)}</div>
        {bar('100%', 8)}
      </div>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: spacing.xl, flexWrap: 'wrap' }}>
        {bar('320px', 28)}
        <div style={{ display: 'flex', gap: spacing.sm }}>{bar('96px', 36)}{bar('132px', 36)}</div>
      </div>
      {body}
    </main>
  </div>
}

export default SchoolSetupSkeleton
