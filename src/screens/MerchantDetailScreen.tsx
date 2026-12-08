import { useEffect, useMemo, useState } from 'react'
import { DetailScreen } from '../components/Screen'
import { CategoryPicker } from '../components/CategoryPicker'
import { TransactionRow } from '../components/TransactionRow'
import { useTablesVersion } from '../data/db'
import { getCategory } from '../data/entities'
import { bulkUpdate, findTransactionsSync, forgetCategoryRule, learnCategory, listCategoryRules, splitCounts } from '../data/transactions'
import { addMonths, daysBetween, monthName, shortDate, startOfMonth } from '../domain/dates'
import { formatMoney } from '../domain/money'
import { useAppNavigation, useParams } from '../navigation/types'
import { haptic } from '../platform/haptics'
import { space, usePalette, useTheme } from '../theme'
import { Amount } from '../ui/Amount'
import { BarChart } from '../ui/charts'
import { Button, HueIcon, ListRow, Row, SectionHeader, Stack, Surface, Txt } from '../ui/primitives'
import { Sheet } from '../ui/Sheet'
import { showToast, ToastHost } from '../ui/Toast'
import { activityFilter } from '../state/activity'
import { View } from 'nitro-ui-renderer'
import { Stat } from './CategoryDetailScreen'

export function MerchantDetailScreen() {
  const { merchantKey, merchant } = useParams('MerchantDetail')
  const navigation = useAppNavigation()
  const theme = useTheme()
  const palette = usePalette()
  const version = useTablesVersion(['transactions', 'rules', 'categories'])
  const [picking, setPicking] = useState(false)

  useEffect(() => {
    navigation.setOptions({ title: merchant })
  }, [merchant, navigation])

  const data = useMemo(() => {
    const all = findTransactionsSync({ merchantKey, sort: 'newest' })
    const confirmed = all.filter((item) => item.status === 'confirmed')
    const spent = confirmed.filter((item) => item.type === 'expense')
    const received = confirmed.filter((item) => item.type === 'income')
    const now = Date.now()
    const months = Array.from({ length: 6 }, (_, index) => addMonths(startOfMonth(now), index - 5))
    const monthly = months.map((month, index) => {
      const end = months[index + 1] ?? now + 1
      return { month, amount: spent.filter((item) => item.occurredAt >= month && item.occurredAt < end).reduce((sum, item) => sum + item.amount, 0) }
    })
    const rule = listCategoryRules().find((item) => item.merchantKey === merchantKey)
    const categoryCounts = new Map<string, number>()
    for (const item of all) if (item.categoryId !== null) categoryCounts.set(item.categoryId, (categoryCounts.get(item.categoryId) ?? 0) + 1)
    const usualCategory = [...categoryCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null
    const first = all[all.length - 1]
    const last = all[0]
    const spanDays = first !== undefined && last !== undefined ? Math.max(1, daysBetween(first.occurredAt, last.occurredAt)) : 0
    return {
      all,
      spentTotal: spent.reduce((sum, item) => sum + item.amount, 0),
      receivedTotal: received.reduce((sum, item) => sum + item.amount, 0),
      spentCount: spent.length,
      monthly,
      rule,
      usualCategory,
      first,
      last,
      everyDays: spent.length > 1 ? Math.round(spanDays / (spent.length - 1)) : undefined,
      splits: splitCounts(),
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [merchantKey, version])

  const categoryId = data.rule?.categoryId ?? data.usualCategory
  const category = getCategory(categoryId)
  const monthlyAverage = data.monthly.reduce((sum, point) => sum + point.amount, 0) / data.monthly.length

  return (
    <View layout={{ flex: 1 }}>
    <DetailScreen>
      <Stack gap={space.md} layout={{ alignItems: 'center' }}>
        <HueIcon icon={category?.icon ?? 'shopping-bag'} hue={category?.hue ?? 'slate'} size={60} />
        <Txt variant="title2" align="center" lines={2}>
          {merchant}
        </Txt>
        <Stack gap={2} layout={{ alignItems: 'center' }}>
          <Amount value={data.receivedTotal > data.spentTotal ? data.receivedTotal : data.spentTotal} variant="display" splitFraction animated />
          <Txt variant="footnote" tone="secondary" lines={1}>
            {data.first === undefined ? 'No transactions' : `${data.receivedTotal > data.spentTotal ? 'Received' : 'Spent'} since ${shortDate(data.first.occurredAt)}`}
          </Txt>
        </Stack>
      </Stack>

      <Row gap={space.sm}>
        <Stat label="Payments" value={String(data.spentCount)} />
        <Stat label="Average" value={data.spentCount > 0 ? formatMoney(Math.round(data.spentTotal / data.spentCount), { decimals: 'never' }) : '—'} />
        <Stat label="Usually every" value={data.everyDays === undefined ? '—' : `${data.everyDays} ${data.everyDays === 1 ? 'day' : 'days'}`} />
      </Row>

      {data.spentTotal > 0 && (
        <Surface padding={space.lg} layout={{ gap: space.md }}>
          <Row justify="space-between">
            <Txt variant="headline" lines={1}>
              Monthly spend
            </Txt>
            <Txt variant="footnote" tone="secondary" lines={1}>
              {`Avg ${formatMoney(Math.round(monthlyAverage), { decimals: 'never' })}`}
            </Txt>
          </Row>
          <BarChart data={data.monthly.map((point) => ({ key: point.month, label: monthName(point.month, true), value: point.amount }))} color={theme.hue(category?.hue ?? 'slate')} average={monthlyAverage} showValues height={150} />
        </Surface>
      )}

      <Stack gap={space.sm}>
        <SectionHeader title="Categorization" />
        <Surface padding={0} layout={{ overflow: 'hidden' }}>
          <ListRow icon={category?.icon ?? 'tag'} iconHue={category?.hue} title="Category" value={category?.name ?? 'None'} subtitle={data.rule !== undefined ? `Learned rule · applied ${data.rule.hits} ${data.rule.hits === 1 ? 'time' : 'times'}` : 'Based on past transactions'} onPress={() => setPicking(true)} chevron />
          {data.rule !== undefined && (
            <ListRow
              icon="rotate-ccw"
              title="Forget this rule"
              destructive
              onPress={() => {
                forgetCategoryRule(merchantKey)
                showToast({ message: 'Rule removed. Suggestions fall back to keywords.', icon: 'rotate-ccw' })
              }}
            />
          )}
        </Surface>
      </Stack>

      <Stack gap={space.sm}>
        <SectionHeader title="History" subtitle={data.last !== undefined ? `Last on ${shortDate(data.last.occurredAt)}` : undefined} />
        <Surface padding={0} layout={{ overflow: 'hidden', paddingVertical: space.xs }}>
          {data.all.slice(0, 80).map((transaction) => (
            <TransactionRow key={transaction.id} transaction={transaction} showDate splitCount={data.splits.get(transaction.id) ?? 0} onPress={(item) => navigation.navigate('TransactionDetail', { id: item.id })} />
          ))}
        </Surface>
      </Stack>

      <Button
        title="Open in Activity"
        variant="ghost"
        icon="list"
        onPress={() => {
          activityFilter.set({ sort: 'newest', merchantKey })
          navigation.navigate('Tabs', { screen: 'Transactions' })
        }}
      />
    </DetailScreen>
      <Sheet visible={picking} title={`Categorize ${merchant}`} onClose={() => setPicking(false)} height={600}>
        <Stack gap={space.md}>
          <Txt variant="footnote" tone="secondary">
            Future transactions from this merchant will use the category you pick. You can also recategorize past ones.
          </Txt>
          <CategoryPicker
            kind={data.all[0]?.type === 'income' ? 'income' : 'expense'}
            value={categoryId}
            onChange={(id) => {
              learnCategory(merchant, id)
              setPicking(false)
              haptic.success()
              const past = data.all.filter((item) => item.categoryId !== id && item.type !== 'transfer' && (data.splits.get(item.id) ?? 0) === 0)
              showToast({
                message: `${merchant} → ${getCategory(id)?.name ?? ''}`,
                icon: 'tag',
                action:
                  past.length > 0
                    ? {
                        label: `Apply to ${past.length} past`,
                        onPress: () => {
                          bulkUpdate(
                            past.map((item) => item.id),
                            { categoryId: id },
                          )
                          showToast({ message: `Updated ${past.length} transactions`, icon: 'circle-check', tone: 'positive' })
                        },
                      }
                    : undefined,
              })
            }}
          />
        </Stack>
      </Sheet>
      <ToastHost bottomOffset={24} />
    </View>
  )
}
