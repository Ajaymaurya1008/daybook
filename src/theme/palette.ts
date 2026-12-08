/**
 * Daybook colour system.
 *
 * Dark is the primary direction: a near-black canvas with a faint cool cast, surfaces that
 * step up in luminance rather than relying on borders, and a single iris accent. Light mode
 * mirrors the same roles on a soft paper canvas. Semantic roles (positive, negative, warning)
 * are tuned per scheme so they keep contrast against their own background.
 */
export type ColorSchemeName = 'light' | 'dark'

export interface Palette {
  scheme: ColorSchemeName
  /** App canvas behind every screen. */
  canvas: string
  /** Default raised surface for grouped content. */
  surface: string
  /** Surface one step above `surface`: sheets, popovers, pressed rows. */
  surfaceRaised: string
  /** Inset wells inside a surface: inputs, tracks, chips. */
  surfaceSunken: string
  /** Hairline separators. Use sparingly. */
  hairline: string
  textPrimary: string
  textSecondary: string
  textTertiary: string
  /** Text drawn on top of `accent`. */
  textOnAccent: string
  accent: string
  accentSoft: string
  accentStrong: string
  positive: string
  positiveSoft: string
  negative: string
  negativeSoft: string
  warning: string
  warningSoft: string
  info: string
  infoSoft: string
  /** Scrim behind sheets and overlays. */
  scrim: string
  /** Gradient stops for the hero balance card. */
  heroFrom: string
  heroVia: string
  heroTo: string
  shadow: string
}

export const dark: Palette = {
  scheme: 'dark',
  canvas: '#09090C',
  surface: '#131318',
  surfaceRaised: '#1B1B22',
  surfaceSunken: '#0E0E12',
  hairline: 'rgba(255,255,255,0.07)',
  textPrimary: '#F3F3F6',
  textSecondary: '#9C9CAB',
  textTertiary: '#5E5E6C',
  textOnAccent: '#0B0A12',
  accent: '#A99BFF',
  accentSoft: 'rgba(169,155,255,0.14)',
  accentStrong: '#C7BEFF',
  positive: '#4ADE9B',
  positiveSoft: 'rgba(74,222,155,0.12)',
  negative: '#FF7A85',
  negativeSoft: 'rgba(255,122,133,0.12)',
  warning: '#FFC266',
  warningSoft: 'rgba(255,194,102,0.13)',
  info: '#6CC6FF',
  infoSoft: 'rgba(108,198,255,0.13)',
  scrim: 'rgba(0,0,0,0.6)',
  heroFrom: '#2A2160',
  heroVia: '#17143A',
  heroTo: '#0D0C18',
  shadow: 'rgba(0,0,0,0.5)',
}

export const light: Palette = {
  scheme: 'light',
  canvas: '#F5F5F7',
  surface: '#FFFFFF',
  surfaceRaised: '#FFFFFF',
  surfaceSunken: '#EDEDF1',
  hairline: 'rgba(12,12,20,0.07)',
  textPrimary: '#0D0D12',
  textSecondary: '#62626F',
  textTertiary: '#A2A2AE',
  textOnAccent: '#FFFFFF',
  accent: '#5B48F0',
  accentSoft: 'rgba(91,72,240,0.09)',
  accentStrong: '#4433D6',
  positive: '#0E9F62',
  positiveSoft: 'rgba(14,159,98,0.09)',
  negative: '#E5484D',
  negativeSoft: 'rgba(229,72,77,0.09)',
  warning: '#C77A06',
  warningSoft: 'rgba(199,122,6,0.1)',
  info: '#0A84D0',
  infoSoft: 'rgba(10,132,208,0.09)',
  scrim: 'rgba(10,10,18,0.35)',
  heroFrom: '#5B48F0',
  heroVia: '#3D2FB8',
  heroTo: '#221A6E',
  shadow: 'rgba(20,16,60,0.12)',
}

/**
 * Category hues. Each entry has a foreground tuned for both schemes and a soft tint used as
 * the icon well. Kept to twelve so adjacent donut segments stay distinguishable.
 */
export const categoryHues = {
  iris: { dark: '#A99BFF', light: '#5B48F0' },
  coral: { dark: '#FF8A7A', light: '#E5533F' },
  amber: { dark: '#FFC266', light: '#C77A06' },
  mint: { dark: '#4ADE9B', light: '#0E9F62' },
  sky: { dark: '#6CC6FF', light: '#0A84D0' },
  rose: { dark: '#FF7EB6', light: '#D6337A' },
  lime: { dark: '#C4F06A', light: '#5E8F00' },
  teal: { dark: '#4FD8D0', light: '#0B8F88' },
  orange: { dark: '#FFA05C', light: '#D9661A' },
  violet: { dark: '#D58CFF', light: '#9B3FD6' },
  slate: { dark: '#A6ADC8', light: '#5B6280' },
  gold: { dark: '#F2D27A', light: '#A98200' },
} as const

export type CategoryHue = keyof typeof categoryHues

/** Returns `color` (a #RRGGBB string) with the given alpha as an rgba() string. */
export function withAlpha(color: string, alpha: number): string {
  if (color.startsWith('rgba')) return color
  const hex = color.replace('#', '')
  const r = parseInt(hex.slice(0, 2), 16)
  const g = parseInt(hex.slice(2, 4), 16)
  const b = parseInt(hex.slice(4, 6), 16)
  return `rgba(${r},${g},${b},${alpha})`
}
