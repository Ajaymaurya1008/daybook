import { useMemo, useState } from 'react'
import { TextInput, View } from 'nitro-ui-renderer'
import { DetailScreen } from '../components/Screen'
import { ReceiptImage } from '../components/ReceiptImage'
import { CategoryPicker } from '../components/CategoryPicker'
import { TransactionRow, transactionTitle, transactionVisual } from '../components/TransactionRow'
import { useTablesVersion } from '../data/db'
import { getAccount, getCategory } from '../data/entities'
import { bulkUpdate, confirmTransactions, deleteWithUndo, duplicateTransaction, findTransactionsSync, getSplits, getTransaction, learnCategory, setSplits, updateTransaction } from '../data/transactions'
import { merchantKey } from '../domain/categorize'
import { longDate, timeOfDay } from '../domain/dates'
import { formatMoney, parseAmount } from '../domain/money'
import { paymentMethodLabels, sourceLabels, type Transaction } from '../domain/types'
import { useAppNavigation, useParams } from '../navigation/types'
import { haptic } from '../platform/haptics'
import { attachReceipt, canScanWithCamera, removeReceipt, type ReceiptSource } from '../services/receipts'
import { radius, space, usePalette, useTheme, withAlpha } from '../theme'
import { Amount } from '../ui/Amount'
import { Badge, Button, EmptyState, Group, HueIcon, Icon, IconButton, ListRow, Pressable, Row, Stack, Surface, Txt } from '../ui/primitives'
import { Sheet } from '../ui/Sheet'
import { showToast, ToastHost } from '../ui/Toast'

export function TransactionDetailScreen() {
  const { id } = useParams('TransactionDetail')
  const navigation = useAppNavigation()
  const palette = usePalette()
  const version = useTablesVersion(['transactions', 'categories', 'accounts'])
  const data = useMemo(() => {
    const transaction = getTransaction(id)
    if (transaction === undefined) return undefined
    const key = merchantKey(transaction.merchant)
    const similar = key.length === 0 ? [] : findTransactionsSync({ merchantKey: key, sort: 'newest', limit: 6 }).filter((item) => item.id !== id)
    const merchantTotal = key.length === 0 ? undefined : findTransactionsSync({ merchantKey: key, types: [transaction.type] }).reduce((sum, item) => sum + item.amount, 0)
    return { transaction, splits: getSplits(id), similar: similar.slice(0, 5), merchantTotal }
    // `version` re-reads the row whenever transactions change, including edits made in the edit sheet.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, version])
  const [sheet, setSheet] = useState<'category' | 'split' | 'delete' | undefined>(undefined)
  const [attaching, setAttaching] = useState(false)
  const [confirmRemove, setConfirmRemove] = useState(false)

  if (data === undefined) {
    return (
      <DetailScreen>
        <EmptyState icon="trash-2" title="Transaction deleted" message="This entry no longer exists." action="Go back" onAction={() => navigation.goBack()} />
      </DetailScreen>
    )
  }
  const { transaction, splits, similar, merchantTotal } = data
  const category = getCategory(transaction.categoryId)
  const account = getAccount(transaction.accountId)
  const toAccount = getAccount(transaction.toAccountId)
  const visual = transactionVisual(transaction)
  const sign = transaction.type === 'income' ? 1 : transaction.type === 'expense' ? -1 : 0
  const pending = transaction.status === 'pending'

  const attach = async (source: ReceiptSource) => {
    setAttaching(true)
    try {
      if (await attachReceipt(transaction.id, source)) {
        haptic.success()
        showToast({ message: 'Bill attached', icon: 'paperclip', tone: 'positive' })
      }
    } catch (problem) {
      showToast({ message: problem instanceof Error ? problem.message : String(problem), icon: 'circle-alert', tone: 'negative' })
    } finally {
      setAttaching(false)
    }
  }

  const remove = () => {
    setSheet(undefined)
    const { undo } = deleteWithUndo([transaction.id])
    haptic.warning()
    navigation.goBack()
    showToast({ message: 'Transaction deleted', icon: 'trash-2', action: { label: 'Undo', onPress: () => void undo() } })
  }

  return (
    <View layout={{ flex: 1 }}>
      <DetailScreen>
        <Stack gap={space.md} layout={{ alignItems: 'center', paddingTop: space.sm }}>
          <HueIcon icon={visual.icon} hue={visual.hue} size={64} />
          <Stack gap={4} layout={{ alignItems: 'center' }}>
            <Txt variant="title3" align="center" lines={2}>
              {transactionTitle(transaction)}
            </Txt>
            <Txt variant="subhead" tone="secondary" lines={1}>
              {`${longDate(transaction.occurredAt)} · ${timeOfDay(transaction.occurredAt)}`}
            </Txt>
          </Stack>
          <Amount value={sign === 0 ? transaction.amount : sign * transaction.amount} signed={sign > 0} variant="display" splitFraction color={sign > 0 ? palette.positive : palette.textPrimary} alwaysVisible />
          <Row gap={space.xs} layout={{ flexWrap: 'wrap', justifyContent: 'center' }}>
            {pending && <Badge label="Needs review" tone="warning" icon="clock" />}
            {transaction.reimbursable && <Badge label="Reimbursable" tone="info" icon="undo-2" />}
            {splits.length > 0 && <Badge label={`Split · ${splits.length}`} tone="accent" icon="split" />}
            {transaction.source !== 'manual' && <Badge label={sourceLabels[transaction.source]} tone="neutral" />}
          </Row>
        </Stack>

        {pending && (
          <Surface padding={space.lg} layout={{ gap: space.md }} style={{ borderColor: withAlpha(palette.warning, 0.35) }}>
            <Row gap={space.sm} align="flex-start">
              <Icon name="sparkles" size={18} color={palette.warning} />
              <Txt variant="callout" tone="secondary" layout={{ flex: 1 }}>
                {`Detected automatically from ${sourceLabels[transaction.source].toLowerCase()}. Check the amount and category, then confirm to include it in your totals.`}
              </Txt>
            </Row>
            <Row gap={space.sm}>
              <Button
                title="Confirm"
                icon="check"
                fill
                onPress={() => {
                  confirmTransactions([transaction.id])
                  haptic.success()
                  showToast({ message: 'Confirmed', icon: 'circle-check', tone: 'positive' })
                }}
              />
              <Button title="Edit" variant="secondary" fill onPress={() => navigation.navigate('AddTransaction', { id: transaction.id })} />
            </Row>
          </Surface>
        )}

        <Row gap={space.sm}>
          <ActionTile icon="pencil" label="Edit" onPress={() => navigation.navigate('AddTransaction', { id: transaction.id })} />
          <ActionTile
            icon="copy"
            label="Duplicate"
            onPress={() => {
              const copy = duplicateTransaction(transaction.id)
              haptic.success()
              showToast({ message: 'Duplicated as today', icon: 'copy', action: { label: 'Open', onPress: () => navigation.navigate('TransactionDetail', { id: copy.id }) } })
            }}
          />
          {transaction.type !== 'transfer' && <ActionTile icon="split" label="Split" onPress={() => setSheet('split')} />}
          <ActionTile icon="trash-2" label="Delete" destructive onPress={() => setSheet('delete')} />
        </Row>

        <Group title="Details">
          {transaction.type !== 'transfer' && (
            <ListRow
              icon={category?.icon ?? 'tag'}
              iconHue={category?.hue}
              title="Category"
              value={splits.length > 0 ? 'Split' : (category?.name ?? 'Uncategorized')}
              onPress={splits.length > 0 ? () => setSheet('split') : () => setSheet('category')}
              chevron
            />
          )}
          {transaction.type === 'transfer' ? (
            <ListRow icon="arrow-left-right" title="From → To" value={`${account?.name ?? '—'} → ${toAccount?.name ?? '—'}`} />
          ) : (
            <ListRow icon="landmark" title={transaction.type === 'income' ? 'Into' : 'Paid from'} value={account?.name ?? '—'} />
          )}
          {transaction.type !== 'transfer' && <ListRow icon="wallet" title="Method" value={paymentMethodLabels[transaction.paymentMethod]} />}
          {transaction.note.length > 0 && <ListRow icon="message-square-text" title="Note" subtitle={transaction.note} />}
          {transaction.tags.length > 0 && <ListRow icon="tag" title="Tags" value={transaction.tags.map((tag) => `#${tag}`).join('  ')} />}
          {transaction.externalRef !== null && <ListRow icon="link" title="Reference" value={transaction.externalRef} />}
        </Group>

        <Stack gap={space.sm}>
          <Txt variant="caption" tone="secondary" layout={{ marginLeft: space.lg }}>
            BILL
          </Txt>
          {transaction.receiptPath !== null && <ReceiptImage path={transaction.receiptPath} />}
          <Surface padding={space.md} layout={{ gap: space.md }}>
            {transaction.receiptPath === null && (
              <Row gap={space.md}>
                <Icon name="paperclip" size={18} color={palette.textSecondary} />
                <Txt variant="footnote" tone="secondary" layout={{ flex: 1 }}>
                  Attach a photo of the bill or receipt. It stays on this device.
                </Txt>
              </Row>
            )}
            <Row gap={space.sm}>
              {canScanWithCamera() && <Button title={transaction.receiptPath === null ? 'Camera' : 'Rescan'} icon="camera" size="sm" variant="secondary" fill disabled={attaching} onPress={() => void attach('camera')} />}
              <Button title={transaction.receiptPath === null ? 'Photo' : 'Replace'} icon="image" size="sm" variant="secondary" fill disabled={attaching} onPress={() => void attach('photo')} />
              {transaction.receiptPath !== null && (
                <Button
                  title={confirmRemove ? 'Delete it' : 'Remove'}
                  icon="trash-2"
                  size="sm"
                  variant={confirmRemove ? 'destructive' : 'ghost'}
                  onPress={() => {
                    // The image file is deleted, so ask for a second tap rather than offering undo.
                    if (!confirmRemove) return setConfirmRemove(true)
                    setConfirmRemove(false)
                    removeReceipt(transaction.id)
                    showToast({ message: 'Bill deleted from this device', icon: 'trash-2' })
                  }}
                />
              )}
            </Row>
          </Surface>
        </Stack>

        {splits.length > 0 && (
          <Group title="Split across">
            {splits.map((split) => {
              const splitCategory = getCategory(split.categoryId)
              return <ListRow key={split.id} icon={splitCategory?.icon ?? 'tag'} iconHue={splitCategory?.hue} title={splitCategory?.name ?? 'Uncategorized'} subtitle={split.note.length > 0 ? split.note : undefined} value={formatMoney(split.amount)} />
            })}
          </Group>
        )}

        {transaction.type === 'expense' && (
          <Surface padding={space.lg}>
            <Row>
              <Icon name="undo-2" size={18} color={palette.info} />
              <Stack gap={2} layout={{ flex: 1 }}>
                <Txt variant="bodyMedium" lines={1}>
                  {transaction.reimbursable ? 'Waiting to be paid back' : 'Reimbursable?'}
                </Txt>
                <Txt variant="caption" tone="secondary" lines={2}>
                  {transaction.reimbursable ? 'Mark it settled once the money comes back.' : 'Flag money you expect to get back from work or friends.'}
                </Txt>
              </Stack>
              <Button
                title={transaction.reimbursable ? 'Settled' : 'Flag'}
                size="sm"
                variant="tonal"
                onPress={() => {
                  bulkUpdate([transaction.id], { reimbursable: !transaction.reimbursable })
                  haptic.success()
                  showToast({ message: transaction.reimbursable ? 'Marked as settled' : 'Flagged as reimbursable', icon: 'undo-2' })
                }}
              />
            </Row>
          </Surface>
        )}

        {similar.length > 0 && (
          <Stack gap={space.sm}>
            <Row justify="space-between" layout={{ paddingHorizontal: space.xs }}>
              <Pressable onPress={() => navigation.navigate('MerchantDetail', { merchantKey: merchantKey(transaction.merchant), merchant: transaction.merchant })} layout={{ flexDirection: 'row', alignItems: 'center', gap: 4, flexShrink: 1 }}>
                <Txt variant="headline" lines={1} layout={{ flexShrink: 1 }}>
                  {`More at ${transaction.merchant}`}
                </Txt>
                <Icon name="chevron-right" size={16} color={palette.textTertiary} />
              </Pressable>
              {merchantTotal !== undefined && (
                <Txt variant="footnote" tone="secondary" lines={1}>
                  {`${formatMoney(merchantTotal, { decimals: 'never' })} all time`}
                </Txt>
              )}
            </Row>
            <Surface padding={0} layout={{ overflow: 'hidden', paddingVertical: space.xs }}>
              {similar.map((item) => (
                <TransactionRow key={item.id} transaction={item} showDate onPress={(row) => navigation.navigate('TransactionDetail', { id: row.id })} />
              ))}
            </Surface>
          </Stack>
        )}

        <Txt variant="caption" tone="tertiary" align="center">
          {`Added ${longDate(transaction.createdAt)}${transaction.updatedAt - transaction.createdAt > 1000 ? ` · edited ${longDate(transaction.updatedAt)}` : ''}`}
        </Txt>
      </DetailScreen>

      <Sheet visible={sheet === 'category'} title="Change category" onClose={() => setSheet(undefined)} height={560}>
        <Stack gap={space.md}>
          {transaction.merchant.length > 0 && (
            <Txt variant="footnote" tone="secondary">
              {`Daybook will remember this for future ${transaction.merchant} transactions.`}
            </Txt>
          )}
          <CategoryPicker
            kind={transaction.type === 'income' ? 'income' : 'expense'}
            value={transaction.categoryId}
            onChange={(categoryId) => {
              updateTransaction(transaction.id, { ...transaction, categoryId })
              if (transaction.merchant.length > 0) learnCategory(transaction.merchant, categoryId)
              haptic.success()
              setSheet(undefined)
              showToast({ message: `Moved to ${getCategory(categoryId)?.name ?? 'category'}`, icon: 'tag' })
            }}
          />
        </Stack>
      </Sheet>

      <Sheet visible={sheet === 'split'} title="Split across categories" onClose={() => setSheet(undefined)} height={620}>
        {sheet === 'split' && <SplitEditor transaction={transaction} initial={splits} onDone={() => setSheet(undefined)} />}
      </Sheet>

      <Sheet visible={sheet === 'delete'} title="Delete transaction?" onClose={() => setSheet(undefined)} height={230}>
        <Stack gap={space.lg}>
          <Txt variant="callout" tone="secondary">
            {`${transactionTitle(transaction)} · ${formatMoney(transaction.amount)} will be removed from all totals. You can undo right after.`}
          </Txt>
          <Row gap={space.sm}>
            <Button title="Cancel" variant="secondary" fill onPress={() => setSheet(undefined)} />
            <Button title="Delete" variant="destructive" icon="trash-2" fill onPress={remove} />
          </Row>
        </Stack>
      </Sheet>
      <ToastHost bottomOffset={24} />
    </View>
  )
}

function ActionTile({ icon, label, onPress, destructive = false }: { icon: Parameters<typeof Icon>[0]['name']; label: string; onPress: () => void; destructive?: boolean }) {
  const palette = usePalette()
  return (
    <Pressable onPress={onPress} layout={{ flex: 1, alignItems: 'center', gap: space.xs, paddingVertical: space.md }} style={{ background: palette.surface, cornerRadius: radius.lg, cornerCurve: 'continuous' }}>
      <Icon name={icon} size={20} color={destructive ? palette.negative : palette.accent} />
      <Txt variant="caption" tone={destructive ? 'negative' : 'secondary'} lines={1}>
        {label}
      </Txt>
    </Pressable>
  )
}

interface SplitPart {
  key: number
  categoryId: string | null
  amountText: string
  /** Bumped when the amount is set programmatically, to remount the uncontrolled input. */
  revision: number
}

function SplitEditor({ transaction, initial, onDone }: { transaction: Transaction; initial: { categoryId: string; amount: number }[]; onDone: () => void }) {
  const theme = useTheme()
  const palette = theme.palette
  const [parts, setParts] = useState<SplitPart[]>(() =>
    initial.length > 0
      ? initial.map((part, index) => ({ key: index, categoryId: part.categoryId, amountText: String(part.amount / 100), revision: 0 }))
      : [
          { key: 0, categoryId: transaction.categoryId, amountText: String(Math.ceil(transaction.amount / 2) / 100), revision: 0 },
          { key: 1, categoryId: null, amountText: String(Math.floor(transaction.amount / 2) / 100), revision: 0 },
        ],
  )
  const [picking, setPicking] = useState<number | undefined>(undefined)
  const [error, setError] = useState<string | undefined>(undefined)
  const amounts = parts.map((part) => parseAmount(part.amountText) ?? 0)
  const allocated = amounts.reduce((sum, amount) => sum + amount, 0)
  const remaining = transaction.amount - allocated
  const kind = transaction.type === 'income' ? 'income' : 'expense'

  const update = (key: number, change: Partial<SplitPart>) => {
    setError(undefined)
    setParts((current) => current.map((part) => (part.key === key ? { ...part, ...change } : part)))
  }

  const save = () => {
    if (parts.some((part) => part.categoryId === null)) return setError('Pick a category for every part.')
    if (remaining !== 0) return setError(remaining > 0 ? `${formatMoney(remaining)} still to assign.` : `${formatMoney(-remaining)} over the total.`)
    try {
      setSplits(
        transaction.id,
        parts.map((part, index) => ({ categoryId: part.categoryId as string, amount: amounts[index] ?? 0, note: '' })),
      )
      haptic.success()
      showToast({ message: `Split across ${parts.length} categories`, icon: 'split' })
      onDone()
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : String(problem))
    }
  }

  return (
    <Stack gap={space.md}>
      <Row justify="space-between">
        <Txt variant="footnote" tone="secondary" lines={1}>
          {`Total ${formatMoney(transaction.amount)}`}
        </Txt>
        <Txt variant="footnote" tone={remaining === 0 ? 'positive' : 'warning'} lines={1}>
          {remaining === 0 ? 'Fully assigned' : remaining > 0 ? `${formatMoney(remaining)} left` : `${formatMoney(-remaining)} over`}
        </Txt>
      </Row>
      {parts.map((part, index) => {
        const partCategory = getCategory(part.categoryId)
        return (
          <Stack key={part.key} gap={space.sm} layout={{ padding: space.md }} style={{ background: palette.surface, cornerRadius: radius.md }}>
            <Row>
              <Pressable onPress={() => setPicking(picking === part.key ? undefined : part.key)} layout={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
                {partCategory === undefined ? <Icon name="tag" size={20} color={palette.textTertiary} /> : <HueIcon icon={partCategory.icon} hue={partCategory.hue} size={30} />}
                <Txt variant="bodyMedium" tone={partCategory === undefined ? 'tertiary' : 'primary'} lines={1} layout={{ flexShrink: 1 }}>
                  {partCategory?.name ?? 'Choose category'}
                </Txt>
                <Icon name={picking === part.key ? 'chevron-up' : 'chevron-down'} size={14} color={palette.textTertiary} />
              </Pressable>
              <TextInput key={part.revision} defaultValue={part.amountText} placeholder="0" onTextChanged={(change) => update(part.key, { amountText: change.text })} layout={{ width: 110, height: 40, paddingHorizontal: space.sm }} style={{ background: palette.surfaceSunken, cornerRadius: radius.sm }} />
              {parts.length > 2 && <IconButton name="x" size={30} tone="plain" onPress={() => setParts((current) => current.filter((item) => item.key !== part.key))} />}
            </Row>
            {picking === part.key && (
              <CategoryPicker
                kind={kind}
                value={part.categoryId}
                onChange={(categoryId) => {
                  update(part.key, { categoryId })
                  setPicking(undefined)
                }}
              />
            )}
            {index === parts.length - 1 && remaining > 0 && (
              <Pressable onPress={() => update(part.key, { amountText: String(((amounts[index] ?? 0) + remaining) / 100), revision: part.revision + 1 })} layout={{ alignSelf: 'flex-start' }}>
                <Txt variant="caption" tone="accent" lines={1}>
                  {`Add remaining ${formatMoney(remaining)} here`}
                </Txt>
              </Pressable>
            )}
          </Stack>
        )
      })}
      <Button title="Add another part" icon="plus" variant="ghost" onPress={() => setParts((current) => [...current, { key: Math.max(...current.map((part) => part.key)) + 1, categoryId: null, amountText: remaining > 0 ? String(remaining / 100) : '', revision: 0 }])} />
      {error !== undefined && (
        <Txt variant="footnote" tone="negative">
          {error}
        </Txt>
      )}
      <Row gap={space.sm}>
        {initial.length > 0 && (
          <Button
            title="Remove split"
            variant="secondary"
            fill
            onPress={() => {
              setSplits(transaction.id, [])
              showToast({ message: 'Split removed', icon: 'split' })
              onDone()
            }}
          />
        )}
        <Button title="Save split" fill onPress={save} />
      </Row>
    </Stack>
  )
}
