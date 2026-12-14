import { colors, radius, spacing, typography } from '@/lib/tokens'

/** The shared field and card styles for settings surfaces. */
export interface SettingsStyles {
  inputS: React.CSSProperties
  labelS: React.CSSProperties
  hintS: React.CSSProperties
  cardS: React.CSSProperties
  sectionTitleS: React.CSSProperties
  sectionSubS: React.CSSProperties
}

export const settingsStyles: SettingsStyles = {
  inputS: {
    width: '100%',
    padding: `${spacing.md} ${spacing.lg}`,
    border: `1px solid ${colors.border}`,
    borderRadius: radius.lg,
    fontSize: typography.sizeBase,
    fontFamily: typography.fontSans,
    boxSizing: 'border-box',
    outline: 'none',
    background: colors.surface,
  },
  labelS: {
    ...typography.label,
    color: colors.text,
    display: 'block',
    marginTop: spacing.xl,
  },
  hintS: {
    ...typography.helper,
    color: colors.textMuted,
    marginTop: spacing.xs,
    display: 'block',
  },
  cardS: {
    ...typography.body,
    background: colors.surface,
    border: `1px solid ${colors.border}`,
    borderRadius: radius.xl,
    padding: spacing['3xl'],
    marginBottom: spacing.xl,
  },
  sectionTitleS: {
    ...typography.h2,
    color: colors.text,
    margin: `0 0 ${spacing.md}`,
  },
  sectionSubS: {
    ...typography.body,
    color: colors.textSecondary,
    margin: 0,
    lineHeight: 1.6,
  },
}
