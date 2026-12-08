import { useEffect, useMemo, useState } from 'react'
import { DetailScreen } from '../components/Screen'
import { TransactionRow } from '../components/TransactionRow'
import { categoryBreakdown, categoryTrend } from '../data/analytics'
import { query, useTablesVersion } from '../data/db'
import { budgetProgress, getCategory } from '../data/entities'
import { findTransactionsSync, splitCounts } from '../data/transactions'
import { comparisonRange, endOfMonth, monthName, resolveRange, shortDate, type DateRange } from '../domain/dates'
import { formatMoney, percent } from '../domain/money'
import { useAppNavigation, useParams } from '../navigation/types'
import { space, usePalette, useTheme } from '../theme'
import { Amount, Delta } from '../ui/Amount'
import { BarChart } from '../ui/charts'
import { Button, EmptyState, HueIcon, Pressable, ProgressBar, Row, SectionHeader, Segmented, Stack, Surface, Txt } from '../ui/primitives'
import { RankBar } from '../ui/charts'

type RangeChoice = 'given' | 'thisMonth' | 'last3Months' | 'last6Months' | 'thisYear'

function rangeLabel(range: DateRange): string {
  return `${shortDate(range.start)} – ${shortDate(range.end)}`
}

/** Merchant totals within one category. Reads split lines so split transactions count only their share. */
export function merchantTotalsForCategory(categoryId: string, range: DateRange, limit = 6): { merchant: string; merchantKey: string; amount: number; count: number }[] {
  return query<{ merchant: string; merchant_key: string; amount: number; count: number }>(
    `SELECT MAX(merchant) AS merchant, merchant_key, SUM(amount) AS amount, COUNT(DISTINCT transaction_id) AS count
     FROM transaction_lines
     WHERE category_id = ? AND status = 'confirmed' AND occurred_at BETWEEN ? AND ? AND merchant_key <> ''
     GROUP BY merchant_key ORDER BY amount DESC LIMIT ?`,
    [categoryId, range.start, range.end, limit],
  ).map((row) => ({ merchant: row.merchant, merchantKey: row.merchant_key, amount: row.amount, count: row.count }))
}

export function CategoryDetailScreen() {
  const params = useParams('CategoryDetail')
  const navigation = useAppNavigation()
  const theme = useTheme()
  const palette = usePalette()
  const category = getCategory(params.categoryId)
  const color = theme.hue(category?.hue ?? 'slate')
  const [choice, setChoice] = useState<RangeChoice>('given')
  const chosen = choice === 'given' ? params.range : resolveRange(choice)
  const { current: range, previous: comparison, label: comparisonLabel } = comparisonRange(chosen)
  const version = useTablesVersion(['transactions', 'budgets', 'categories'])

  useEffect(() => {
    if (category !== undefined) navigation.setOptions({ title: category.name })
  }, [category, navigation])

  const data = useMemo(() => {
    const kind = category?.kind ?? 'expense'
    const current = categoryBreakdown(range, kind)
    const previous = categoryBreakdown(comparison, kind)
    const entry = current.find((item) => item.categoryId === params.categoryId)
    const before = previous.find((item) => item.categoryId === params.categoryId)
    const transactions = findTransactionsSync({ categoryIds: [params.categoryId], from: range.start, to: range.end, sort: 'newest', limit: 60 })
    const budget = budgetProgress().find((item) => item.budget.categoryId === params.categoryId)
    return {
      amount: entry?.amount ?? 0,
      count: entry?.count ?? 0,
      share: entry?.share ?? 0,
      previous: before?.amount ?? 0,
      trend: categoryTrend(params.categoryId, 6),
      merchants: merchantTotalsForCategory(params.categoryId, range),
      transactions,
      splits: splitCounts(),
      budget,
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.categoryId, range.start, range.end, version])

  if (category === undefined) {
    return (
      <DetailScreen>
        <EmptyState icon="tag" title="Category not found" message="It may have been deleted." />
      </DetailScreen>
    )
  }

  const topMerchant = data.merchants[0]?.amount ?? 1
  const trendAverage = data.trend.length > 0 ? data.trend.reduce((sum, point) => sum + point.amount, 0) / data.trend.length : 0

  return (
    <DetailScreen>
      <Stack gap={space.lg}>
        <Row gap={space.md}>
          <HueIcon icon={category.icon} hue={category.hue} size={52} />
          <Stack gap={2} layout={{ flex: 1 }}>
            <Txt variant="subhead" tone="secondary" lines={1}>
              {rangeLabel(range)}
            </Txt>
            <Amount value={data.amount} variant="title1" splitFraction animated />
          </Stack>
        </Row>
        <Row gap={space.sm} layout={{ flexWrap: 'wrap' }}>
          <Delta current={data.amount} previous={data.previous} goodWhenDown={category.kind === 'expense'} suffix={comparisonLabel} />
        </Row>
        <Segmented
          value={choice}
          onChange={setChoice}
          options={[
            { value: 'given', label: 'Selected' },
            { value: 'last3Months', label: '3M' },
            { value: 'last6Months', label: '6M' },
            { value: 'thisYear', label: 'YTD' },
          ]}
        />
      </Stack>

      <Row gap={space.sm}>
        <Stat label="Transactions" value={String(data.count)} />
        <Stat label="Average" value={data.count > 0 ? formatMoney(Math.round(data.amount / data.count), { decimals: 'never' }) : '—'} />
        <Stat label={category.kind === 'expense' ? 'Of spending' : 'Of income'} value={percent(data.share)} />
      </Row>

      <Surface padding={space.lg} layout={{ gap: space.md }}>
        <Row justify="space-between">
          <Txt variant="headline" lines={1}>
            Last 6 months
          </Txt>
          <Txt variant="footnote" tone="secondary" lines={1}>
            {`Avg ${formatMoney(Math.round(trendAverage), { decimals: 'never' })}/mo`}
          </Txt>
        </Row>
        <BarChart data={data.trend.map((point) => ({ key: point.month, label: monthName(point.month, true), value: point.amount }))} color={color} average={trendAverage} height={150} showValues />
      </Surface>

      {category.kind === 'expense' && (
        <Surface padding={space.lg} layout={{ gap: space.md }}>
          {data.budget === undefined ? (
            <Row>
              <Stack gap={2} layout={{ flex: 1 }}>
                <Txt variant="bodyMedium" lines={1}>
                  No budget yet
                </Txt>
                <Txt variant="footnote" tone="secondary">
                  {trendAverage > 0 ? `You usually spend about ${formatMoney(Math.round(trendAverage / 100) * 100, { decimals: 'never' })} a month here.` : 'Set a monthly limit to get alerts.'}
                </Txt>
              </Stack>
              <Button title="Set budget" size="sm" variant="tonal" onPress={() => navigation.navigate('BudgetEdit', { categoryId: category.id })} />
            </Row>
          ) : (
            <Pressable onPress={() => navigation.navigate('BudgetEdit', { id: data.budget?.budget.id })} pressedScale={0.99} layout={{ gap: space.sm }}>
              <Row justify="space-between">
                <Txt variant="bodyMedium" lines={1}>
                  {data.budget.budget.name}
                </Txt>
                <Txt variant="footnote" tone={data.budget.ratio > 1 ? 'negative' : 'secondary'} lines={1}>
                  {data.budget.remaining >= 0 ? `${formatMoney(data.budget.remaining, { decimals: 'never' })} left` : `${formatMoney(-data.budget.remaining, { decimals: 'never' })} over`}
                </Txt>
              </Row>
              <ProgressBar ratio={data.budget.ratio} color={data.budget.ratio > 1 ? palette.negative : data.budget.ratio > data.budget.budget.alertAt ? palette.warning : color} />
              <Txt variant="caption" tone="tertiary" lines={1}>
                {`${formatMoney(data.budget.spent, { decimals: 'never' })} of ${formatMoney(data.budget.budget.amount, { decimals: 'never' })} · resets ${shortDate(endOfMonth(Date.now()) + 1)}`}
              </Txt>
            </Pressable>
          )}
        </Surface>
      )}

      {data.merchants.length > 0 && (
        <Stack gap={space.sm}>
          <SectionHeader title="Top merchants" />
          <Surface padding={space.lg} layout={{ gap: space.lg }}>
            {data.merchants.map((merchant) => (
              <Pressable key={merchant.merchantKey} onPress={() => navigation.navigate('MerchantDetail', { merchantKey: merchant.merchantKey, merchant: merchant.merchant })} pressedScale={0.98}>
                <Row justify="space-between">
                  <Txt variant="bodyMedium" lines={1} layout={{ flexShrink: 1 }}>
                    {merchant.merchant}
                  </Txt>
                  <Txt variant="callout" tabular lines={1}>
                    {formatMoney(merchant.amount, { decimals: 'never' })}
                  </Txt>
                </Row>
                <Txt variant="caption" tone="tertiary" lines={1}>
                  {`${merchant.count} ${merchant.count === 1 ? 'payment' : 'payments'}`}
                </Txt>
                <RankBar ratio={merchant.amount / topMerchant} color={color} />
              </Pressable>
            ))}
          </Surface>
        </Stack>
      )}

      <Stack gap={space.sm}>
        <SectionHeader title="Transactions" subtitle={data.transactions.length === 60 ? 'Latest 60' : undefined} />
        {data.transactions.length === 0 ? (
          <Surface>
            <EmptyState compact icon={category.icon} title="Nothing in this period" message="Try a longer range." />
          </Surface>
        ) : (
          <Surface padding={0} layout={{ overflow: 'hidden', paddingVertical: space.xs }}>
            {data.transactions.map((transaction) => (
              <TransactionRow key={transaction.id} transaction={transaction} showDate splitCount={data.splits.get(transaction.id) ?? 0} onPress={(item) => navigation.navigate('TransactionDetail', { id: item.id })} />
            ))}
          </Surface>
        )}
      </Stack>
    </DetailScreen>
  )
}

export function Stat({ label, value, tone }: { label: string; value: string; tone?: 'positive' | 'negative' }) {
  return (
    <Surface padding={space.md} layout={{ flex: 1, gap: 4 }}>
      <Txt variant="caption" tone="secondary" lines={1}>
        {label}
      </Txt>
      <Txt variant="headline" tabular tone={tone} lines={1}>
        {value}
      </Txt>
    </Surface>
  )
}
