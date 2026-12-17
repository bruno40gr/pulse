export const colors = {
  // Brand
  crimson: '#FF0044',
  crimsonDark: '#CC0036',
  espresso: '#1A130F',
  cream: '#FAF6F0',
  teal: '#00A8C8',
  tealDark: '#0090AA',
  tealElectric: '#00BEDF',
  tealLight: '#E6F9FC',
  tealInk: '#00677A',
  yellow: '#F5A623',
  green: '#3D8B5F',
  greenDark: '#1F5C3A',

  // Neutrals
  text: '#1A1A1A',
  textSecondary: '#6B7280',
  tableSecondary: '#666666',
  textMuted: '#9CA3AF',
  border: '#E5E7EB',
  borderLight: '#F3F4F6',
  surface: '#FFFFFF',
  surfaceMuted: '#f6f8f8',
  surfaceSelected: '#E6F9FC',
  tableRowHover: 'rgba(0, 190, 223, 0.08)',
  background: '#fbfdfc',
  backgroundSecondary: '#F3F4F6',

  // Actions
  action: '#1A130F',
  link: '#2563EB',

  // Semantic info blue for status badges/notices; selection uses interaction roles.
  info: '#1D4ED8',
  infoSurface: '#EFF6FF',

  // Semantic (text-only, no background boxes)
  error: '#DC2626',
  success: '#16A34A',
  warning: '#92400E',
}

/** Electric teal interactions; deeper teal keeps text and focus legible on white. */
export const interaction = {
  selected: colors.tealElectric,
  selectedSurface: colors.tealLight,
  selectedText: colors.tealInk,
  onSelected: colors.espresso,
  focus: colors.tealInk,
  off: colors.textMuted,
  primary: colors.action,
} as const

/** Student identity, never availability, status or interaction state. */
export const calendarStudentPalette = [
  { surface: '#F3E8FF', border: '#8B5AB5', text: '#542777' },
  { surface: '#EDEBFF', border: '#6860AE', text: '#38316B' },
  { surface: '#F3EAF3', border: '#91688E', text: '#634460' },
  { surface: '#E9EDF3', border: '#718096', text: '#38465A' },
  { surface: '#E7F0FF', border: '#507CB8', text: '#274C7C' },
  { surface: '#F7E9F9', border: '#A462AC', text: '#683570' },
  { surface: '#EBEFFF', border: '#6378B8', text: '#354777' },
  { surface: '#F0E9FF', border: '#9170C4', text: '#5D4088' },
] as const

/** Academy calendar service categories; unrelated to selection and attendance status. */
export const calendarServicePalette = {
  frontDesk: { surface: '#CDE8DC', border: '#38745B', text: '#214D3B' },
  admin: { surface: '#E2DED2', border: '#807454', text: '#504832' },
  group: { surface: '#D5EBF8', border: '#28759D', text: '#174863' },
  band: { surface: '#F9DFB8', border: '#A36A20', text: '#67400D' },
  recording: { surface: '#DBD1F2', border: '#7251A0', text: '#49306C' },
  rehearsal: { surface: '#EEDCCB', border: '#92623E', text: '#603F25' },
  event: { surface: '#DBE4EA', border: '#586F80', text: '#334957' },
} as const

export const semanticColors = {
  accent: { background: colors.teal, text: colors.surface, border: colors.teal },
  newLead: { background: '#FFF0F4', text: colors.crimson, border: colors.crimson },
  success: { background: colors.success, text: colors.surface, border: colors.success },
  danger: { background: colors.error, text: colors.surface, border: colors.error },
  warning: { background: colors.surfaceMuted, text: colors.warning, border: colors.warning },
  neutral: { background: colors.surface, text: colors.textSecondary, border: colors.border },
}

export const typography = {
  fontSans: 'var(--font-dm-sans), sans-serif',
  fontDisplay: 'var(--font-baloo-2), sans-serif',
  fontMono: 'monospace',

  // Compact workspace scale: metadata 11–12, labels 13, tables/buttons 14,
  // body 15, headings 18+. Rem units preserve the display-size preference.
  sizeXs: '0.6875rem',
  sizeSm: '0.75rem',
  sizeBase: '0.875rem',
  sizeMd: '0.9375rem',
  size15: '0.9375rem',
  sizeLg: '1.125rem',
  sizeXl: '1.25rem',
  size2xl: '1.5rem',
  size3xl: '2rem',

  // Weights
  weightNormal: 400,
  weightMedium: 500,
  weightSemibold: 600,
  weightBold: 700,

  // Roles — use these instead of ad-hoc styles
  cardTitle: {
    fontFamily: 'var(--font-dm-sans), sans-serif',
    fontSize: '1rem',
    fontWeight: 700,
    lineHeight: 1.3,
  },
  metadataLabel: {
    fontFamily: 'var(--font-dm-sans), sans-serif',
    fontSize: '0.8rem',
    fontWeight: 500,
    lineHeight: 1.3,
  },
  pageTitle: {
    fontFamily: 'var(--font-baloo-2), sans-serif',
    fontSize: '1.6rem',
    fontWeight: 700,
    letterSpacing: '-0.02em',
    lineHeight: 1.05,
  },
  h1: {
    fontFamily: 'var(--font-baloo-2), sans-serif',
    fontSize: '2rem',
    fontWeight: 700,
    letterSpacing: '-0.02em',
    lineHeight: 1.05,
  },
  sectionTitle: {
    fontFamily: 'var(--font-baloo-2), sans-serif',
    fontSize: '1.25rem',
    fontWeight: 700,
    letterSpacing: '-0.015em',
    lineHeight: 1.2,
  },
  h2: {
    fontFamily: 'var(--font-dm-sans), sans-serif',
    fontSize: '1.125rem',
    fontWeight: 600,
    lineHeight: 1.3,
  },
  body: {
    fontFamily: 'var(--font-dm-sans), sans-serif',
    fontSize: '0.9375rem',
    fontWeight: 400,
    lineHeight: 1.5,
  },
  bodySmall: {
    fontFamily: 'var(--font-dm-sans), sans-serif',
    fontSize: '0.875rem',
    fontWeight: 400,
    lineHeight: 1.5,
  },
  label: {
    fontFamily: 'var(--font-dm-sans), sans-serif',
    fontSize: '0.8125rem',
    fontWeight: 500,
    lineHeight: 1.3,
  },
  helper: {
    fontFamily: 'var(--font-dm-sans), sans-serif',
    fontSize: '0.75rem',
    fontWeight: 400,
    lineHeight: 1.5,
  },
}

export const radius = {
  sm: '4px',
  md: '6px',
  lg: '8px',
  xl: '12px',
  '2xl': '16px',
  full: '9999px',
}

export const spacing = {
  xs: '4px',
  sm: '8px',
  md: '10px',
  lg: '14px',
  xl: '18px',
  '2xl': '22px',
  '3xl': '28px',
  '4xl': '40px',
}

/** Shared page-header ancestor row, including its accessible destination target. */
export const pageHeaderLayout = {
  insetTop: spacing.lg,
  breadcrumbHeight: 32,
} as const

export const motion = {
  quick: '240ms cubic-bezier(0.2, 0, 0, 1)',
}

export const shadows = {
  sm: '0 1px 3px rgba(0,0,0,0.08)',
  md: '0 4px 12px rgba(0,0,0,0.10)',
  lg: '0 8px 24px rgba(0,0,0,0.12)',
  xl: '0 20px 60px rgba(0,0,0,0.15)',
  panel: '-8px 0 40px rgba(0,0,0,0.12)',
}