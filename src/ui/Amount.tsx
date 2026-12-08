import { useEffect, useRef, useState } from 'react'
import { View } from 'nitro-ui-renderer'
import { usePref } from '../data/prefs'
import { formatMoney, getActiveCurrency, splitMoney, type Paise } from '../domain/money'
import { typeScale, usePalette, type TypeVariant } from '../theme'
import { Txt, type TextTone } from './Txt'
import type { LayoutStyleProps } from './types'

/** Smoothly counts from the previous value to the next one. Snaps when the change is tiny. */
export function useCountUp(value: number, duration = 650): number {
  const [display, setDisplay] = useState(value)
  const from = useRef(value)
  const current = useRef(value)
  useEffect(() => {
    from.current = current.current
    if (Math.abs(value - from.current) < 1) {
      current.current = value
      setDisplay(value)
      return
    }
    let frame = 0
    let cancelled = false
    const started = Date.now()
    const tick = () => {
      if (cancelled) return
      const progress = Math.min(1, (Date.now() - started) / duration)
      const eased = 1 - Math.pow(1 - progress, 3)
      const next = Math.round(from.current + (value - from.current) * eased)
      current.current = next
      setDisplay(next)
      if (progress < 1) frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => {
      cancelled = true
      cancelAnimationFrame(frame)
    }
  }, [value, duration])
  return display
}

export interface AmountProps {
  value: Paise
  variant?: TypeVariant
  tone?: TextTone
  color?: string
  /** Prefix + for positive values. */
  signed?: boolean
  /** Draw the paise at a smaller size, Apple Wallet style. Only for display sizes. */
  splitFraction?: boolean
  /** Animate changes. */
  animated?: boolean
  /** Ignore the privacy preference; for inputs the user is typing. */
  alwaysVisible?: boolean
  decimals?: 'auto' | 'always' | 'never'
  lines?: number
  layout?: LayoutStyleProps
  align?: 'start' | 'center' | 'end'
}

export function Amount({ value, variant = 'body', tone = 'primary', color, signed = false, splitFraction = false, animated = false, alwaysVisible = false, decimals = 'auto', layout, align }: AmountProps) {
  const palette = usePalette()
  const hidden = usePref('hideAmounts') && !alwaysVisible
  const counted = useCountUp(value)
  const shown = animated ? counted : value
  if (hidden) {
    return (
      <Txt variant={variant} tone={tone} color={color} tabular lines={1} layout={layout} align={align}>
        {`${getActiveCurrency().symbol.trim()} ••••`}
      </Txt>
    )
  }
  if (splitFraction) {
    const { whole, fraction } = splitMoney(shown)
    const size = typeScale[variant].size
    const prefix = signed && shown > 0 ? '+' : ''
    return (
      <View layout={{ flexDirection: 'row', alignItems: 'baseline', ...layout }}>
        <Txt variant={variant} tone={tone} color={color} tabular lines={1}>
          {prefix + whole}
        </Txt>
        <Txt variant={variant} size={Math.round(size * 0.55)} color={color ?? palette.textTertiary} tabular lines={1}>
          {fraction}
        </Txt>
      </View>
    )
  }
  return (
    <Txt variant={variant} tone={tone} color={color} tabular lines={1} layout={layout} align={align}>
      {formatMoney(shown, { signed, decimals })}
    </Txt>
  )
}

/** A percentage delta pill such as ↑ 12% or ↓ 4%. `goodWhenDown` flips the colour logic for spending. */
export function Delta({ current, previous, goodWhenDown = true, suffix }: { current: number; previous: number; goodWhenDown?: boolean; suffix?: string }) {
  const palette = usePalette()
  if (previous <= 0) {
    return (
      <Txt variant="caption" tone="tertiary" lines={1}>
        {suffix === undefined ? 'No earlier data' : `No data ${suffix}`}
      </Txt>
    )
  }
  const change = (current - previous) / previous
  const flat = Math.abs(change) < 0.005
  const up = change > 0
  const good = flat ? undefined : goodWhenDown ? !up : up
  const color = good === undefined ? palette.textSecondary : good ? palette.positive : palette.negative
  const arrow = flat ? '→' : up ? '↑' : '↓'
  const magnitude = Math.abs(change) >= 10 ? `${Math.round(Math.abs(change))}×` : `${Math.round(Math.abs(change) * 100)}%`
  return (
    <Txt variant="caption" color={color} tabular lines={1}>
      {`${arrow} ${flat ? '<1%' : magnitude}${suffix === undefined ? '' : ` ${suffix}`}`}
    </Txt>
  )
}
