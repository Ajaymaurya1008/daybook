import { useEffect, useMemo, useState } from 'react'
import { View } from 'nitro-ui-renderer'
import { DateRangeSheet } from '../components/DateRangeSheet'
import { HorizontalStrip } from '../components/HorizontalStrip'
import { Screen } from '../components/Screen'
import { categoryBreakdown, dailySpending, monthlyFlows, rangeMetrics, savingsGrowth, topMerchants, weeklyComparison } from '../data/analytics'
import { useTablesVersion } from '../data/db'
import { getCategory } from '../data/entities'
import { generateInsights, type Insight } from '../data/insights'
import { addDays, comparisonRange, endOfDay, endOfMonth, monthName, resolveRange, shortDate, startOfWeek, type DateRange, type RangePreset } from '../domain/dates'
import { formatCompact, formatMoney, percent } from '../domain/money'
import { useAppNavigation } from '../navigation/types'
import { space, usePalette, useTheme, withAlpha } from '../theme'
import { Amount, Delta } from '../ui/Amount'
import { BarChart, DonutChart, LineChart, RankBar, type DonutSlice } from '../ui/charts'
import { Chip, EmptyState, HueIcon, Icon, Pressable, Row, SectionHeader, Segmented, Stack, Surface, Txt } from '../ui/primitives'

const presets: RangePreset[] = ['thisMonth', 'lastMonth', 'last7', 'last30', 'last3Months', 'last6Months', 'thisYear', 'custom']
const presetLabels: Record<RangePreset, string> = {
  thisMonth: 'This month',
  lastMonth: 'Last month',
  last7: '7 days',
  last30: '30 days',
  last3Months: '3 months',
  last6Months: '6 months',
  thisYear: 'This year',
  custom: 'Custom',
}
const weekdays = ['M', 'T', 'W', 'T', 'F', 'S', 'S']
const weekdayNames = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']

/** Running totals, bucketed by week when a range is too long to draw day by day. */
function cumulative(points: number[], bucket: number): number[] {
  const values: number[] = []
  let total = 0
  points.forEach((value, index) => {
    total += value
    if ((index + 1) % bucket === 0 || index === points.length - 1) values.push(total)
  })
  return values
}

export function InsightsScreen() {
  const navigation = useAppNavigation()
  const theme = useTheme()
  const palette = usePalette()
  const version = useTablesVersion(['transactions', 'budgets', 'recurring', 'categories'])
  const [preset, setPreset] = useState<RangePreset>('thisMonth')
  const [custom, setCustom] = useState<DateRange | undefined>(undefined)
  const [picking, setPicking] = useState(false)
  const [kind, setKind] = useState<'expense' | 'income'>('expense')
  const [pace, setPace] = useState<number | undefined>(undefined)
  const [flowMonth, setFlowMonth] = useState<number | undefined>(undefined)
  const [weekday, setWeekday] = useState<number | undefined>(undefined)
  // Positions on the pace chart mean different days in another range.
  useEffect(() => setPace(undefined), [preset, custom])

  const data = useMemo(() => {
    const { current, previous, label } = comparisonRange(resolveRange(preset, Date.now(), custom))
    const days = dailySpending(current)
    const previousDays = dailySpending(previous)
    const bucket = days.length > 62 ? 7 : 1
    return {
      current,
      label,
      metrics: rangeMetrics(current),
      previousMetrics: rangeMetrics(previous),
      paceCurrent: cumulative(
        days.map((point) => point.amount),
        bucket,
      ),
      pacePrevious: cumulative(
        previousDays.map((point) => point.amount),
        bucket,
      ),
      bucket,
      dayStarts: days.filter((_, index) => (index + 1) % bucket === 0 || index === days.length - 1).map((point) => point.day),
      expenseCategories: categoryBreakdown(current, 'expense'),
      incomeCategories: categoryBreakdown(current, 'income'),
      merchants: topMerchants(current, 6),
      flows: monthlyFlows(6),
      week: weeklyComparison(),
      growth: savingsGrowth(6),
      insights: generateInsights(current),
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preset, custom, version])

  const categories = kind === 'expense' ? data.expenseCategories : data.incomeCategories
  const categoryTotal = categories.reduce((sum, item) => sum + item.amount, 0)
  // The six largest categories get their own slice; the rest share one so small slices stay readable.
  const donutSlices: DonutSlice[] = categories.slice(0, 6).map((item) => {
    const category = getCategory(item.categoryId)
    return { key: item.categoryId, label: category?.name ?? 'Other', value: item.amount, color: theme.hue(category?.hue ?? 'slate') }
  })
  const restTotal = categories.slice(6).reduce((sum, item) => sum + item.amount, 0)
  if (restTotal > 0) donutSlices.push({ key: 'rest', label: 'Everything else', value: restTotal, color: withAlpha(palette.textTertiary, 0.5) })
  const empty = data.metrics.count === 0
  const selectedPace = pace !== undefined ? data.paceCurrent[pace] : undefined
  const selectedFlow = data.flows.find((flow) => flow.month === flowMonth)

  return (
    <Screen
      title="Insights"
      eyebrow={`${shortDate(data.current.start)} – ${shortDate(data.current.end)}`}
      footer={
        <DateRangeSheet
          visible={picking}
          value={custom}
          onClose={() => setPicking(false)}
          onApply={(range) => {
            setCustom(range)
            setPreset('custom')
            setPicking(false)
          }}
        />
      }
    >
      <HorizontalStrip
        height={36}
        gap={space.xs}
        inset={space.lg}
        layout={{ marginHorizontal: -space.lg, marginTop: -space.md }}
        items={presets.map((item) => {
          const label = item === 'custom' && custom !== undefined ? `${shortDate(custom.start)} – ${shortDate(custom.end)}` : presetLabels[item]
          const selected = item === preset
          return {
            key: item,
            signature: `${label}:${selected}`,
            render: () => <Chip label={label} selected={selected} onPress={() => (item === 'custom' ? setPicking(true) : setPreset(item))} />,
          }
        })}
      />

      {empty ? (
        <Surface>
          <EmptyState icon="chart-pie" title="No transactions in this period" message="Pick a longer range, or add a few expenses to see where your money goes." />
        </Surface>
      ) : (
        <>
          <Surface padding={space.lg} layout={{ gap: space.lg }}>
            <Row align="flex-start">
              <Stack gap={4} layout={{ flex: 1 }}>
                <Txt variant="caption" tone="secondary" lines={1}>
                  Spent
                </Txt>
                <Amount value={data.metrics.expense} variant="title1" animated decimals="never" />
                <Delta current={data.metrics.expense} previous={data.previousMetrics.expense} suffix={data.label} />
              </Stack>
              <Stack gap={4} layout={{ alignItems: 'flex-end' }}>
                <Txt variant="caption" tone="secondary" lines={1}>
                  Earned
                </Txt>
                <Amount value={data.metrics.income} variant="title3" color={palette.positive} decimals="never" />
              </Stack>
            </Row>
            <Row gap={space.sm}>
              <MiniStat label="Saved" value={formatMoney(data.metrics.net, { decimals: 'never' })} tone={data.metrics.net >= 0 ? 'positive' : 'negative'} />
              <MiniStat label="Savings rate" value={data.metrics.savingsRate === undefined ? '—' : percent(data.metrics.savingsRate)} />
              <MiniStat label="Per day" value={formatMoney(data.metrics.averageDaily, { decimals: 'never' })} />
            </Row>
            <Row gap={space.sm}>
              <MiniStat label="Avg payment" value={formatMoney(data.metrics.averageTransaction, { decimals: 'never' })} />
              {data.metrics.largest !== undefined && (
                <MiniStat
                  label={`Largest${data.metrics.largest.merchant.length > 0 ? ` · ${data.metrics.largest.merchant}` : ''}`}
                  value={formatMoney(data.metrics.largest.amount, { decimals: 'never' })}
                  onPress={() => navigation.navigate('TransactionDetail', { id: data.metrics.largest!.id })}
                  grow={2}
                />
              )}
            </Row>
          </Surface>

          {data.insights.length > 0 && (
            <Stack gap={space.sm}>
              <SectionHeader title="Highlights" subtitle="Calculated from your transactions on this device" />
              <HorizontalStrip
                height={150}
                gap={space.sm}
                inset={space.lg}
                layout={{ marginHorizontal: -space.lg }}
                items={data.insights.map((insight) => ({
                  key: insight.id,
                  signature: `${JSON.stringify(insight)}:${data.current.start}-${data.current.end}`,
                  render: () => (
                    <InsightCard
                      insight={insight}
                      onPress={
                        insight.categoryId !== undefined
                          ? () => navigation.navigate('CategoryDetail', { categoryId: insight.categoryId as string, range: data.current })
                          : insight.transactionId !== undefined
                            ? () => navigation.navigate('TransactionDetail', { id: insight.transactionId as string })
                            : undefined
                      }
                    />
                  ),
                }))}
              />
            </Stack>
          )}

          <Surface padding={space.lg} layout={{ gap: space.md }}>
            <Row justify="space-between" align="flex-start">
              <Stack gap={2} layout={{ flex: 1 }}>
                <Txt variant="headline" lines={1}>
                  Spending pace
                </Txt>
                <Txt variant="footnote" tone="secondary" lines={1}>
                  {selectedPace !== undefined && data.dayStarts[pace ?? 0] !== undefined ? `${formatMoney(selectedPace, { decimals: 'never' })} by ${shortDate(data.dayStarts[pace ?? 0] as number)}` : `Running total${data.bucket > 1 ? ' by week' : ''}`}
                </Txt>
              </Stack>
              <Stack gap={4} layout={{ alignItems: 'flex-end' }}>
                <Legend color={palette.accent} label="This period" />
                <Legend color={palette.textTertiary} label="Previous" dashed />
              </Stack>
            </Row>
            <LineChart
              height={170}
              series={[
                { name: 'Previous', values: data.pacePrevious, color: palette.textTertiary, thickness: 1.5, dashed: true },
                { name: 'This period', values: data.paceCurrent, color: palette.accent, thickness: 2.5, area: true },
              ]}
              selectedIndex={pace}
              onSelect={setPace}
              pointLabels={data.dayStarts.map((day) => shortDate(day))}
              accessibilityLabel="Running total of spending, this period against the previous one"
              labels={[
                { index: 0, text: shortDate(data.current.start) },
                { index: Math.max(0, data.paceCurrent.length - 1), text: shortDate(data.current.end) },
              ]}
            />
            {pace !== undefined && <Chip label="Clear" icon="x" size="sm" onPress={() => setPace(undefined)} />}
          </Surface>

          <Stack gap={space.sm}>
            <SectionHeader title="Categories" />
            <Surface padding={space.lg} layout={{ gap: space.lg }}>
              <Segmented
                value={kind}
                onChange={setKind}
                options={[
                  { value: 'expense', label: 'Spending' },
                  { value: 'income', label: 'Income' },
                ]}
              />
              {categories.length === 0 ? (
                <EmptyState compact icon="chart-pie" title={kind === 'expense' ? 'No spending' : 'No income'} message="Nothing recorded in this period." />
              ) : (
                <>
                  <DonutChart slices={donutSlices} title={kind === 'expense' ? 'Spent' : 'Earned'} />
                  <Stack gap={space.lg}>
                    {categories.map((item) => {
                      const category = getCategory(item.categoryId)
                      return (
                        <Pressable key={item.categoryId} onPress={() => navigation.navigate('CategoryDetail', { categoryId: item.categoryId, range: data.current })} pressedScale={0.98} layout={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
                          <HueIcon icon={category?.icon ?? 'tag'} hue={category?.hue ?? 'slate'} size={36} />
                          <Stack gap={2} layout={{ flex: 1 }}>
                            <Row justify="space-between">
                              <Txt variant="bodyMedium" lines={1} layout={{ flexShrink: 1 }}>
                                {category?.name ?? 'Other'}
                              </Txt>
                              <Txt variant="callout" tabular lines={1}>
                                {formatMoney(item.amount, { decimals: 'never' })}
                              </Txt>
                            </Row>
                            <Row justify="space-between">
                              <Txt variant="caption" tone="tertiary" lines={1}>
                                {`${item.count} ${item.count === 1 ? 'transaction' : 'transactions'}`}
                              </Txt>
                              <Txt variant="caption" tone="secondary" lines={1}>
                                {percent(categoryTotal > 0 ? item.amount / categoryTotal : 0)}
                              </Txt>
                            </Row>
                            <RankBar ratio={item.amount / (categories[0]?.amount ?? 1)} color={theme.hue(category?.hue ?? 'slate')} />
                          </Stack>
                        </Pressable>
                      )
                    })}
                  </Stack>
                </>
              )}
            </Surface>
          </Stack>
        </>
      )}

      <Surface padding={space.lg} layout={{ gap: space.md }}>
        <Row justify="space-between" align="flex-start">
          <Stack gap={2} layout={{ flex: 1 }}>
            <Txt variant="headline" lines={1}>
              Cash flow
            </Txt>
            <Txt variant="footnote" tone="secondary" lines={1}>
              {selectedFlow !== undefined ? `${monthName(selectedFlow.month)}: in ${formatCompact(selectedFlow.income)} · out ${formatCompact(selectedFlow.expense)}` : 'Last 6 months · tap a month'}
            </Txt>
          </Stack>
          <Stack gap={4} layout={{ alignItems: 'flex-end' }}>
            <Legend color={palette.accent} label="Spent" />
            <Legend color={withAlpha(palette.positive, 0.45)} label="Earned" />
          </Stack>
        </Row>
        <BarChart
          data={data.flows.map((flow) => ({ key: flow.month, label: monthName(flow.month, true), value: flow.expense, comparison: flow.income }))}
          name="Spent"
          comparisonName="Earned"
          comparisonColor={withAlpha(palette.positive, 0.45)}
          selectedKey={flowMonth}
          onSelect={(datum) => setFlowMonth(datum?.key as number | undefined)}
          height={170}
          accessibilityLabel="Money earned and spent in each of the last 6 months"
        />
        {selectedFlow !== undefined && (
          <Row gap={space.xs} layout={{ flexWrap: 'wrap' }}>
            <Chip
              label={`See ${monthName(selectedFlow.month)} transactions`}
              icon="list"
              size="sm"
              onPress={() => navigation.navigate('Transactions', { filter: { from: selectedFlow.month, to: endOfMonth(selectedFlow.month) } })}
            />
            <Chip label="Clear" icon="x" size="sm" onPress={() => setFlowMonth(undefined)} />
          </Row>
        )}
        <Row gap={space.sm}>
          {data.growth.length > 0 && (
            <Txt variant="caption" tone="secondary" layout={{ flex: 1 }}>
              {`Net saved over 6 months: ${formatMoney(data.growth[data.growth.length - 1]?.cumulative ?? 0, { decimals: 'never' })}`}
            </Txt>
          )}
        </Row>
      </Surface>

      <Surface padding={space.lg} layout={{ gap: space.md }}>
        <Row justify="space-between">
          <Txt variant="headline" lines={1}>
            This week vs last
          </Txt>
          <Txt variant="footnote" tone="secondary" lines={1}>
            {weekday !== undefined
              ? `${weekdayNames[weekday]}: ${formatCompact(data.week.thisWeek[weekday] ?? 0)} vs ${formatCompact(data.week.lastWeek[weekday] ?? 0)}`
              : `${formatCompact(data.week.thisWeek.reduce((a, b) => a + b, 0))} vs ${formatCompact(data.week.lastWeek.reduce((a, b) => a + b, 0))}`}
          </Txt>
        </Row>
        <BarChart
          data={weekdays.map((label, index) => ({ key: index, label, value: data.week.thisWeek[index] ?? 0, comparison: data.week.lastWeek[index] ?? 0 }))}
          name="This week"
          comparisonName="Last week"
          selectedKey={weekday}
          onSelect={(datum) => setWeekday(datum?.key as number | undefined)}
          height={140}
          accessibilityLabel="Spending per weekday, this week against last week"
        />
        {weekday !== undefined && (
          <Row gap={space.xs} layout={{ flexWrap: 'wrap' }}>
            {[0, -7].map((offset) => {
              const day = addDays(startOfWeek(Date.now()), weekday + offset)
              return (
                <Chip
                  key={offset}
                  size="sm"
                  icon="list"
                  label={`${offset === 0 ? 'This' : 'Last'} ${weekdayNames[weekday]}`}
                  onPress={day > Date.now() ? undefined : () => navigation.navigate('Transactions', { filter: { from: day, to: endOfDay(day) } })}
                />
              )
            })}
            <Chip label="Clear" icon="x" size="sm" onPress={() => setWeekday(undefined)} />
          </Row>
        )}
      </Surface>

      {data.merchants.length > 0 && (
        <Stack gap={space.sm}>
          <SectionHeader title="Top merchants" />
          <Surface padding={0} layout={{ overflow: 'hidden' }}>
            {data.merchants.map((merchant, index) => (
              <Pressable key={merchant.merchantKey} onPress={() => navigation.navigate('MerchantDetail', { merchantKey: merchant.merchantKey, merchant: merchant.merchant })} pressedScale={0.99} layout={{ flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.md }}>
                <Txt variant="callout" tone="tertiary" tabular layout={{ width: 18 }} lines={1}>
                  {String(index + 1)}
                </Txt>
                <Stack gap={2} layout={{ flex: 1 }}>
                  <Txt variant="bodyMedium" lines={1}>
                    {merchant.merchant}
                  </Txt>
                  <Txt variant="caption" tone="tertiary" lines={1}>
                    {`${merchant.count} ${merchant.count === 1 ? 'payment' : 'payments'}`}
                  </Txt>
                </Stack>
                <Txt variant="callout" tabular lines={1}>
                  {formatMoney(merchant.amount, { decimals: 'never' })}
                </Txt>
                <Icon name="chevron-right" size={14} color={palette.textTertiary} />
              </Pressable>
            ))}
          </Surface>
        </Stack>
      )}
    </Screen>
  )
}

function MiniStat({ label, value, tone, onPress, grow = 1 }: { label: string; value: string; tone?: 'positive' | 'negative'; onPress?: () => void; grow?: number }) {
  const palette = usePalette()
  const content = (
    <>
      <Txt variant="caption" tone="secondary" lines={1}>
        {label}
      </Txt>
      <Txt variant="headline" tabular tone={tone} lines={1}>
        {value}
      </Txt>
    </>
  )
  const layout = { flex: grow, gap: 2, padding: space.md }
  const style = { background: palette.surfaceSunken, cornerRadius: 12 }
  return onPress === undefined ? (
    <View layout={layout} style={style}>
      {content}
    </View>
  ) : (
    <Pressable onPress={onPress} pressedScale={0.98} layout={layout} style={style}>
      {content}
    </Pressable>
  )
}

function Legend({ color, label, dashed = false }: { color: string; label: string; dashed?: boolean }) {
  return (
    <Row gap={6}>
      <View layout={{ width: 12, height: dashed ? 2 : 8 }} style={{ background: color, cornerRadius: dashed ? 1 : 2, opacity: dashed ? 0.8 : 1 }} />
      <Txt variant="caption" tone="secondary" lines={1}>
        {label}
      </Txt>
    </Row>
  )
}

function InsightCard({ insight, onPress }: { insight: Insight; onPress?: () => void }) {
  const palette = usePalette()
  const color = insight.tone === 'positive' ? palette.positive : insight.tone === 'negative' ? palette.negative : insight.tone === 'warning' ? palette.warning : insight.tone === 'info' ? palette.info : palette.accent
  return (
    <Surface onPress={onPress} padding={space.lg} layout={{ width: 240, height: 150, gap: space.sm }}>
      <View layout={{ width: 32, height: 32, alignItems: 'center', justifyContent: 'center' }} style={{ background: withAlpha(color, 0.14), cornerRadius: 10 }}>
        <Icon name={insight.icon} size={17} color={color} />
      </View>
      <Txt variant="bodyMedium" lines={2}>
        {insight.title}
      </Txt>
      <Txt variant="caption" tone="secondary" lines={3}>
        {insight.detail}
      </Txt>
    </Surface>
  )
}
