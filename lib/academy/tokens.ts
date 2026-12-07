/**
 * Prototype token surface. Everything shared comes from `lib/tokens`, so a value fixed there reaches
 * the academy screens too. Only genuinely prototype-only scales are defined here (ODE-69).
 */
import { NOTE_COLORS } from './sticky-note-appearance'

import { colors } from '@/lib/tokens'

export * from '@/lib/tokens'


export const avatarSizes = {
  sm: 24,
  md: 36,
  lg: 48,
}

export const noteLane = {
  shared: { surface: NOTE_COLORS.white, border: colors.border, card: NOTE_COLORS.white, cardSticky: false },
  internal: { surface: NOTE_COLORS.white, border: colors.border, card: NOTE_COLORS.gray, cardSticky: true },
}
