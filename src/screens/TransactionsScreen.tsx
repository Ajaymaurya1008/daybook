import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createListDataSource, List, TextInput, View, useSafeAreaInsets, type ListRenderers, type TextInputRef } from 'nitro-ui-renderer'
import { HorizontalStrip } from '../components/HorizontalStrip'
import { CategoryPicker } from '../components/CategoryPicker'
import { Fab } from '../components/Fab'
import { SwipeRow } from '../components/SwipeRow'
import { TransactionRow } from '../components/TransactionRow'
import { useTablesVersion } from '../data/db'
import { getCategory } from '../data/entities'
import { bulkUpdate, deleteWithUndo, duplicateTransaction, findTransactions, splitCounts, summarize, type SortOrder, type TransactionFilter } from '../data/transactions'
import { relativeDayLabel, startOfDay, weekdayName } from '../domain/dates'
import { formatMoney } from '../domain/money'
import type { Transaction, TransactionType } from '../domain/types'
import { useAppNavigation, useParams } from '../navigation/types'
import { haptic } from '../platform/haptics'
import { activityFilter, countActiveFilters } from '../state/activity'
import { useStore } from '../state/store'
import { radius, space, usePalette } from '../theme'
import { Amount } from '../ui/Amount'
import { Button, Chip, EmptyState, Icon, IconButton, Pressable, Row, Stack, Txt } from '../ui/primitives'
import { Sheet } from '../ui/Sheet'
import { showToast, ToastHost } from '../ui/Toast'

type RowTypes = {
  summary: { count: number; income: number; expense: number; filtered: boolean }
  day: { label: string; sublabel: string; total: number }
  row: { transaction: Transaction; selected: boolean; selecting: boolean; splits: number; first: boolean; last: boolean }
  empty: { filtered: boolean }
}

const sortLabels: Record<SortOrder, string> = { newest: 'Newest first', oldest: 'Oldest first', largest: 'Largest first', smallest: 'Smallest first' }

export function TransactionsScreen() {
  const palette = usePalette()
  const insets = useSafeAreaInsets()
  const navigation = useAppNavigation()
  const filter = useStore(activityFilter)
  const version = useTablesVersion(['transactions', 'categories', 'accounts'])
  const [search, setSearch] = useState(filter.search ?? '')
  const [selection, setSelection] = useState<Set<string> | undefined>(undefined)
  const [sheet, setSheet] = useState<'categorize' | 'sort' | undefined>(undefined)
  const [items, setItems] = useState<Transaction[]>([])
  const selecting = selection !== undefined

  const dataSource = useMemo(
    () =>
      createListDataSource<RowTypes>({
        isContentEqualByType: {
          row: (a, b) => a.data.transaction.updatedAt === b.data.transaction.updatedAt && a.data.selected === b.data.selected && a.data.selecting === b.data.selecting && a.data.splits === b.data.splits && a.data.first === b.data.first && a.data.last === b.data.last,
          day: (a, b) => a.data.label === b.data.label && a.data.total === b.data.total,
          summary: (a, b) => a.data.count === b.data.count && a.data.income === b.data.income && a.data.expense === b.data.expense && a.data.filtered === b.data.filtered,
        },
      }),
    [],
  )

  // Debounce typing so each keystroke doesn't run a query.
  useEffect(() => {
    const timer = setTimeout(() => activityFilter.set((current) => ({ ...current, search: search.trim().length > 0 ? search : undefined })), 160)
    return () => clearTimeout(timer)
  }, [search])

  useEffect(() => {
    let cancelled = false
    findTransactions(filter).then((result) => {
      if (!cancelled) setItems(result)
    })
    return () => {
      cancelled = true
    }
  }, [filter, version])

  const summary = useMemo(() => summarize(filter), [filter, version])
  const splits = useMemo(() => splitCounts(), [version])

  useEffect(() => {
    const filtered = countActiveFilters(filter) > 0 || filter.search !== undefined
    const rows: Parameters<typeof dataSource.replaceData>[0][number][] = [{ key: 'summary', type: 'summary', data: { ...summary, filtered } }]
    if (items.length === 0) rows.push({ key: 'empty', type: 'empty', data: { filtered } })
    const grouped = filter.sort === undefined || filter.sort === 'newest' || filter.sort === 'oldest'
    if (grouped) {
      let index = 0
      while (index < items.length) {
        const day = startOfDay(items[index]!.occurredAt)
        let end = index
        let total = 0
        while (end < items.length && startOfDay(items[end]!.occurredAt) === day) {
          const item = items[end]!
          if (item.type === 'expense' && item.status === 'confirmed') total += item.amount
          end++
        }
        rows.push({ key: `day-${day}`, type: 'day', data: { label: relativeDayLabel(day), sublabel: weekdayName(day, false), total } })
        for (let position = index; position < end; position++) {
          const transaction = items[position]!
          rows.push({ key: transaction.id, type: 'row', data: { transaction, selected: selection?.has(transaction.id) ?? false, selecting, splits: splits.get(transaction.id) ?? 0, first: position === index, last: position === end - 1 } })
        }
        index = end
      }
    } else {
      items.forEach((transaction, position) => {
        rows.push({ key: transaction.id, type: 'row', data: { transaction, selected: selection?.has(transaction.id) ?? false, selecting, splits: splits.get(transaction.id) ?? 0, first: position === 0, last: position === items.length - 1 } })
      })
    }
    dataSource.replaceData(rows)
  }, [items, summary, selection, selecting, splits, dataSource, filter])

  const toggleSelected = useCallback((transaction: Transaction) => {
    setSelection((current) => {
      const next = new Set(current ?? [])
      if (next.has(transaction.id)) next.delete(transaction.id)
      else next.add(transaction.id)
      return next
    })
  }, [])

  const selectingRef = useRef(selecting)
  selectingRef.current = selecting
  const searchInput = useRef<TextInputRef | null>(null)
  const clearSearch = () => {
    searchInput.current?.setText('')
    setSearch('')
  }
  const clearSearchRef = useRef(clearSearch)
  clearSearchRef.current = clearSearch

  // Links from Insights, the assistant and elsewhere open this tab with a filter to apply.
  // Keyed on the filter's content: the params object itself can be recreated on every render.
  const incomingKey = JSON.stringify(useParams('Transactions')?.filter ?? null)
  useEffect(() => {
    const incoming = JSON.parse(incomingKey) as TransactionFilter | null
    if (incoming === null) return
    activityFilter.set({ sort: activityFilter.get().sort, ...incoming })
    const text = incoming.search ?? ''
    searchInput.current?.setText(text)
    setSearch(text)
  }, [incomingKey])

  const openTransaction = useCallback(
    (transaction: Transaction) => {
      if (selectingRef.current) toggleSelected(transaction)
      else navigation.navigate('TransactionDetail', { id: transaction.id })
    },
    [navigation, toggleSelected],
  )

  const startSelecting = useCallback((transaction: Transaction) => {
    setSelection(new Set([transaction.id]))
  }, [])

  const remove = useCallback((ids: string[]) => {
    const { deleted, undo } = deleteWithUndo(ids)
    haptic.warning()
    showToast({ message: deleted === 1 ? 'Transaction deleted' : `${deleted} transactions deleted`, icon: 'trash-2', tone: 'negative', action: { label: 'Undo', onPress: () => void undo() } })
  }, [])

  const renderers: ListRenderers<RowTypes> = useMemo(
    () => ({
      summary: ({ item }) => <SummaryHeader {...item.data} />,
      day: ({ item }) => (
        <Row justify="space-between" layout={{ paddingHorizontal: space.lg + 4, paddingTop: space.lg, paddingBottom: space.sm }}>
          <Row gap={6}>
            <Txt variant="subhead" weight="semibold" lines={1}>
              {item.data.label}
            </Txt>
            {item.data.label !== item.data.sublabel && (
              <Txt variant="footnote" tone="tertiary" lines={1}>
                {item.data.sublabel}
              </Txt>
            )}
          </Row>
          {item.data.total > 0 && (
            <Txt variant="footnote" tone="secondary" tabular lines={1}>
              {`−${formatMoney(item.data.total, { decimals: 'never' })}`}
            </Txt>
          )}
        </Row>
      ),
      row: ({ item }) => {
        const { transaction, selected, selecting: inSelection, splits: splitParts, first, last } = item.data
        const row = <TransactionRow transaction={transaction} selected={selected} selecting={inSelection} splitCount={splitParts} onPress={openTransaction} onLongPress={inSelection ? undefined : startSelecting} />
        return (
          <View layout={{ marginHorizontal: space.lg, overflow: 'hidden' }} style={{ cornerRadius: first || last ? radius.lg : 0, maskedCorners: first && last ? undefined : first ? ['topLeft', 'topRight'] : last ? ['bottomLeft', 'bottomRight'] : [] }}>
            {inSelection ? (
              <View style={{ background: palette.surface }}>{row}</View>
            ) : (
              <SwipeRow
                itemKey={transaction.id}
                leading={
                  transaction.status === 'pending'
                    ? [{ label: 'Confirm', icon: 'check', color: palette.positive, onPress: () => bulkUpdate([transaction.id], { status: 'confirmed' }) }]
                    : [{ label: 'Edit', icon: 'pencil', color: palette.accent, onPress: () => navigation.navigate('AddTransaction', { id: transaction.id }) }]
                }
                trailing={[
                  {
                    label: 'Duplicate',
                    icon: 'copy',
                    color: palette.info,
                    onPress: () => {
                      duplicateTransaction(transaction.id)
                      showToast({ message: 'Duplicated as today', icon: 'copy' })
                    },
                  },
                  { label: 'Delete', icon: 'trash-2', color: palette.negative, onPress: () => remove([transaction.id]) },
                ]}
              >
                {row}
              </SwipeRow>
            )}
          </View>
        )
      },
      empty: ({ item }) =>
        item.data.filtered ? (
          <EmptyState icon="search" title="No matches" message="Try a different search, or clear filters to see every transaction." action="Clear filters" onAction={() => {
            clearSearchRef.current()
            activityFilter.set({ sort: activityFilter.get().sort })
          }} />
        ) : (
          <EmptyState icon="receipt" title="Nothing here yet" message="Add an expense, scan a bill, or import a bank statement CSV to fill your timeline." action="Add expense" onAction={() => navigation.navigate('AddTransaction')} />
        ),
    }),
    [openTransaction, startSelecting, remove, navigation, palette],
  )

  const selectedIds = [...(selection ?? [])]
  const activeFilters = countActiveFilters(filter)
  const setTypes = (types: TransactionType[] | undefined, extra: Partial<TransactionFilter> = {}) => activityFilter.set((current) => ({ ...current, types, status: undefined, reimbursableOnly: undefined, ...extra }))
  const typeKey = filter.status === 'pending' ? 'pending' : filter.reimbursableOnly === true ? 'reimbursable' : filter.types?.length === 1 ? filter.types[0] : 'all'

  return (
    <View layout={{ flex: 1 }} style={{ background: palette.canvas }}>
      <Stack gap={space.md} layout={{ paddingTop: insets.top + space.md, paddingBottom: space.sm }}>
        <Row justify="space-between" layout={{ paddingHorizontal: space.lg, minHeight: 44 }}>
          <Txt variant="title1" lines={1}>
            {selecting ? `${selectedIds.length} selected` : 'Activity'}
          </Txt>
          <Row gap={space.sm}>
            {selecting ? (
              <>
                <Button title={selectedIds.length === items.length ? 'None' : 'All'} variant="ghost" size="sm" onPress={() => setSelection(selectedIds.length === items.length ? new Set() : new Set(items.map((item) => item.id)))} />
                <Button title="Done" variant="tonal" size="sm" onPress={() => setSelection(undefined)} />
              </>
            ) : (
              <>
                <IconButton name="list-checks" onPress={() => setSelection(new Set())} />
                <IconButton name="sliders-horizontal" badge={activeFilters > 0} onPress={() => navigation.navigate('Filters', { filter })} />
              </>
            )}
          </Row>
        </Row>
        <Row gap={space.sm} layout={{ marginHorizontal: space.lg, paddingLeft: space.md, paddingRight: space.xs, height: 44 }} style={{ background: palette.surface, cornerRadius: radius.md, cornerCurve: 'continuous' }}>
          <Icon name="search" size={18} color={palette.textTertiary} />
          <TextInput
            ref={searchInput}
            defaultValue={search}
            placeholder="Search merchants, notes, tags or ₹ amount"
            onTextChanged={(change) => setSearch(change.text)}
            layout={{ flex: 1, height: 44 }}
          />
          {search.length > 0 && <IconButton name="x" size={30} tone="plain" color={palette.textTertiary} onPress={clearSearch} />}
        </Row>
        <HorizontalStrip
          height={36}
          gap={space.sm}
          inset={space.lg}
          items={[
            { key: 'all', signature: `${typeKey === 'all'}`, render: () => <Chip label="All" selected={typeKey === 'all'} onPress={() => setTypes(undefined)} /> },
            { key: 'expense', signature: `${typeKey === 'expense'}`, render: () => <Chip label="Expenses" icon="arrow-up-right" selected={typeKey === 'expense'} onPress={() => setTypes(['expense'])} /> },
            { key: 'income', signature: `${typeKey === 'income'}`, render: () => <Chip label="Income" icon="arrow-down-left" selected={typeKey === 'income'} onPress={() => setTypes(['income'])} /> },
            { key: 'transfer', signature: `${typeKey === 'transfer'}`, render: () => <Chip label="Transfers" icon="arrow-left-right" selected={typeKey === 'transfer'} onPress={() => setTypes(['transfer'])} /> },
            {
              key: 'pending',
              signature: `${typeKey === 'pending'}:${palette.warning}`,
              render: () => <Chip label="Needs review" icon="clock" selected={typeKey === 'pending'} color={palette.warning} onPress={() => setTypes(undefined, { status: 'pending' })} />,
            },
            {
              key: 'reimbursable',
              signature: `${typeKey === 'reimbursable'}:${palette.info}`,
              render: () => <Chip label="Reimbursable" icon="undo-2" selected={typeKey === 'reimbursable'} color={palette.info} onPress={() => setTypes(undefined, { reimbursableOnly: true })} />,
            },
            { key: 'sort', signature: sortLabels[filter.sort ?? 'newest'], render: () => <Chip label={sortLabels[filter.sort ?? 'newest']} icon="arrow-up-down" trailingIcon="chevron-down" onPress={() => setSheet('sort')} /> },
          ]}
        />
      </Stack>
      <List
        dataSource={dataSource}
        renderers={renderers}
        estimatedItemSize={62}
        contentPadding={{ bottom: insets.bottom + (selecting ? 150 : 110) }}
        showsVerticalScrollIndicator={false}
        layout={{ flex: 1 }}
      />
      {selecting ? (
        <SelectionBar
          count={selectedIds.length}
          onCategorize={() => setSheet('categorize')}
          onReimbursable={() => {
            bulkUpdate(selectedIds, { reimbursable: true })
            showToast({ message: `Marked ${selectedIds.length} as reimbursable`, icon: 'undo-2' })
            setSelection(undefined)
          }}
          onConfirm={() => {
            bulkUpdate(selectedIds, { status: 'confirmed' })
            showToast({ message: `Confirmed ${selectedIds.length}`, icon: 'circle-check', tone: 'positive' })
            setSelection(undefined)
          }}
          onDelete={() => {
            remove(selectedIds)
            setSelection(undefined)
          }}
        />
      ) : (
        <Fab onPress={() => navigation.navigate('AddTransaction')} />
      )}
      <ToastHost bottomOffset={selecting ? 150 : 90} />
      <Sheet visible={sheet === 'categorize'} title={`Categorize ${selectedIds.length}`} onClose={() => setSheet(undefined)}>
        <Txt variant="footnote" tone="secondary" layout={{ marginBottom: space.md }}>
          Daybook remembers this choice for these merchants and applies it to future payments.
        </Txt>
        <CategoryPicker
          kind={items.find((item) => selection?.has(item.id))?.type === 'income' ? 'income' : 'expense'}
          value={null}
          onChange={(categoryId) => {
            const count = bulkUpdate(selectedIds, { categoryId })
            setSheet(undefined)
            setSelection(undefined)
            haptic.success()
            showToast({ message: `Moved ${count} to ${getCategory(categoryId)?.name ?? 'category'}`, icon: 'tag', tone: 'positive' })
          }}
        />
      </Sheet>
      <Sheet visible={sheet === 'sort'} title="Sort" height={330} onClose={() => setSheet(undefined)}>
        <Stack gap={space.xs}>
          {(Object.keys(sortLabels) as SortOrder[]).map((sort) => (
            <Pressable
              key={sort}
              onPress={() => {
                activityFilter.set((current) => ({ ...current, sort }))
                setSheet(undefined)
              }}
              haptic="selection"
              layout={{ flexDirection: 'row', alignItems: 'center', paddingVertical: space.md, gap: space.md }}
            >
              <Txt variant="bodyMedium" layout={{ flex: 1 }} lines={1}>
                {sortLabels[sort]}
              </Txt>
              {(filter.sort ?? 'newest') === sort && <Icon name="check" size={18} color={palette.accent} />}
            </Pressable>
          ))}
        </Stack>
      </Sheet>
    </View>
  )
}

function SummaryHeader({ count, income, expense, filtered }: RowTypes['summary']) {
  const palette = usePalette()
  return (
    <Row align="stretch" gap={space.sm} layout={{ marginHorizontal: space.lg, marginTop: space.xs }}>
      <View layout={{ flex: 1, padding: space.md, gap: 2 }} style={{ background: palette.surface, cornerRadius: radius.md, cornerCurve: 'continuous' }}>
        <Txt variant="caption" tone="secondary" lines={1}>
          {filtered ? 'Matching' : 'Transactions'}
        </Txt>
        <Txt variant="headline" tabular lines={1}>
          {String(count)}
        </Txt>
      </View>
      <View layout={{ flex: 1, padding: space.md, gap: 2 }} style={{ background: palette.surface, cornerRadius: radius.md, cornerCurve: 'continuous' }}>
        <Txt variant="caption" tone="secondary" lines={1}>
          Money in
        </Txt>
        <Amount value={income} variant="headline" decimals="never" color={palette.positive} />
      </View>
      <View layout={{ flex: 1, padding: space.md, gap: 2 }} style={{ background: palette.surface, cornerRadius: radius.md, cornerCurve: 'continuous' }}>
        <Txt variant="caption" tone="secondary" lines={1}>
          Money out
        </Txt>
        <Amount value={expense} variant="headline" decimals="never" />
      </View>
    </Row>
  )
}

function SelectionBar({ count, onCategorize, onReimbursable, onConfirm, onDelete }: { count: number; onCategorize: () => void; onReimbursable: () => void; onConfirm: () => void; onDelete: () => void }) {
  const palette = usePalette()
  const insets = useSafeAreaInsets()
  const disabled = count === 0
  const actions = [
    { label: 'Categorize', icon: 'tag' as const, onPress: onCategorize, color: palette.textPrimary },
    { label: 'Reimburse', icon: 'undo-2' as const, onPress: onReimbursable, color: palette.textPrimary },
    { label: 'Confirm', icon: 'circle-check' as const, onPress: onConfirm, color: palette.textPrimary },
    { label: 'Delete', icon: 'trash-2' as const, onPress: onDelete, color: palette.negative },
  ]
  return (
    <Row
      align="stretch"
      gap={0}
      layout={{ position: 'absolute', left: space.lg, right: space.lg, bottom: insets.bottom + 70, height: 64, paddingHorizontal: space.xs }}
      style={{ background: palette.surfaceRaised, cornerRadius: radius.xl, opacity: disabled ? 0.6 : 1, boxShadow: [{ offsetX: 0, offsetY: 8, blurRadius: 24, color: 'rgba(0,0,0,0.25)' }], borderColor: palette.hairline }}
    >
      {actions.map((action) => (
        <Pressable key={action.label} onPress={disabled ? undefined : action.onPress} layout={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 4 }}>
          <Icon name={action.icon} size={20} color={action.color} />
          <Txt variant="micro" color={action.color} lines={1}>
            {action.label}
          </Txt>
        </Pressable>
      ))}
    </Row>
  )
}
