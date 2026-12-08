import { useMemo, useState } from 'react'
import { ScrollView, ScrollViewContent, TextInput, View, useSafeAreaInsets } from 'nitro-ui-renderer'
import { DateRangeSheet } from '../components/DateRangeSheet'
import { ModalHeader } from '../components/ModalHeader'
import { listAccounts, listCategories } from '../data/entities'
import { summarize, type TransactionFilter } from '../data/transactions'
import { resolveRange, shortDate, type RangePreset } from '../domain/dates'
import { formatMoney, parseAmount } from '../domain/money'
import { paymentMethodIcons, paymentMethodLabels, type PaymentMethod, type TransactionType } from '../domain/types'
import { useAppNavigation, useParams } from '../navigation/types'
import { haptic } from '../platform/haptics'
import { activityFilter, countActiveFilters } from '../state/activity'
import { radius, space, usePalette, useTheme } from '../theme'
import { Button, Chip, Row, Segmented, Stack, Switch, Txt } from '../ui/primitives'

const datePresets: { value: RangePreset | 'any'; label: string }[] = [
  { value: 'any', label: 'Any time' },
  { value: 'last7', label: 'Last 7 days' },
  { value: 'last30', label: 'Last 30 days' },
  { value: 'thisMonth', label: 'This month' },
  { value: 'lastMonth', label: 'Last month' },
  { value: 'last3Months', label: '3 months' },
  { value: 'last6Months', label: '6 months' },
  { value: 'thisYear', label: 'This year' },
]

const methods: PaymentMethod[] = ['upi', 'credit_card', 'debit_card', 'bank_transfer', 'cash', 'wallet', 'other']

function toggle<T>(list: readonly T[] | undefined, value: T): T[] | undefined {
  const current = list ?? []
  const next = current.includes(value) ? current.filter((item) => item !== value) : [...current, value]
  return next.length === 0 ? undefined : next
}

function presetFor(filter: TransactionFilter): RangePreset | 'any' {
  if (filter.from === undefined) return 'any'
  const match = datePresets.find((preset) => {
    if (preset.value === 'any') return false
    const range = resolveRange(preset.value)
    return range.start === filter.from && (filter.to === undefined || range.end === filter.to)
  })
  return match?.value ?? 'custom'
}

function rupees(paise: number | undefined): string {
  return paise === undefined ? '' : String(paise / 100)
}

export function FiltersScreen() {
  const navigation = useAppNavigation()
  const params = useParams('Filters')
  const theme = useTheme()
  const palette = usePalette()
  const insets = useSafeAreaInsets()
  const [filter, setFilter] = useState<TransactionFilter>(() => ({ ...params.filter }))
  const [revision, setRevision] = useState(0)
  const [picking, setPicking] = useState(false)
  const accounts = useMemo(() => listAccounts(), [])
  const categories = useMemo(() => listCategories(), [])
  const count = useMemo(() => summarize({ ...filter, limit: undefined }).count, [filter])
  const preset = presetFor(filter)
  const visibleCategories = categories.filter((category) => (filter.types === undefined || filter.types.length === 0 ? true : filter.types.includes(category.kind)))

  const update = (change: Partial<TransactionFilter>) => setFilter((current) => ({ ...current, ...change }))

  return (
    <View layout={{ flex: 1 }} style={{ background: palette.canvas }}>
      <ModalHeader
        title="Filters"
        onClose={() => navigation.goBack()}
        trailing={
          countActiveFilters(filter) > 0 ? (
            <Button
              title="Reset"
              variant="ghost"
              size="sm"
              onPress={() => {
                setFilter({ sort: filter.sort, search: filter.search })
                setRevision((value) => value + 1)
                haptic.selection()
              }}
            />
          ) : undefined
        }
      />
      <ScrollView showsVerticalScrollIndicator={false}>
        <ScrollViewContent layout={{ paddingHorizontal: space.lg, paddingBottom: 120 + insets.bottom, gap: space.xl }}>
          <Section title="Type">
            <Wrap>
              {(['expense', 'income', 'transfer'] as TransactionType[]).map((type) => (
                <Chip key={type} label={type === 'expense' ? 'Expenses' : type === 'income' ? 'Income' : 'Transfers'} selected={filter.types?.includes(type) === true} onPress={() => update({ types: toggle(filter.types, type) })} />
              ))}
            </Wrap>
          </Section>

          <Section title="Date">
            <Wrap>
              {datePresets.map((option) => (
                <Chip
                  key={option.value}
                  size="sm"
                  label={option.label}
                  selected={preset === option.value}
                  onPress={() => {
                    if (option.value === 'any') update({ from: undefined, to: undefined })
                    else {
                      const range = resolveRange(option.value)
                      update({ from: range.start, to: range.end })
                    }
                  }}
                />
              ))}
              <Chip
                size="sm"
                icon="calendar"
                label={preset === 'custom' && filter.from !== undefined ? `${shortDate(filter.from)} – ${shortDate(filter.to ?? Date.now())}` : 'Custom…'}
                selected={preset === 'custom'}
                onPress={() => setPicking(true)}
              />
            </Wrap>
          </Section>

          <Section title="Status">
            <Segmented
              value={filter.status ?? 'any'}
              onChange={(value) => update({ status: value === 'any' ? undefined : value })}
              options={[
                { value: 'any', label: 'All' },
                { value: 'confirmed', label: 'Confirmed' },
                { value: 'pending', label: 'Needs review' },
              ]}
            />
          </Section>

          <Section title={`Categories${filter.categoryIds !== undefined ? ` · ${filter.categoryIds.length}` : ''}`}>
            <Wrap>
              {visibleCategories.map((category) => (
                <Chip key={category.id} size="sm" icon={category.icon} color={theme.hue(category.hue)} label={category.name} selected={filter.categoryIds?.includes(category.id) === true} onPress={() => update({ categoryIds: toggle(filter.categoryIds, category.id) })} />
              ))}
            </Wrap>
          </Section>

          <Section title="Accounts">
            <Wrap>
              {accounts.map((account) => (
                <Chip key={account.id} size="sm" label={account.name} selected={filter.accountIds?.includes(account.id) === true} onPress={() => update({ accountIds: toggle(filter.accountIds, account.id) })} />
              ))}
            </Wrap>
          </Section>

          <Section title="Payment method">
            <Wrap>
              {methods.map((method) => (
                <Chip key={method} size="sm" icon={paymentMethodIcons[method]} label={paymentMethodLabels[method]} selected={filter.paymentMethods?.includes(method) === true} onPress={() => update({ paymentMethods: toggle(filter.paymentMethods, method) })} />
              ))}
            </Wrap>
          </Section>

          <Section title="Amount (₹)">
            <Row gap={space.sm}>
              <TextInput key={`min-${revision}`} defaultValue={rupees(filter.minAmount)} placeholder="Min" onTextChanged={(change) => update({ minAmount: parseAmount(change.text) })} layout={{ flex: 1, height: 46, paddingHorizontal: space.md }} style={{ background: palette.surface, cornerRadius: radius.md }} />
              <Txt tone="tertiary">to</Txt>
              <TextInput key={`max-${revision}`} defaultValue={rupees(filter.maxAmount)} placeholder="Max" onTextChanged={(change) => update({ maxAmount: parseAmount(change.text) })} layout={{ flex: 1, height: 46, paddingHorizontal: space.md }} style={{ background: palette.surface, cornerRadius: radius.md }} />
            </Row>
          </Section>

          <Row layout={{ padding: space.md }} style={{ background: palette.surface, cornerRadius: radius.md }}>
            <Stack gap={2} layout={{ flex: 1 }}>
              <Txt variant="bodyMedium" lines={1}>
                Reimbursable only
              </Txt>
              <Txt variant="caption" tone="secondary" lines={1}>
                Money you expect to get back
              </Txt>
            </Stack>
            <Switch value={filter.reimbursableOnly === true} onChange={(value) => update({ reimbursableOnly: value ? true : undefined })} />
          </Row>
        </ScrollViewContent>
      </ScrollView>
      <View layout={{ position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: space.lg, paddingTop: space.md, paddingBottom: insets.bottom + space.md }} style={{ background: palette.canvas }}>
        <Button
          size="lg"
          title={count === 0 ? 'No matching transactions' : `Show ${count} ${count === 1 ? 'result' : 'results'}`}
          disabled={count === 0}
          onPress={() => {
            activityFilter.set(filter)
            haptic.success()
            navigation.goBack()
          }}
        />
        {filter.minAmount !== undefined && filter.maxAmount !== undefined && filter.minAmount > filter.maxAmount && (
          <Txt variant="caption" tone="warning" align="center" layout={{ marginTop: space.xs }}>
            {`Min ${formatMoney(filter.minAmount)} is above max ${formatMoney(filter.maxAmount)}`}
          </Txt>
        )}
      </View>
      <DateRangeSheet
        visible={picking}
        value={filter.from === undefined ? undefined : { start: filter.from, end: filter.to ?? Date.now() }}
        onClose={() => setPicking(false)}
        onApply={(range) => {
          update({ from: range.start, to: range.end })
          setPicking(false)
        }}
      />
    </View>
  )
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Stack gap={space.sm}>
      <Txt variant="caption" tone="secondary" lines={1}>
        {title.toUpperCase()}
      </Txt>
      {children}
    </Stack>
  )
}

function Wrap({ children }: { children: React.ReactNode }) {
  return <View layout={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>{children}</View>
}
