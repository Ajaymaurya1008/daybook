import { useState } from 'react'
import { AnimationCurve, View, type ViewSpec } from 'nitro-ui-renderer'
import { formatCompact } from '../domain/money'
import { space, usePalette, withAlpha } from '../theme'
import { Pressable } from './Pressable'
import { Txt } from './Txt'

/**
 * Charts are composed from native views rather than a canvas: bars are rounded views, and line
 * charts are chains of rotated hairline views. That keeps them crisp, themeable and cheap, and
 * it means every bar is a real touch target for drill-down.
 */

/** Slides a clipped view back to its resting place. Re-runs whenever its offset style changes. */
function riseIn(delay: number) {
  return (view: ViewSpec | null) => {
    if (view === null) return
    const { x, y } = view.translation
    if (x === 0 && y === 0) return
    view.animateSpring(0.7, 0.85, () => view.setTranslation(0, 0, 0)).startAnimation(delay)
  }
}

export interface BarDatum {
  key: string | number
  label: string
  value: number
  /** Optional second value drawn as a ghost bar behind, such as last period. */
  comparison?: number
  color?: string
  /** Drawn as an empty slot, for days that have not happened yet. */
  placeholder?: boolean
}

export function BarChart({
  data,
  height = 140,
  color,
  selectedKey,
  onSelect,
  average,
  showValues = false,
  labelEvery = 1,
  barRadius = 6,
  maxValue,
}: {
  data: BarDatum[]
  height?: number
  color?: string
  selectedKey?: string | number
  onSelect?: (datum: BarDatum) => void
  average?: number
  showValues?: boolean
  labelEvery?: number
  barRadius?: number
  /** Caps the scale so one outlier (rent day) doesn't flatten every other bar. Taller bars are clipped. */
  maxValue?: number
}) {
  const palette = usePalette()
  const fill = color ?? palette.accent
  const max = maxValue ?? Math.max(1, ...data.map((datum) => Math.max(datum.value, datum.comparison ?? 0)), average ?? 0)
  const plotHeight = height - 22 - (showValues ? 16 : 0)
  const anySelected = selectedKey !== undefined
  return (
    <View layout={{ height }}>
      <View layout={{ flex: 1, flexDirection: 'row', alignItems: 'flex-end', gap: data.length > 20 ? 2 : data.length > 10 ? 4 : 8 }}>
        {data.map((datum, index) => {
          const clipped = datum.value > max
          const barHeight = datum.placeholder === true ? plotHeight : Math.max(datum.value > 0 ? 3 : 2, Math.min(1, datum.value / max) * plotHeight)
          const ghostHeight = datum.comparison === undefined ? 0 : Math.max(2, (datum.comparison / max) * plotHeight)
          const selected = datum.key === selectedKey
          const dim = anySelected && !selected
          const barColor = datum.placeholder === true ? withAlpha(palette.textTertiary, 0.08) : datum.value <= 0 ? palette.surfaceSunken : (datum.color ?? fill)
          return (
            <Pressable
              mode="tap"
              key={datum.key}
              onPress={onSelect === undefined || datum.placeholder === true ? undefined : () => onSelect(datum)}
              haptic="selection"
              pressedScale={0.94}
              layout={{ flex: 1, height: '100%', justifyContent: 'flex-end', alignItems: 'center' }}
            >
              {showValues && datum.value > 0 && (
                <Txt variant="micro" tone={selected ? 'primary' : 'tertiary'} tabular lines={1} layout={{ marginBottom: 4 }}>
                  {formatCompact(datum.value)}
                </Txt>
              )}
              <View layout={{ width: '100%', height: Math.max(barHeight, ghostHeight), justifyContent: 'flex-end', overflow: 'hidden' }}>
                {ghostHeight > 0 && (
                  <View layout={{ position: 'absolute', bottom: 0, left: 0, right: 0, height: ghostHeight }} style={{ background: withAlpha(palette.textTertiary, 0.18), cornerRadius: barRadius }} />
                )}
                <View
                  ref={riseIn(Math.min(index * 0.018, 0.4))}
                  layout={{ height: barHeight, width: '100%' }}
                  style={{
                    background: barColor,
                    cornerRadius: Math.min(barRadius, barHeight / 2),
                    maskedCorners: barHeight > barRadius * 2 ? ['topLeft', 'topRight'] : undefined,
                    opacity: dim ? 0.35 : 1,
                    translateY: datum.placeholder === true ? 0 : barHeight,
                  }}
                />
                {clipped && <View layout={{ position: 'absolute', top: 3, left: '25%', right: '25%', height: 2 }} style={{ background: withAlpha('#FFFFFF', 0.7), cornerRadius: 1 }} />}
              </View>
              <View layout={{ height: 22, justifyContent: 'flex-end', alignItems: 'center', alignSelf: 'stretch' }}>
                {index % labelEvery === 0 && (
                  <Txt variant="micro" tone={selected ? 'primary' : 'tertiary'} lines={1} align="center" layout={{ width: 32 }}>
                    {datum.label}
                  </Txt>
                )}
              </View>
            </Pressable>
          )
        })}
      </View>
      {average !== undefined && average > 0 && (
        <View layout={{ position: 'absolute', left: 0, right: 0, top: height - 22 - (average / max) * plotHeight, height: 1 }} style={{ background: withAlpha(palette.textSecondary, 0.45) }} />
      )}
    </View>
  )
}

interface Point {
  x: number
  y: number
}

function Segment({ from, to, color, thickness }: { from: Point; to: Point; color: string; thickness: number }) {
  const dx = to.x - from.x
  const dy = to.y - from.y
  const length = Math.sqrt(dx * dx + dy * dy)
  const angle = (Math.atan2(dy, dx) * 180) / Math.PI
  const midX = (from.x + to.x) / 2
  const midY = (from.y + to.y) / 2
  return (
    <View
      layout={{ position: 'absolute', left: midX - length / 2 - thickness / 4, top: midY - thickness / 2, width: length + thickness / 2, height: thickness }}
      style={{ background: color, cornerRadius: thickness / 2, rotate: angle }}
    />
  )
}

export interface LineSeries {
  values: number[]
  color: string
  thickness?: number
  /** Fill a soft gradient under the line. */
  area?: boolean
  dashed?: boolean
}

/**
 * A line chart. `width` must be the drawable width in points (screen width minus padding), since
 * rotated segments are positioned absolutely. Pass `onScrub` to let the user drag across points.
 */
export function LineChart({
  width,
  height = 160,
  series,
  labels,
  selectedIndex,
  onSelect,
  baseline,
}: {
  width: number
  height?: number
  series: LineSeries[]
  labels?: { index: number; text: string }[]
  selectedIndex?: number
  onSelect?: (index: number) => void
  baseline?: number
}) {
  const palette = usePalette()
  const labelHeight = labels === undefined ? 0 : 20
  const plotHeight = height - labelHeight - 8
  const count = Math.max(...series.map((line) => line.values.length), 2)
  const max = Math.max(1, ...series.flatMap((line) => line.values), baseline ?? 0) * 1.08
  const step = width / (count - 1)
  const pointFor = (value: number, index: number): Point => ({ x: index * step, y: 4 + plotHeight - (value / max) * plotHeight })

  return (
    <View layout={{ width, height }}>
      <View layout={{ width, height: plotHeight + 8 }}>
        {[0.25, 0.5, 0.75].map((fraction) => (
          <View key={fraction} layout={{ position: 'absolute', left: 0, right: 0, top: 4 + plotHeight * fraction, height: 1 }} style={{ background: palette.hairline }} />
        ))}
        {series.map((line, seriesIndex) =>
          line.area === true
            ? line.values.map((value, index) => {
                if (index === line.values.length - 1) return null
                const a = pointFor(value, index)
                const b = pointFor(line.values[index + 1] ?? value, index + 1)
                const top = Math.min(a.y, b.y) + Math.abs(a.y - b.y) / 2
                return (
                  <View
                    key={`area-${seriesIndex}-${index}`}
                    layout={{ position: 'absolute', left: a.x, top, width: step + 0.5, height: Math.max(0, plotHeight + 4 - top) }}
                    style={{ background: { type: 'linear-gradient', colors: [withAlpha(line.color, 0.22), withAlpha(line.color, 0)] } }}
                  />
                )
              })
            : null,
        )}
        {baseline !== undefined && baseline > 0 && (
          <View layout={{ position: 'absolute', left: 0, right: 0, top: pointFor(baseline, 0).y, height: 1 }} style={{ background: withAlpha(palette.warning, 0.6) }} />
        )}
        {series.map((line, seriesIndex) =>
          line.values.map((value, index) => {
            if (index === line.values.length - 1) return null
            if (line.dashed === true && index % 2 === 1) return null
            return (
              <Segment
                key={`line-${seriesIndex}-${index}`}
                from={pointFor(value, index)}
                to={pointFor(line.values[index + 1] ?? value, index + 1)}
                color={line.color}
                thickness={line.thickness ?? 2.5}
              />
            )
          }),
        )}
        {selectedIndex !== undefined && series[0] !== undefined && series[0].values[selectedIndex] !== undefined && (
          <>
            <View layout={{ position: 'absolute', top: 0, bottom: 0, left: pointFor(0, selectedIndex).x - 0.5, width: 1 }} style={{ background: withAlpha(palette.textSecondary, 0.4) }} />
            <View
              layout={{ position: 'absolute', left: pointFor(0, selectedIndex).x - 6, top: pointFor(series[0].values[selectedIndex]!, selectedIndex).y - 6, width: 12, height: 12, borderWidth: 3 }}
              style={{ background: palette.canvas, borderColor: series[0].color, cornerRadius: 6 }}
            />
          </>
        )}
        {onSelect !== undefined && (
          <View layout={{ position: 'absolute', left: -step / 2, top: 0, bottom: 0, right: -step / 2, flexDirection: 'row' }}>
            {Array.from({ length: count }, (_, index) => (
              <Pressable key={index} mode="tap" onPress={() => onSelect(index)} haptic="selection" pressedScale={1} layout={{ flex: 1 }} />
            ))}
          </View>
        )}
      </View>
      {labels !== undefined && (
        <View layout={{ height: labelHeight, marginTop: 0 }}>
          {labels.map((label) => {
            const x = pointFor(0, label.index).x
            const alignEnd = x > width - 30
            const alignStart = x < 30
            return (
              <View key={label.index} layout={{ position: 'absolute', top: 4, left: alignStart ? 0 : alignEnd ? undefined : x - 30, right: alignEnd ? 0 : undefined, width: 60, alignItems: alignStart ? 'flex-start' : alignEnd ? 'flex-end' : 'center' }}>
                <Txt variant="micro" tone="tertiary" lines={1}>
                  {label.text}
                </Txt>
              </View>
            )
          })}
        </View>
      )}
    </View>
  )
}

/** A compact sparkline for cards. */
export function Sparkline({ values, width, height = 36, color }: { values: number[]; width: number; height?: number; color?: string }) {
  const palette = usePalette()
  if (values.length < 2) return <View layout={{ width, height }} />
  return <LineChart width={width} height={height} series={[{ values, color: color ?? palette.accent, thickness: 2, area: true }]} />
}

/** Horizontal bars for ranked lists such as top categories or merchants. */
export function RankBar({ ratio, color }: { ratio: number; color: string }) {
  const palette = usePalette()
  return (
    <View layout={{ height: 4, marginTop: space.xs, overflow: 'hidden' }} style={{ background: palette.surfaceSunken, cornerRadius: 2 }}>
      <View
        ref={(view: ViewSpec | null) => {
          if (view === null || view.translation.x === 0) return
          view.animate(0.6, AnimationCurve.EaseOut, () => view.setTranslation(0, 0, 0)).startAnimation(0.05)
        }}
        layout={{ height: 4, width: `${Math.max(2, Math.min(100, ratio * 100))}%` }}
        style={{ background: color, cornerRadius: 2, translateX: -480 }}
      />
    </View>
  )
}

/** Tracks a selection inside charts with a toggle when tapping the same item again. */
export function useChartSelection<T>(): [T | undefined, (value: T) => void] {
  const [selected, setSelected] = useState<T | undefined>(undefined)
  return [selected, (value: T) => setSelected((current) => (current === value ? undefined : value))]
}
