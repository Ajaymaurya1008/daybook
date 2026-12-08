import { Text } from 'nitro-ui-renderer'
import type { GestureRecognizer, LayoutStyleProps } from './types'
import { fonts, tabularFonts, typeScale, usePalette, type Palette, type TypeVariant, type Weight } from '../theme'

export type TextTone = 'primary' | 'secondary' | 'tertiary' | 'accent' | 'positive' | 'negative' | 'warning' | 'info' | 'onAccent'

const toneKey: Record<TextTone, keyof Palette> = {
  primary: 'textPrimary',
  secondary: 'textSecondary',
  tertiary: 'textTertiary',
  accent: 'accent',
  positive: 'positive',
  negative: 'negative',
  warning: 'warning',
  info: 'info',
  onAccent: 'textOnAccent',
}

export interface TxtProps {
  children?: string | number | (string | number)[]
  variant?: TypeVariant
  tone?: TextTone
  /** A raw colour. Overrides `tone`. */
  color?: string
  weight?: Weight
  size?: number
  /** Uses the tabular-digit face so numbers keep a constant width. */
  tabular?: boolean
  /** Maximum lines. `1` uses the cheaper single-line renderer on iOS. */
  lines?: number
  align?: 'start' | 'center' | 'end'
  layout?: LayoutStyleProps
  opacity?: number
  gestureRecognizers?: GestureRecognizer[]
}

export function Txt({ children, variant = 'body', tone = 'primary', color, weight, size, tabular, lines, align, layout, opacity, gestureRecognizers }: TxtProps) {
  const palette = usePalette()
  const style = typeScale[variant]
  const resolvedWeight = weight ?? style.weight
  const fontSize = size ?? style.size
  const text = Array.isArray(children) ? children.join('') : children === undefined ? '' : String(children)
  const common = {
    font: (tabular === true ? tabularFonts : fonts)[resolvedWeight],
    fontSize,
    color: color ?? (palette[toneKey[tone]] as string),
    textAlign: align,
    layout,
    style: opacity === undefined ? undefined : { opacity },
    gestureRecognizers,
  }
  if (lines === 1) {
    return (
      <Text key="single" {...common} numberOfLines={1} iosRenderer="core-text">
        {text}
      </Text>
    )
  }
  return (
    <Text key="multi" {...common} iosRenderer="label" lineHeight={size === undefined ? style.lineHeight : undefined} numberOfLines={lines ?? 0}>
      {text}
    </Text>
  )
}
