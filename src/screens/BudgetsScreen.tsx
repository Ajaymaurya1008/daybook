import { useMemo } from 'react'
import { View } from 'nitro-ui-renderer'
import { DetailScreen } from '../components/Screen'
import { categoryTrend } from '../data/analytics'
import { useTablesVersion } from '../data/db'
import { budgetProgress, getCategory, listCategories, type BudgetProgress } from '../data/entities'
import { daysBetween, shortDate } from '../domain/dates'
import { formatMoney } from '../domain/money'
import { useAppNavigation } from '../navigation/types'
import { space, usePalette, useTheme } from '../theme'
import { Amount } from '../ui/Amount'
import { Button, EmptyState, HueIcon, Pressable, ProgressBar, Row, SectionHeader, Stack, Surface, Txt } from '../ui/primitives'

export function budgetColor(progress: BudgetProgress, palette: ReturnType<typeof usePalette>, fallback: string): string {
  if (progress.ratio > 1) return palette.negative
  if (progress.ratio >= progress.budget.alertAt || progress.projected > progress.budget.amount) return palette.warning
  return fallback
}

export function budgetStatus(progress: BudgetProgress, now = Date.now()): string {
  const daysLeft = Math.max(0, daysBetween(now, progress.window.end))
  if (progress.ratio > 1) return `Over by ${formatMoney(progress.spent - progress.budget.amount, { decimals: 'never' })}`
  if (progress.projected > progress.budget.amount) return `On pace for ${formatMoney(progress.projected, { decimals: 'never' })} · ${daysLeft} days left`
  if (daysLeft === 0) return 'Last day'
  return `${formatMoney(Math.floor(progress.remaining / Math.max(1, daysLeft)), { decimals: 'never' })}/day for ${daysLeft} days`
}

export function BudgetsScreen() {
  const navigation = useAppNavigation()
  const theme = useTheme()
  const palette = usePalette()
  const version = useTablesVersion(['budgets', 'transactions', 'categories'])
  const { budgets, suggestions } = useMemo(() => {
    const items = budgetProgress()
    const covered = new Set(items.map((item) => item.budget.categoryId))
    const ideas = listCategories()
      .filter((category) => category.kind === 'expense' && !covered.has(category.id))
      .map((category) => {
        const trend = categoryTrend(category.id, 3)
        return { category, average: trend.reduce((sum, point) => sum + point.amount, 0) / Math.max(1, trend.length) }
      })
      .filter((item) => item.average >= 100000)
      .sort((a, b) => b.average - a.average)
      .slice(0, 4)
    return { budgets: items, suggestions: ideas }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version])
  const overall = budgets.find((item) => item.budget.categoryId === null)
  const rest = budgets.filter((item) => item !== overall)
  const now = Date.now()

  return (
    <DetailScreen>
      {overall !== undefined && (
        <Surface tone="raised" padding={space.xl} layout={{ gap: space.md }} onPress={() => navigation.navigate('BudgetEdit', { id: overall.budget.id })}>
          <Row justify="space-between">
            <Txt variant="subhead" tone="secondary" lines={1}>
              {overall.budget.name}
            </Txt>
            <Txt variant="footnote" tone="tertiary" lines={1}>
              {`${shortDate(overall.window.start)} – ${shortDate(overall.window.end)}`}
            </Txt>
          </Row>
          <Row align="flex-end" gap={space.xs}>
            <Amount value={overall.remaining} variant="display" decimals="never" color={overall.remaining < 0 ? palette.negative : undefined} />
            <Txt variant="callout" tone="secondary" layout={{ marginBottom: 6 }} lines={1}>
              {overall.remaining < 0 ? 'over' : 'left'}
            </Txt>
          </Row>
          <ProgressBar ratio={overall.ratio} height={10} color={budgetColor(overall, palette, palette.accent)} marker={(now - overall.window.start) / (overall.window.end - overall.window.start)} />
          <Row justify="space-between">
            <Txt variant="footnote" tone="secondary" lines={1}>
              {`${formatMoney(overall.spent, { decimals: 'never' })} of ${formatMoney(overall.budget.amount, { decimals: 'never' })}`}
            </Txt>
            <Txt variant="footnote" tone={overall.projected > overall.budget.amount ? 'warning' : 'secondary'} lines={1}>
              {budgetStatus(overall, now)}
            </Txt>
          </Row>
        </Surface>
      )}

      {budgets.length === 0 && (
        <Surface>
          <EmptyState icon="target" title="No budgets yet" message="Start with one monthly limit for all spending, then add limits for the categories you want to watch." action="Create a budget" onAction={() => navigation.navigate('BudgetEdit')} />
        </Surface>
      )}

      {rest.length > 0 && (
        <Stack gap={space.sm}>
          <SectionHeader title="By category" action="Add" onAction={() => navigation.navigate('BudgetEdit')} />
          <Surface padding={0} layout={{ overflow: 'hidden' }}>
            {rest.map((item) => {
              const category = getCategory(item.budget.categoryId)
              const color = theme.hue(category?.hue ?? 'slate')
              return (
                <Pressable key={item.budget.id} onPress={() => navigation.navigate('BudgetEdit', { id: item.budget.id })} pressedScale={0.99} layout={{ padding: space.lg, gap: space.sm }}>
                  <Row>
                    <HueIcon icon={category?.icon ?? 'target'} hue={category?.hue ?? 'slate'} size={34} />
                    <Stack gap={2} layout={{ flex: 1 }}>
                      <Txt variant="bodyMedium" lines={1}>
                        {item.budget.name}
                      </Txt>
                      <Txt variant="caption" tone={item.ratio > 1 ? 'negative' : item.projected > item.budget.amount ? 'warning' : 'tertiary'} lines={1}>
                        {`${item.budget.period === 'weekly' ? 'Weekly' : item.budget.period === 'custom' ? 'Custom dates' : 'Monthly'} · ${budgetStatus(item, now)}`}
                      </Txt>
                    </Stack>
                    <Stack gap={2} layout={{ alignItems: 'flex-end' }}>
                      <Txt variant="callout" tabular lines={1}>
                        {formatMoney(item.spent, { decimals: 'never' })}
                      </Txt>
                      <Txt variant="caption" tone="tertiary" tabular lines={1}>
                        {`of ${formatMoney(item.budget.amount, { decimals: 'never' })}`}
                      </Txt>
                    </Stack>
                  </Row>
                  <ProgressBar ratio={item.ratio} color={budgetColor(item, palette, color)} marker={(now - item.window.start) / (item.window.end - item.window.start)} />
                </Pressable>
              )
            })}
          </Surface>
          <Row gap={6} layout={{ paddingHorizontal: space.xs }}>
            <TickLegend />
            <Txt variant="caption" tone="tertiary" lines={1}>
              The tick marks how far through the period you are.
            </Txt>
          </Row>
        </Stack>
      )}

      {suggestions.length > 0 && (
        <Stack gap={space.sm}>
          <SectionHeader title="Worth a budget" subtitle="Your 3-month average in categories without a limit" />
          <Surface padding={0} layout={{ overflow: 'hidden' }}>
            {suggestions.map(({ category, average }) => (
              <Row key={category.id} layout={{ paddingHorizontal: space.lg, paddingVertical: space.md }}>
                <HueIcon icon={category.icon} hue={category.hue} size={32} />
                <Stack gap={2} layout={{ flex: 1 }}>
                  <Txt variant="bodyMedium" lines={1}>
                    {category.name}
                  </Txt>
                  <Txt variant="caption" tone="tertiary" lines={1}>
                    {`About ${formatMoney(Math.round(average / 10000) * 10000, { decimals: 'never' })} a month`}
                  </Txt>
                </Stack>
                <Button title="Add" size="sm" variant="tonal" icon="plus" onPress={() => navigation.navigate('BudgetEdit', { categoryId: category.id })} />
              </Row>
            ))}
          </Surface>
        </Stack>
      )}

      {budgets.length > 0 && <Button title="New budget" icon="plus" variant="secondary" onPress={() => navigation.navigate('BudgetEdit')} />}
    </DetailScreen>
  )
}

function TickLegend() {
  const palette = usePalette()
  return <View layout={{ width: 2, height: 10 }} style={{ background: palette.textTertiary, opacity: 0.6 }} />
}
