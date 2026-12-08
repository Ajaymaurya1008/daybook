import { useEffect, useMemo, useState } from 'react'
import { View } from 'nitro-ui-renderer'
import { DetailScreen } from '../components/Screen'
import { useTablesVersion } from '../data/db'
import { advanceRecurringDates, getCategory, listRecurring, setRecurringStatus } from '../data/entities'
import { refreshRecurringSuggestions, suggestionReason } from '../data/recurring'
import { merchantKey } from '../domain/categorize'
import { daysBetween, relativeDayLabel, shortDate, startOfDay } from '../domain/dates'
import { formatMoney } from '../domain/money'
import { cadenceLabels, monthlyEquivalent, type RecurringPayment } from '../domain/types'
import { useAppNavigation } from '../navigation/types'
import { haptic } from '../platform/haptics'
import { space, usePalette, withAlpha } from '../theme'
import { Amount } from '../ui/Amount'
import { Badge, Button, EmptyState, HueIcon, Pressable, Row, SectionHeader, Segmented, Stack, Surface, Txt } from '../ui/primitives'
import { showToast, ToastHost } from '../ui/Toast'

export function dueLabel(due: number, now = Date.now()): string {
  const days = daysBetween(startOfDay(now), startOfDay(due))
  if (days < 0) return 'Overdue'
  if (days === 0) return 'Due today'
  if (days === 1) return 'Due tomorrow'
  if (days < 7) return `In ${days} days`
  return shortDate(due)
}

export function RecurringScreen() {
  const navigation = useAppNavigation()
  const palette = usePalette()
  const version = useTablesVersion(['recurring', 'transactions'])
  const [filter, setFilter] = useState<'all' | 'subscriptions' | 'bills'>('all')
  const [scanned, setScanned] = useState<number | undefined>(undefined)

  useEffect(() => {
    advanceRecurringDates()
    setScanned(refreshRecurringSuggestions())
  }, [])

  const data = useMemo(() => {
    const items = listRecurring(['active', 'paused', 'suggested'])
    return {
      suggested: items.filter((item) => item.status === 'suggested'),
      active: items.filter((item) => item.status === 'active'),
      paused: items.filter((item) => item.status === 'paused'),
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version])
  const matches = (item: RecurringPayment) => filter === 'all' || (filter === 'subscriptions' ? item.isSubscription : !item.isSubscription)
  const active = data.active.filter(matches)
  const monthly = data.active.reduce((sum, item) => sum + monthlyEquivalent(item.amount, item.cadence), 0)
  const subscriptions = data.active.filter((item) => item.isSubscription)
  const subscriptionMonthly = subscriptions.reduce((sum, item) => sum + monthlyEquivalent(item.amount, item.cadence), 0)
  const dueSoon = data.active.filter((item) => daysBetween(Date.now(), item.nextDue) <= 7)

  return (
    <View layout={{ flex: 1 }}>
      <DetailScreen>
        <Surface tone="raised" padding={space.xl} layout={{ gap: space.md }}>
          <Txt variant="subhead" tone="secondary" lines={1}>
            Committed each month
          </Txt>
          <Amount value={monthly} variant="display" decimals="never" animated />
          <Row gap={space.lg}>
            <Stack gap={2}>
              <Txt variant="caption" tone="secondary" lines={1}>
                Subscriptions
              </Txt>
              <Txt variant="callout" tabular lines={1}>
                {`${formatMoney(subscriptionMonthly, { decimals: 'never' })} · ${subscriptions.length}`}
              </Txt>
            </Stack>
            <Stack gap={2}>
              <Txt variant="caption" tone="secondary" lines={1}>
                Due in 7 days
              </Txt>
              <Txt variant="callout" tabular lines={1}>
                {`${formatMoney(dueSoon.reduce((sum, item) => sum + item.amount, 0), { decimals: 'never' })} · ${dueSoon.length}`}
              </Txt>
            </Stack>
            <Stack gap={2}>
              <Txt variant="caption" tone="secondary" lines={1}>
                Per year
              </Txt>
              <Txt variant="callout" tabular lines={1}>
                {formatMoney(monthly * 12, { decimals: 'never' })}
              </Txt>
            </Stack>
          </Row>
        </Surface>

        {data.suggested.length > 0 && (
          <Stack gap={space.sm}>
            <SectionHeader title="Found in your history" subtitle="Confirm the ones that are real commitments" />
            {data.suggested.map((item) => (
              <Surface key={item.id} padding={space.lg} layout={{ gap: space.md }} style={{ borderColor: withAlpha(palette.accent, 0.3) }}>
                <Row>
                  <HueIcon icon={getCategory(item.categoryId)?.icon ?? 'repeat'} hue={getCategory(item.categoryId)?.hue ?? 'slate'} size={40} />
                  <Stack gap={2} layout={{ flex: 1 }}>
                    <Txt variant="bodyMedium" lines={1}>
                      {item.name}
                    </Txt>
                    <Txt variant="caption" tone="secondary" lines={2}>
                      {suggestionReason(merchantKey(item.merchant.length > 0 ? item.merchant : item.name)) ?? `${cadenceLabels[item.cadence]} pattern in past payments`}
                    </Txt>
                  </Stack>
                  <Stack gap={2} layout={{ alignItems: 'flex-end' }}>
                    <Amount value={item.amount} variant="callout" decimals="never" />
                    <Txt variant="caption" tone="tertiary" lines={1}>
                      {cadenceLabels[item.cadence]}
                    </Txt>
                  </Stack>
                </Row>
                <Row gap={space.sm}>
                  <Button
                    title="Track it"
                    icon="check"
                    size="sm"
                    fill
                    onPress={() => {
                      setRecurringStatus(item.id, 'active')
                      haptic.success()
                      showToast({ message: `Tracking ${item.name}`, icon: 'repeat', tone: 'positive' })
                    }}
                  />
                  <Button title="Edit" size="sm" variant="secondary" onPress={() => navigation.navigate('RecurringEdit', { id: item.id })} />
                  <Button
                    title="Not recurring"
                    size="sm"
                    variant="ghost"
                    onPress={() => {
                      setRecurringStatus(item.id, 'dismissed')
                      showToast({ message: 'Dismissed. It will not be suggested again.', icon: 'x' })
                    }}
                  />
                </Row>
              </Surface>
            ))}
          </Stack>
        )}

        <Stack gap={space.sm}>
          <SectionHeader title="Upcoming" action="Add" onAction={() => navigation.navigate('RecurringEdit')} />
          <Segmented
            value={filter}
            onChange={setFilter}
            options={[
              { value: 'all', label: 'All' },
              { value: 'bills', label: 'Bills & EMIs' },
              { value: 'subscriptions', label: 'Subscriptions' },
            ]}
          />
          {active.length === 0 ? (
            <Surface>
              <EmptyState compact icon="repeat" title="Nothing here yet" message="Add rent, EMIs, SIPs and subscriptions to see what is coming up." action="Add recurring payment" onAction={() => navigation.navigate('RecurringEdit')} />
            </Surface>
          ) : (
            <Surface padding={0} layout={{ overflow: 'hidden' }}>
              {active.map((item) => (
                <RecurringRow key={item.id} item={item} onPress={() => navigation.navigate('RecurringEdit', { id: item.id })} />
              ))}
            </Surface>
          )}
        </Stack>

        {data.paused.length > 0 && (
          <Stack gap={space.sm}>
            <SectionHeader title="Paused" />
            <Surface padding={0} layout={{ overflow: 'hidden' }} style={{ opacity: 0.75 }}>
              {data.paused.map((item) => (
                <RecurringRow key={item.id} item={item} onPress={() => navigation.navigate('RecurringEdit', { id: item.id })} />
              ))}
            </Surface>
          </Stack>
        )}

        {scanned !== undefined && (
          <Txt variant="caption" tone="tertiary" align="center">
            {scanned > 0 ? `Found ${scanned} new ${scanned === 1 ? 'pattern' : 'patterns'} in your transactions.` : 'Daybook checks your history for steady payments each time you open this screen.'}
          </Txt>
        )}
      </DetailScreen>
      <ToastHost bottomOffset={24} />
    </View>
  )
}

function RecurringRow({ item, onPress }: { item: RecurringPayment; onPress: () => void }) {
  const category = getCategory(item.categoryId)
  const days = daysBetween(startOfDay(Date.now()), startOfDay(item.nextDue))
  return (
    <Pressable onPress={onPress} pressedScale={0.99} layout={{ flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.md }}>
      <HueIcon icon={category?.icon ?? 'repeat'} hue={category?.hue ?? 'slate'} size={40} />
      <Stack gap={3} layout={{ flex: 1 }}>
        <Row gap={6}>
          <Txt variant="bodyMedium" lines={1} layout={{ flexShrink: 1 }}>
            {item.name}
          </Txt>
          {item.isSubscription && <Badge label="Sub" tone="info" />}
        </Row>
        <Txt variant="caption" tone="tertiary" lines={1}>
          {`${cadenceLabels[item.cadence]} · ${item.status === 'paused' ? 'Paused' : relativeDayLabel(item.nextDue)}`}
        </Txt>
      </Stack>
      <Stack gap={3} layout={{ alignItems: 'flex-end' }}>
        <Amount value={item.amount} variant="callout" decimals="never" />
        {item.status === 'active' && (
          <Txt variant="caption" tone={days <= 1 ? 'warning' : 'secondary'} lines={1}>
            {dueLabel(item.nextDue)}
          </Txt>
        )}
      </Stack>
    </Pressable>
  )
}
