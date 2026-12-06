import { colors, radius, spacing } from '@/lib/tokens'
import styles from '@/components/ui/LoadingSkeleton.module.css'

/**
 * The shape of the school settings screen, not a stack of bars: the sidebar, the progress row, the
 * page header with its two actions, then the cards that hold the form. It should be hard to tell the
 * moment the real screen replaces it, which is the only test a skeleton has to pass.
 */
export function SchoolSetupSkeleton({ label = 'Loading school settings' }: { label?: string }) {
  const bar = (width: string, height: number, key?: string) => <div key={key} className={styles.block} style={{ width, height, borderRadius: radius.sm, background: colors.borderLight }} />
  const field = (key: number) => <div key={key} style={{ display: 'grid', gap: 6 }}>
    {bar('30%', 12)}
    {bar('100%', 40)}
  </div>
  const card = (key: number) => <div key={key} aria-hidden="true" style={{ display: 'grid', gap: spacing.md, padding: 18, border: `1px solid ${colors.borderLight}`, borderRadius: radius.md, background: colors.surface }}>
    {bar('38%', 20)}
    {field(1)}
    {field(2)}
  </div>

  return <div role="status" aria-label={label} aria-busy="true" style={{ display: 'flex', minHeight: '100dvh', background: colors.surfaceMuted }}>
    <aside aria-hidden="true" style={{ width: 252, flexShrink: 0, display: 'grid', alignContent: 'start', gap: spacing.md, padding: spacing.xl, borderRight: `1px solid ${colors.borderLight}`, background: colors.surface }}>
      {bar('120px', 24)}
      {[0, 1, 2, 3, 4, 5, 6].map(index => bar('100%', 16, String(index)))}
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
      {card(1)}
      {card(2)}
    </main>
  </div>
}

export default SchoolSetupSkeleton
