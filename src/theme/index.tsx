import { createContext, useContext, useEffect, useMemo, type ReactNode } from 'react'
import { Appearance, useColorScheme, type FontAsset } from 'nitro-ui-renderer'
import geistBold from '../assets/fonts/Geist-Bold.ttf'
import geistMedium from '../assets/fonts/Geist-Medium.ttf'
import geistRegular from '../assets/fonts/Geist-Regular.ttf'
import geistSemiBold from '../assets/fonts/Geist-SemiBold.ttf'
import tabularBold from '../assets/fonts/GeistTabular-Bold.ttf'
import tabularMedium from '../assets/fonts/GeistTabular-Medium.ttf'
import tabularSemiBold from '../assets/fonts/GeistTabular-SemiBold.ttf'
import { usePref } from '../data/prefs'
import { categoryHues, dark, light, type CategoryHue, type Palette } from './palette'

export { withAlpha, categoryHues, type CategoryHue, type Palette } from './palette'

export type Weight = 'regular' | 'medium' | 'semibold' | 'bold'

/** Geist faces. Tabular faces keep digits the same width so changing amounts don't jitter. */
export const fonts: Record<Weight, FontAsset> = {
  regular: geistRegular,
  medium: geistMedium,
  semibold: geistSemiBold,
  bold: geistBold,
}
export const tabularFonts: Record<Weight, FontAsset> = {
  regular: tabularMedium,
  medium: tabularMedium,
  semibold: tabularSemiBold,
  bold: tabularBold,
}

export interface TypeStyle {
  size: number
  weight: Weight
  lineHeight?: number
}

/** The type scale. Sizes follow a 1.2 ratio around a 15 pt body. */
export const typeScale = {
  hero: { size: 44, weight: 'bold', lineHeight: 50 },
  display: { size: 34, weight: 'bold', lineHeight: 40 },
  title1: { size: 28, weight: 'bold', lineHeight: 34 },
  title2: { size: 22, weight: 'semibold', lineHeight: 28 },
  title3: { size: 19, weight: 'semibold', lineHeight: 24 },
  headline: { size: 16, weight: 'semibold', lineHeight: 21 },
  body: { size: 15, weight: 'regular', lineHeight: 21 },
  bodyMedium: { size: 15, weight: 'medium', lineHeight: 21 },
  callout: { size: 14, weight: 'medium', lineHeight: 19 },
  subhead: { size: 13, weight: 'medium', lineHeight: 18 },
  footnote: { size: 13, weight: 'regular', lineHeight: 18 },
  caption: { size: 12, weight: 'medium', lineHeight: 16 },
  micro: { size: 11, weight: 'semibold', lineHeight: 14 },
} satisfies Record<string, TypeStyle>

export type TypeVariant = keyof typeof typeScale

export const space = { xxs: 2, xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 24, xxxl: 32, huge: 48 } as const
export const radius = { xs: 6, sm: 10, md: 14, lg: 20, xl: 26, xxl: 32, pill: 999 } as const

export interface Theme {
  palette: Palette
  scheme: 'light' | 'dark'
  /** Resolves a category or account hue for the active scheme. */
  hue: (hue: CategoryHue | string) => string
}

const ThemeContext = createContext<Theme | undefined>(undefined)

function makeTheme(palette: Palette): Theme {
  return {
    palette,
    scheme: palette.scheme,
    hue: (hue) => {
      const entry = categoryHues[hue as CategoryHue] ?? categoryHues.slate
      return palette.scheme === 'dark' ? entry.dark : entry.light
    },
  }
}

const darkTheme = makeTheme(dark)
const lightTheme = makeTheme(light)

/**
 * Applies the stored theme preference to the native appearance (so system sheets, keyboards and
 * navigation bars follow it) and provides the matching palette.
 */
export function ThemeProvider({ children }: { children: ReactNode }) {
  const preference = usePref('theme')
  useEffect(() => {
    Appearance.setColorScheme(preference === 'system' ? 'auto' : preference)
  }, [preference])
  const scheme = useColorScheme()
  const resolved = preference === 'system' ? scheme : preference
  const theme = resolved === 'light' ? lightTheme : darkTheme
  return <ThemeContext.Provider value={theme}>{children}</ThemeContext.Provider>
}

export function useTheme(): Theme {
  const theme = useContext(ThemeContext)
  if (theme === undefined) throw new Error('useTheme must be used inside ThemeProvider.')
  return theme
}

export function usePalette(): Palette {
  return useTheme().palette
}

/** Memoizes a style factory against the active palette. */
export function useStyles<T>(factory: (palette: Palette, theme: Theme) => T): T {
  const theme = useTheme()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => factory(theme.palette, theme), [theme])
}
