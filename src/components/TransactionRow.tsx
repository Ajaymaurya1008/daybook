import { memo } from 'react'
import { View } from 'nitro-ui-renderer'
import { getAccount, getCategory } from '../data/entities'
import { relativeDayLabel, timeOfDay } from '../domain/dates'
import { paymentMethodLabels, type Transaction } from '../domain/types'
import { space, usePalette } from '../theme'
import { Amount } from '../ui/Amount'
import { Checkbox, HueIcon, Icon, Pressable, Row, Stack, Txt } from '../ui/primitives'

export function transactionTitle(transaction: Transaction): string {
  if (transaction.merchant.length > 0) return transaction.merchant
  if (transaction.type === 'transfer') {
    const to = getAccount(transaction.toAccountId)
    return to === undefined ? 'Transfer' : `Transfer to ${to.name}`
  }
  return getCategory(transaction.categoryId)?.name ?? 'Untitled'
}

export function transactionVisual(transaction: Transaction): { icon: Parameters<typeof HueIcon>[0]['icon']; hue: string } {
  if (transaction.type === 'transfer') return { icon: 'arrow-left-right', hue: 'slate' }
  const category = getCategory(transaction.categoryId)
  if (category === undefined) return { icon: 'circle-dashed', hue: 'slate' }
  return { icon: category.icon, hue: category.hue }
}

export const TransactionRow = memo(function TransactionRow({
  transaction,
  onPress,
  onLongPress,
  selecting = false,
  selected = false,
  showDate = false,
  splitCount = 0,
}: {
  transaction: Transaction
  onPress?: (transaction: Transaction) => void
  onLongPress?: (transaction: Transaction) => void
  selecting?: boolean
  selected?: boolean
  showDate?: boolean
  splitCount?: number
}) {
  const palette = usePalette()
  const visual = transactionVisual(transaction)
  const category = getCategory(transaction.categoryId)
  const account = getAccount(transaction.accountId)
  const pending = transaction.status === 'pending'
  const meta: string[] = []
  if (transaction.type === 'transfer') meta.push(account?.name ?? 'Transfer')
  else meta.push(splitCount > 0 ? `Split · ${splitCount} categories` : (category?.name ?? 'Uncategorized'))
  meta.push(showDate ? relativeDayLabel(transaction.occurredAt) : timeOfDay(transaction.occurredAt))
  if (transaction.type !== 'transfer') meta.push(paymentMethodLabels[transaction.paymentMethod])
  const sign = transaction.type === 'income' ? 1 : transaction.type === 'expense' ? -1 : 0

  return (
    <Pressable
      onPress={onPress === undefined ? undefined : () => onPress(transaction)}
      onLongPress={onLongPress === undefined ? undefined : () => onLongPress(transaction)}
      pressedScale={0.98}
      mode="tap"
      haptic="selection"
      layout={{ flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: 10, paddingHorizontal: space.lg }}
      style={{ background: selected ? palette.accentSoft : undefined }}
    >
      {selecting && <Checkbox checked={selected} />}
      <View>
        <HueIcon icon={visual.icon} hue={visual.hue} size={42} />
        {pending && (
          <View layout={{ position: 'absolute', right: -3, bottom: -3, width: 18, height: 18, alignItems: 'center', justifyContent: 'center', borderWidth: 2 }} style={{ background: palette.warning, borderColor: palette.surface, cornerRadius: 9 }}>
            <Icon name="clock" size={10} color={palette.textOnAccent} />
          </View>
        )}
      </View>
      <Stack gap={3} layout={{ flex: 1 }}>
        <Row gap={6}>
          <Txt variant="bodyMedium" lines={1} layout={{ flexShrink: 1 }}>
            {transactionTitle(transaction)}
          </Txt>
          {transaction.reimbursable && <Icon name="undo-2" size={13} color={palette.info} />}
          {transaction.receiptPath !== null && <Icon name="paperclip" size={13} color={palette.textTertiary} />}
        </Row>
        <Txt variant="footnote" tone="secondary" lines={1}>
          {pending ? `Needs review · ${meta.slice(1).join(' · ')}` : meta.join(' · ')}
        </Txt>
      </Stack>
      <Stack gap={3} layout={{ alignItems: 'flex-end' }}>
        <Amount value={sign === 0 ? transaction.amount : sign * transaction.amount} signed={sign > 0} variant="bodyMedium" color={sign > 0 ? palette.positive : sign === 0 ? palette.textSecondary : palette.textPrimary} />
        {transaction.note.length > 0 && (
          <Txt variant="caption" tone="tertiary" lines={1} layout={{ maxWidth: 120 }}>
            {transaction.note}
          </Txt>
        )}
      </Stack>
    </Pressable>
  )
})
