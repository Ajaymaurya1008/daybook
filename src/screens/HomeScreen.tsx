import { useEffect, useMemo, useState } from 'react'
import { View } from 'nitro-ui-renderer'
import { Fab } from '../components/Fab'
import { Screen } from '../components/Screen'
import { TransactionRow } from '../components/TransactionRow'
import { categoryBreakdown, dailySpending, netWorth, spendingSnapshot, totalsFor } from '../data/analytics'
import { useTablesVersion } from '../data/db'
import { advanceRecurringDates, budgetProgress, getAccount, getCategory, listRecurring } from '../data/entities'
import { usePref } from '../data/prefs'
import { clearSampleEverywhere } from '../data/reset'
import { hasSampleData } from '../data/seed'
import { findTransactionsSync, pendingTransactions } from '../data/transactions'
import { addDays, daysInMonth, endOfDay, endOfMonth, greeting, monthName, relativeDayLabel, shortDate, startOfDay, startOfMonth } from '../domain/dates'
import { formatMoney, percent } from '../domain/money'
import { useAppNavigation } from '../navigation/types'
import { haptic } from '../platform/haptics'
import { radius, space, usePalette, useTheme, withAlpha } from '../theme'
import { Amount, Delta } from '../ui/Amount'
import { BarChart, RankBar } from '../ui/charts'
import { ToastHost } from '../ui/Toast'
import { Badge, Button, Divider, EmptyState, HueIcon, Icon, IconButton, Pressable, ProgressBar, Row, SectionHeader, Stack, Surface, Txt, type IconName } from '../ui/primitives'

function useHomeData() {
  const version = useTablesVersion(['transactions', 'accounts', 'budgets', 'recurring', 'categories'])
  const paymentsVersion = useTablesVersion(['transactions'])
  // A bill paid anywhere (SMS, scan, voice, typed) moves it on to its next due date.
  useEffect(() => advanceRecurringDates(), [paymentsVersion])
  return useMemo(() => {
    const now = Date.now()
    const month = { start: startOfMonth(now), end: endOfDay(now) }
    const snapshot = spendingSnapshot(now)
    const totals = totalsFor(month)
    const worth = netWorth()
    const budgets = budgetProgress(now)
    const overall = budgets.find((item) => item.budget.categoryId === null && item.budget.period === 'monthly')
    const daily = dailySpending({ start: startOfMonth(now), end: endOfMonth(now) })
    const categories = categoryBreakdown(month).slice(0, 5)
    const recent = findTransactionsSync({ limit: 6, status: 'confirmed' })
    const pending = pendingTransactions()
    const upcoming = listRecurring(['active']).filter((item) => item.nextDue <= addDays(startOfDay(now), 14)).slice(0, 4)
    return { now, snapshot, totals, worth, budgets, overall, daily, categories, recent, pending, upcoming, sample: hasSampleData() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version])
}

export function HomeScreen() {
  const navigation = useAppNavigation()
  const palette = usePalette()
  const data = useHomeData()
  const name = usePref('displayName')
  const addExpense = () => navigation.navigate('AddTransaction')

  return (
    <Screen
      header={
        <Row justify="space-between" layout={{ minHeight: 44 }}>
          <Stack gap={2} layout={{ flex: 1 }}>
            <Txt variant="subhead" tone="secondary" lines={1}>
              {`${greeting(data.now)}${name.length > 0 ? `, ${name}` : ''}`}
            </Txt>
            <Txt variant="title1" lines={1}>
              Overview
            </Txt>
          </Stack>
          <Row gap={space.sm}>
            <IconButton name="search" onPress={() => navigation.navigate('Transactions')} />
            <IconButton name="bell" badge={data.pending.length > 0} onPress={() => navigation.navigate('Review')} />
          </Row>
        </Row>
      }
      footer={
        <>
          <Fab onPress={addExpense} onLongPress={() => navigation.navigate('Scan')} />
          <ToastHost />
        </>
      }
    >
      {data.sample && <SampleBanner />}
      <HeroCard data={data} />
      <QuickActions />
      {data.pending.length > 0 && <PendingCard count={data.pending.length} total={data.pending.reduce((sum, item) => sum + (item.type === 'expense' ? item.amount : 0), 0)} />}
      <MonthCard data={data} />
      <CategoriesCard data={data} />
      <BudgetsCard data={data} />
      <UpcomingCard data={data} />
      <View>
        <SectionHeader title="Recent" action="See all" onAction={() => navigation.navigate('Transactions')} />
        <Surface padding={0} layout={{ paddingVertical: space.xs, overflow: 'hidden' }}>
          {data.recent.length === 0 ? (
            <EmptyState compact icon="receipt" title="No transactions yet" message="Add your first expense, scan a bill or import a statement to get started." action="Add expense" onAction={addExpense} />
          ) : (
            data.recent.map((transaction) => <TransactionRow key={transaction.id} transaction={transaction} showDate onPress={(item) => navigation.navigate('TransactionDetail', { id: item.id })} />)
          )}
        </Surface>
      </View>
      <Txt variant="caption" tone="tertiary" align="center">
        All data stays on this device.
      </Txt>
    </Screen>
  )
}

type HomeData = ReturnType<typeof useHomeData>

function SampleBanner() {
  const palette = usePalette()
  const [confirming, setConfirming] = useState(false)
  return (
    <Surface tone="accent" padding={space.md} cornerRadius={radius.md}>
      <Row gap={space.md}>
        <Icon name="sparkles" size={18} color={palette.accent} />
        <Txt variant="footnote" layout={{ flex: 1 }}>
          {confirming ? 'Remove all sample transactions, budgets and goals? Your own entries are kept.' : 'You are exploring sample data. Clear it when you are ready to add your own.'}
        </Txt>
        {confirming ? (
          <Row gap={space.xs}>
            <Button title="Keep" size="sm" variant="ghost" onPress={() => setConfirming(false)} />
            <Button
              title="Clear"
              size="sm"
              variant="destructive"
              onPress={() => {
                void clearSampleEverywhere().then(() => haptic.success())
              }}
            />
          </Row>
        ) : (
          <Button title="Clear" size="sm" variant="tonal" onPress={() => setConfirming(true)} />
        )}
      </Row>
    </Surface>
  )
}

function HeroCard({ data }: { data: HomeData }) {
  const palette = usePalette()
  const navigation = useAppNavigation()
  const light = palette.scheme === 'light'
  const onHero = light ? '#FFFFFF' : palette.textPrimary
  const onHeroSecondary = light ? 'rgba(255,255,255,0.72)' : palette.textSecondary
  return (
    <Pressable
      onPress={() => navigation.navigate('Accounts')}
      pressedScale={0.985}
      layout={{ padding: space.xl, gap: space.lg, overflow: 'hidden' }}
      style={{
        background: light
          ? { type: 'linear-gradient', colors: ['#6A55FF', '#4B37E0', '#2E1F9E'], start: { x: 0, y: 0 }, end: { x: 1, y: 1 } }
          : { type: 'linear-gradient', colors: [palette.heroFrom, palette.heroVia, palette.heroTo], start: { x: 0, y: 0 }, end: { x: 1, y: 1 } },
        cornerRadius: radius.xl,
        cornerCurve: 'continuous',
        borderColor: light ? undefined : 'rgba(169,155,255,0.16)',
        boxShadow: light ? [{ offsetX: 0, offsetY: 14, blurRadius: 30, color: 'rgba(75,55,224,0.28)' }] : undefined,
      }}
    >
      <View layout={{ position: 'absolute', right: -60, top: -80, width: 220, height: 220 }} style={{ background: withAlpha(light ? '#FFFFFF' : palette.accent, light ? 0.08 : 0.1), cornerRadius: 110 }} />
      <Row justify="space-between">
        <Txt variant="subhead" color={onHeroSecondary} lines={1}>
          Total balance
        </Txt>
        <Row gap={4}>
          <Txt variant="caption" color={onHeroSecondary} lines={1}>
            {`${data.worth.accounts.length} accounts`}
          </Txt>
          <Icon name="chevron-right" size={14} color={onHeroSecondary} />
        </Row>
      </Row>
      <Amount value={data.worth.total} variant="hero" color={onHero} splitFraction animated />
      <Row gap={space.sm}>
        <HeroStat icon="arrow-down-left" label={`Income · ${monthName(data.now, true)}`} positive value={data.totals.income} light={light} />
        <HeroStat icon="arrow-up-right" label={`Spent · ${monthName(data.now, true)}`} value={data.totals.expense} light={light} />
      </Row>
    </Pressable>
  )
}

function HeroStat({ icon, label, value, light, positive = false }: { icon: IconName; label: string; value: number; light: boolean; positive?: boolean }) {
  const palette = usePalette()
  return (
    <View layout={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.sm, padding: space.md }} style={{ background: light ? 'rgba(255,255,255,0.14)' : 'rgba(255,255,255,0.05)', cornerRadius: radius.md, cornerCurve: 'continuous' }}>
      <View layout={{ width: 30, height: 30, alignItems: 'center', justifyContent: 'center' }} style={{ background: light ? 'rgba(255,255,255,0.18)' : 'rgba(255,255,255,0.07)', cornerRadius: 15 }}>
        <Icon name={icon} size={16} color={light ? '#FFFFFF' : positive ? palette.positive : palette.negative} />
      </View>
      <Stack gap={1} layout={{ flex: 1 }}>
        <Txt variant="caption" color={light ? 'rgba(255,255,255,0.72)' : palette.textSecondary} lines={1}>
          {label}
        </Txt>
        <Amount value={value} variant="headline" color={light ? '#FFFFFF' : palette.textPrimary} animated decimals="never" />
      </Stack>
    </View>
  )
}

function QuickActions() {
  const navigation = useAppNavigation()
  const actions: { icon: IconName; label: string; onPress: () => void }[] = [
    { icon: 'plus', label: 'Expense', onPress: () => navigation.navigate('AddTransaction') },
    { icon: 'arrow-down-left', label: 'Income', onPress: () => navigation.navigate('AddTransaction', { prefill: { type: 'income' } }) },
    { icon: 'scan-line', label: 'Scan bill', onPress: () => navigation.navigate('Scan') },
    { icon: 'mic', label: 'Voice', onPress: () => navigation.navigate('Voice') },
    { icon: 'file-up', label: 'Import', onPress: () => navigation.navigate('ImportData') },
    { icon: 'sparkles', label: 'Ask AI', onPress: () => navigation.navigate('Assistant') },
  ]
  const palette = usePalette()
  return (
    <Stack gap={space.sm}>
      {[actions.slice(0, 3), actions.slice(3)].map((row, index) => (
        <Row key={index} gap={space.sm} align="stretch">
          {row.map((action) => (
            <Pressable key={action.label} onPress={action.onPress} layout={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: space.md, paddingHorizontal: space.md }} style={{ background: palette.surface, cornerRadius: radius.lg, cornerCurve: 'continuous' }}>
              <View layout={{ width: 32, height: 32, alignItems: 'center', justifyContent: 'center' }} style={{ background: palette.accentSoft, cornerRadius: 16 }}>
                <Icon name={action.icon} size={17} color={palette.accent} />
              </View>
              <Txt variant="footnote" lines={1} layout={{ flexShrink: 1 }}>
                {action.label}
              </Txt>
            </Pressable>
          ))}
        </Row>
      ))}
    </Stack>
  )
}

function PendingCard({ count, total }: { count: number; total: number }) {
  const palette = usePalette()
  const navigation = useAppNavigation()
  return (
    <Surface onPress={() => navigation.navigate('Review')} padding={space.lg} style={{ borderColor: withAlpha(palette.warning, 0.35) }} layout={{ borderWidth: 1 }}>
      <Row gap={space.md}>
        <View layout={{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }} style={{ background: palette.warningSoft, cornerRadius: 13 }}>
          <Icon name="list-checks" size={20} color={palette.warning} />
        </View>
        <Stack gap={2} layout={{ flex: 1 }}>
          <Txt variant="headline" lines={1}>{`${count} detected ${count === 1 ? 'payment' : 'payments'} to review`}</Txt>
          <Txt variant="footnote" tone="secondary" lines={1}>
            {`${formatMoney(total, { decimals: 'never' })} in expenses · confirm or discard`}
          </Txt>
        </Stack>
        <Icon name="chevron-right" size={18} color={palette.textTertiary} />
      </Row>
    </Surface>
  )
}

function MonthCard({ data }: { data: HomeData }) {
  const palette = usePalette()
  const navigation = useAppNavigation()
  const [selectedDay, setSelectedDay] = useState<number | undefined>(undefined)
  const { snapshot, totals, overall, daily, now } = data
  const today = new Date(now).getDate()
  const elapsedDays = Math.max(1, today)
  const average = Math.round(snapshot.month / elapsedDays)
  const selected = selectedDay === undefined ? undefined : daily.find((point) => point.day === selectedDay)
  const remaining = overall === undefined ? undefined : overall.remaining
  const daysLeft = daysInMonth(now) - today + 1
  const amounts = new Map(daily.map((point) => [new Date(point.day).getDate(), point.amount]))
  const monthStart = startOfMonth(now)
  const monthBars = Array.from({ length: daysInMonth(now) }, (_, index) => {
    const day = index + 1
    const date = addDays(monthStart, index)
    return { key: date, label: String(day), spokenLabel: shortDate(date), value: amounts.get(day) ?? 0, placeholder: day > today }
  })
  const sortedAmounts = [...amounts.values()].sort((a, b) => b - a)
  // Scale to the second-largest day (or 2.5× the average) so a single rent payment doesn't flatten the rest.
  const scaleMax = Math.max(1, Math.min(sortedAmounts[0] ?? 1, Math.max((sortedAmounts[1] ?? 0) * 1.25, average * 2.5)))
  return (
    <View>
      <SectionHeader title="This month" action="Insights" onAction={() => navigation.navigate('Insights')} />
      <Surface padding={space.lg} layout={{ gap: space.lg }}>
        <Row align="flex-start" justify="space-between">
          <Stack gap={4}>
            <Txt variant="caption" tone="secondary" lines={1}>
              {selected === undefined ? 'Spent so far' : relativeDayLabel(selected.day, now)}
            </Txt>
            <Amount value={selected === undefined ? snapshot.month : selected.amount} variant="display" splitFraction animated />
            {selected === undefined ? (
              <Delta current={snapshot.month} previous={snapshot.lastMonthToDate} suffix="vs same day last month" />
            ) : (
              <Pressable onPress={() => setSelectedDay(undefined)} pressedScale={0.97}>
                <Txt variant="caption" tone="accent">
                  Back to month total
                </Txt>
              </Pressable>
            )}
          </Stack>
        </Row>
        <BarChart
          data={monthBars}
          height={120}
          average={average}
          maxValue={scaleMax}
          labelEvery={7}
          selectedKey={selectedDay}
          onSelect={(datum) => setSelectedDay(datum?.key as number | undefined)}
          accessibilityLabel="Spending per day this month"
        />
        <Divider />
        <Row align="stretch" gap={0}>
          <MiniStat label="Today" value={snapshot.today} />
          <MiniStat label="This week" value={snapshot.week} />
          <MiniStat label="Daily avg" value={average} />
        </Row>
        <Row align="stretch" gap={space.sm}>
          <Surface tone="sunken" padding={space.md} cornerRadius={radius.md} layout={{ flex: 1, gap: 4, borderWidth: 0 }}>
            <Txt variant="caption" tone="secondary" lines={1}>
              {remaining === undefined ? 'Net this month' : 'Left in budget'}
            </Txt>
            <Amount value={remaining ?? totals.net} variant="headline" decimals="never" color={(remaining ?? totals.net) < 0 ? palette.negative : palette.textPrimary} />
            <Txt variant="caption" tone="tertiary" lines={1}>
              {remaining === undefined ? 'Income minus spending' : remaining >= 0 ? `${formatMoney(Math.round(remaining / daysLeft), { decimals: 'never' })}/day for ${daysLeft} days` : 'Over budget'}
            </Txt>
          </Surface>
          <Surface tone="sunken" padding={space.md} cornerRadius={radius.md} layout={{ flex: 1, gap: 4, borderWidth: 0 }}>
            <Txt variant="caption" tone="secondary" lines={1}>
              Savings rate
            </Txt>
            <Txt variant="headline" tabular color={totals.savingsRate === undefined ? palette.textPrimary : totals.savingsRate >= 0.2 ? palette.positive : totals.savingsRate < 0 ? palette.negative : palette.textPrimary} lines={1}>
              {totals.savingsRate === undefined ? '—' : percent(totals.savingsRate)}
            </Txt>
            <Txt variant="caption" tone="tertiary" lines={1}>
              {totals.savingsRate === undefined ? 'No income logged yet' : `of ${formatMoney(totals.income, { decimals: 'never' })} income`}
            </Txt>
          </Surface>
        </Row>
      </Surface>
    </View>
  )
}

function MiniStat({ label, value }: { label: string; value: number }) {
  return (
    <Stack gap={3} layout={{ flex: 1 }}>
      <Txt variant="caption" tone="secondary" lines={1}>
        {label}
      </Txt>
      <Amount value={value} variant="headline" decimals="never" animated />
    </Stack>
  )
}

function CategoriesCard({ data }: { data: HomeData }) {
  const theme = useTheme()
  const navigation = useAppNavigation()
  if (data.categories.length === 0) return null
  const top = data.categories[0]!.amount
  return (
    <View>
      <SectionHeader title="Where it went" action="Breakdown" onAction={() => navigation.navigate('Insights')} />
      <Surface padding={space.xs}>
        {data.categories.map((item) => {
          const category = getCategory(item.categoryId)
          const color = theme.hue(category?.hue ?? 'slate')
          return (
            <Pressable
              key={item.categoryId}
              onPress={() => navigation.navigate('CategoryDetail', { categoryId: item.categoryId, range: { start: startOfMonth(data.now), end: endOfDay(data.now) }, title: category?.name })}
              pressedScale={0.98}
              layout={{ flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md }}
            >
              <HueIcon icon={category?.icon ?? 'circle-dashed'} hue={category?.hue ?? 'slate'} size={38} />
              <Stack gap={2} layout={{ flex: 1 }}>
                <Row justify="space-between">
                  <Txt variant="bodyMedium" lines={1} layout={{ flex: 1 }}>
                    {category?.name ?? 'Other'}
                  </Txt>
                  <Amount value={item.amount} variant="bodyMedium" decimals="never" />
                </Row>
                <Row justify="space-between">
                  <Txt variant="caption" tone="tertiary" lines={1}>{`${item.count} ${item.count === 1 ? 'payment' : 'payments'}`}</Txt>
                  <Txt variant="caption" tone="secondary" tabular lines={1}>
                    {percent(item.share)}
                  </Txt>
                </Row>
                <RankBar ratio={item.amount / top} color={color} />
              </Stack>
            </Pressable>
          )
        })}
      </Surface>
    </View>
  )
}

function BudgetsCard({ data }: { data: HomeData }) {
  const palette = usePalette()
  const navigation = useAppNavigation()
  const items = [...data.budgets].sort((a, b) => b.ratio - a.ratio).slice(0, 3)
  return (
    <View>
      <SectionHeader title="Budgets" action={items.length > 0 ? 'Manage' : undefined} onAction={() => navigation.navigate('Budgets')} />
      {items.length === 0 ? (
        <Surface>
          <EmptyState compact icon="target" title="No budgets yet" message="Set a monthly limit for everything or for a single category, and Daybook will warn you before you cross it." action="Create budget" onAction={() => navigation.navigate('BudgetEdit')} />
        </Surface>
      ) : (
        <Surface padding={space.lg} layout={{ gap: space.lg }} onPress={() => navigation.navigate('Budgets')}>
          {items.map((item) => {
            const category = getCategory(item.budget.categoryId)
            const over = item.ratio >= 1
            const warn = item.ratio >= item.budget.alertAt
            const color = over ? palette.negative : warn ? palette.warning : palette.positive
            const elapsed = (Math.min(data.now, item.window.end) - item.window.start) / Math.max(1, item.window.end - item.window.start)
            return (
              <Stack key={item.budget.id} gap={space.sm}>
                <Row justify="space-between">
                  <Row gap={space.sm} layout={{ flex: 1 }}>
                    <Txt variant="bodyMedium" lines={1}>
                      {item.budget.name}
                    </Txt>
                    {over ? <Badge label="Over" tone="negative" /> : warn ? <Badge label={percent(item.ratio)} tone="warning" /> : null}
                  </Row>
                  <Txt variant="footnote" tone="secondary" tabular lines={1}>
                    {`${formatMoney(item.spent, { decimals: 'never' })} / ${formatMoney(item.budget.amount, { decimals: 'never' })}`}
                  </Txt>
                </Row>
                <ProgressBar ratio={item.ratio} color={color} marker={elapsed} />
                <Txt variant="caption" tone="tertiary" lines={1}>
                  {over
                    ? `${formatMoney(-item.remaining, { decimals: 'never' })} over ${category === undefined ? 'your limit' : `on ${category.name.toLowerCase()}`}`
                    : item.projected > item.budget.amount
                      ? `On pace for ${formatMoney(item.projected, { decimals: 'never' })} · slow down a little`
                      : `${formatMoney(item.remaining, { decimals: 'never' })} left · on track`}
                </Txt>
              </Stack>
            )
          })}
        </Surface>
      )}
    </View>
  )
}

function UpcomingCard({ data }: { data: HomeData }) {
  const navigation = useAppNavigation()
  if (data.upcoming.length === 0) return null
  return (
    <View>
      <SectionHeader title="Upcoming bills" subtitle="Next 14 days" action="All" onAction={() => navigation.navigate('Recurring')} />
      <Surface padding={space.xs}>
        {data.upcoming.map((item) => {
          const category = getCategory(item.categoryId)
          const account = getAccount(item.accountId)
          const days = Math.round((startOfDay(item.nextDue) - startOfDay(data.now)) / 86400000)
          return (
            <Pressable key={item.id} onPress={() => navigation.navigate('RecurringEdit', { id: item.id })} pressedScale={0.99} layout={{ flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md }}>
              <HueIcon icon={category?.icon ?? 'repeat'} hue={category?.hue ?? 'slate'} size={38} />
              <Stack gap={2} layout={{ flex: 1 }}>
                <Txt variant="bodyMedium" lines={1}>
                  {item.name}
                </Txt>
                <Txt variant="caption" tone="secondary" lines={1}>
                  {`${days < 0 ? 'Overdue' : days === 0 ? 'Due today' : days === 1 ? 'Due tomorrow' : `In ${days} days`}${account === undefined ? '' : ` · ${account.name}`}`}
                </Txt>
              </Stack>
              <Amount value={item.amount} variant="bodyMedium" />
            </Pressable>
          )
        })}
      </Surface>
    </View>
  )
}
