import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AnimationCurve, View, type ViewSpec } from 'nitro-ui-renderer'
import { Area, Bar, CartesianChart, Line, PieChart, ReferenceLine, type ChartRef, type ChartSelection, type ChartTheme, type PieSelection } from 'nitro-ui-charts'
import { formatCompact, formatMoney, percent } from '../domain/money'
import { space, usePalette, withAlpha } from '../theme'
import { Txt } from './Txt'

/**
 * Charts are drawn natively by nitro-ui-charts (Core Graphics on iOS, Canvas on Android), which
 * gives scrubbing, animated transitions and a spoken summary for VoiceOver and TalkBack. These
 * wrappers apply Daybook's palette and money formatting so screens only pass data.
 *
 * Formatters and accessors are module-level or memoized on purpose: the chart rebuilds its scene
 * whenever a function prop changes identity.
 */

const money = (value: number) => formatMoney(value, { decimals: 'never' })
const axisMoney = (value: number | string) => (typeof value === 'number' ? formatCompact(value) : String(value))
const compactMoney = (value: number) => formatCompact(value)
const byIndex = (_: unknown, index: number) => index
const noInsets: [number, number, number, number] = [8, 0, 0, 0]

/** Chart colours from the app palette, so charts follow Daybook's theme rather than the system's. */
export function useChartTheme(): { colorScheme: 'light' | 'dark'; theme: Partial<ChartTheme> } {
  const palette = usePalette()
  return useMemo(
    () => ({
      colorScheme: palette.scheme,
      theme: {
        labelColor: palette.textTertiary,
        labelSize: 10,
        gridColor: palette.hairline,
        axisColor: palette.hairline,
        crosshairColor: withAlpha(palette.textSecondary, 0.5),
        background: palette.surface,
        positive: palette.positive,
        negative: palette.negative,
        tooltipBackground: palette.textPrimary,
        tooltipText: palette.canvas,
        tooltipSecondaryText: withAlpha(palette.canvas, 0.7),
      },
    }),
    [palette],
  )
}

/** Clears the native selection when the screen clears it (a new range, a reset). */
function useClearedSelection(selected: unknown) {
  const ref = useRef<ChartRef>(null)
  useEffect(() => {
    if (selected === undefined) ref.current?.select(null)
  }, [selected])
  return ref
}

export interface BarDatum {
  key: string | number
  label: string
  /** A fuller name read by VoiceOver while scrubbing, such as "4 Dec" for a bar labelled "4". */
  spokenLabel?: string
  value: number
  /** Optional second value drawn as a lighter bar beside it, such as last period. */
  comparison?: number
  color?: string
  /** A slot with no bar, for days that have not happened yet. */
  placeholder?: boolean
}

type BarRow = BarDatum & { amount: number | null; previous: number | null }

export function BarChart({
  data,
  height = 140,
  color,
  name = 'Spent',
  comparisonName = 'Previous',
  comparisonColor,
  selectedKey,
  onSelect,
  average,
  averageLabel = 'Avg',
  showValues = false,
  labelEvery = 1,
  maxValue,
  accessibilityLabel,
}: {
  data: BarDatum[]
  height?: number
  color?: string
  /** Series names, for the callout and VoiceOver. */
  name?: string
  comparisonName?: string
  comparisonColor?: string
  selectedKey?: string | number
  /** Called with the selected bar, or undefined when the selection clears. Turns off the built-in callout. */
  onSelect?: (datum: BarDatum | undefined) => void
  average?: number
  averageLabel?: string
  showValues?: boolean
  labelEvery?: number
  /** Caps the scale so one outlier (rent day) doesn't flatten every other bar. Taller bars are clipped. */
  maxValue?: number
  accessibilityLabel?: string
}) {
  const palette = usePalette()
  const chart = useChartTheme()
  const ref = useClearedSelection(selectedKey)
  const fill = color ?? palette.accent
  // Screens build `data` inline, so rows are keyed on content: the chart only rebuilds when values change.
  const signature = JSON.stringify(data)
  const rows = useMemo<BarRow[]>(
    () => (JSON.parse(signature) as BarDatum[]).map((datum) => ({ ...datum, amount: datum.placeholder === true ? null : datum.value, previous: datum.comparison ?? null })),
    [signature],
  )
  const hasComparison = data.some((datum) => datum.comparison !== undefined)
  const barColor = useCallback((datum: BarRow) => datum.color ?? fill, [fill])
  const xLabel = useCallback((value: number | string) => {
    const index = Number(value)
    return index % labelEvery === 0 ? (rows[index]?.label ?? '') : ''
  }, [rows, labelEvery])
  const formatX = useCallback((value: unknown) => {
    const row = rows[Number(value)]
    return row?.spokenLabel ?? row?.label ?? ''
  }, [rows])
  return (
    <CartesianChart
      ref={ref}
      data={rows}
      x={byIndex}
      xScale="band"
      layout={{ height }}
      colorScheme={chart.colorScheme}
      theme={chart.theme}
      insets={noInsets}
      bandPadding={data.length > 20 ? 0.25 : 0.35}
      xAxis={{ format: xLabel, line: false, ticks: false }}
      yAxis={{ inside: true, tickCount: 3, format: axisMoney, line: false, ticks: false }}
      yDomain={maxValue === undefined ? undefined : { max: maxValue }}
      formatX={formatX}
      selection={{ persist: onSelect !== undefined, callout: onSelect === undefined ? 'top' : false }}
      onSelect={onSelect === undefined ? undefined : (selection: ChartSelection<BarRow> | null) => onSelect(selection === null ? undefined : data[selection.index])}
      accessibilityLabel={accessibilityLabel}
    >
      {hasComparison && <Bar<BarRow> y="previous" name={comparisonName} color={comparisonColor ?? withAlpha(palette.textTertiary, 0.4)} radius={4} format={money} />}
      <Bar<BarRow> y="amount" name={name} colors={barColor} color={fill} radius={4} format={money} labels={showValues ? { format: compactMoney } : undefined} />
      {average !== undefined && average > 0 && <ReferenceLine y={average} label={averageLabel} dash={[4, 4]} color={withAlpha(palette.textSecondary, 0.6)} extendDomain={false} />}
    </CartesianChart>
  )
}

export interface LineSeries {
  name: string
  values: number[]
  color: string
  thickness?: number
  /** Fill a soft gradient under the line. */
  area?: boolean
  dashed?: boolean
}

type LineRow = { i: number } & Record<`s${number}`, number | null>

/** A line chart over evenly spaced points. `labels` names x positions by index. */
export function LineChart({
  height = 160,
  series,
  labels,
  selectedIndex,
  onSelect,
  baseline,
  pointLabels,
  accessibilityLabel,
}: {
  height?: number
  series: LineSeries[]
  labels?: { index: number; text: string }[]
  /** A name for each point, such as its date, read by VoiceOver while scrubbing. */
  pointLabels?: string[]
  selectedIndex?: number
  /** Called with the selected index, or undefined when the selection clears. Turns off the built-in callout. */
  onSelect?: (index: number | undefined) => void
  baseline?: number
  accessibilityLabel?: string
}) {
  const palette = usePalette()
  const chart = useChartTheme()
  const ref = useClearedSelection(selectedIndex)
  // Keyed on content, like BarChart: an inline `series` array doesn't rebuild the chart.
  const valuesKey = JSON.stringify(series.map((line) => line.values))
  const rows = useMemo(() => {
    const values = JSON.parse(valuesKey) as number[][]
    const count = Math.max(2, ...values.map((line) => line.length))
    return Array.from({ length: count }, (_, i) => {
      const row: LineRow = { i }
      values.forEach((line, k) => {
        row[`s${k}`] = line[i] ?? null
      })
      return row
    })
  }, [valuesKey])
  const labelKey = JSON.stringify(labels ?? [])
  const xAxis = useMemo(() => {
    const parsed = JSON.parse(labelKey) as { index: number; text: string }[]
    if (parsed.length === 0) return { hidden: true }
    const text = new Map(parsed.map((label) => [label.index, label.text]))
    return { tickValues: parsed.map((label) => label.index), format: (value: number | string) => text.get(Number(value)) ?? '', line: false, ticks: false }
  }, [labelKey])
  const pointKey = JSON.stringify(pointLabels ?? [])
  const formatX = useMemo(() => {
    const names = JSON.parse(pointKey) as string[]
    return (value: unknown) => names[Number(value)] ?? String(Number(value) + 1)
  }, [pointKey])
  return (
    <CartesianChart
      ref={ref}
      data={rows}
      x="i"
      formatX={formatX}
      layout={{ height }}
      colorScheme={chart.colorScheme}
      theme={chart.theme}
      insets={noInsets}
      xAxis={xAxis}
      yAxis={{ inside: true, tickCount: 3, format: axisMoney, line: false, ticks: false }}
      selection={{ persist: onSelect !== undefined, callout: onSelect === undefined ? 'top' : false }}
      onSelect={onSelect === undefined ? undefined : (selection: ChartSelection<LineRow> | null) => onSelect(selection?.index)}
      accessibilityLabel={accessibilityLabel}
    >
      {series.map((line, k) =>
        line.area === true ? (
          <Area<LineRow> key={k} y={`s${k}`} name={line.name} color={line.color} line={{ width: line.thickness ?? 2.5 }} format={money} />
        ) : (
          <Line<LineRow> key={k} y={`s${k}`} name={line.name} color={line.color} width={line.thickness ?? 2} dash={line.dashed === true ? [5, 4] : undefined} format={money} />
        ),
      )}
      {baseline !== undefined && baseline > 0 && <ReferenceLine y={baseline} dash={[4, 4]} color={withAlpha(palette.warning, 0.7)} />}
    </CartesianChart>
  )
}

export interface DonutSlice {
  key: string
  label: string
  value: number
  color: string
}

const sliceColor = (slice: DonutSlice) => slice.color

/** A donut with the total, or the selected slice, in the middle. Tap a slice to select it. */
export function DonutChart({ slices, size = 200, title, onSelect }: { slices: DonutSlice[]; size?: number; title: string; onSelect?: (slice: DonutSlice | undefined) => void }) {
  const chart = useChartTheme()
  const [selected, setSelected] = useState<PieSelection<DonutSlice> | undefined>(undefined)
  const total = slices.reduce((sum, slice) => sum + slice.value, 0)
  const keys = slices.map((slice) => slice.key).join('|')
  // A new set of slices (another range or kind) starts unselected.
  useEffect(() => setSelected(undefined), [keys])
  const hole = size * 0.62
  return (
    <View layout={{ height: size, alignItems: 'center', justifyContent: 'center' }}>
      <PieChart
        data={slices}
        value="value"
        label="label"
        colors={sliceColor}
        innerRadius={0.7}
        gap={2}
        format={money}
        colorScheme={chart.colorScheme}
        theme={chart.theme}
        selection={{ persist: true, callout: false }}
        onSelect={(selection) => {
          setSelected(selection ?? undefined)
          onSelect?.(selection?.datum)
        }}
        accessibilityLabel={`${title}: ${slices.map((slice) => `${slice.label} ${percent(total > 0 ? slice.value / total : 0)}`).join(', ')}`}
        layout={{ width: size, height: size }}
      />
      <View layout={{ position: 'absolute', width: hole, alignItems: 'center', gap: 2 }}>
        <Txt variant="caption" tone="secondary" lines={1} align="center">
          {selected === undefined ? title : selected.label}
        </Txt>
        <Txt variant="title3" tabular lines={1} align="center">
          {money(selected === undefined ? total : selected.value)}
        </Txt>
        {selected !== undefined && (
          <Txt variant="caption" tone="tertiary" lines={1} align="center">
            {percent(selected.fraction)}
          </Txt>
        )}
      </View>
    </View>
  )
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
