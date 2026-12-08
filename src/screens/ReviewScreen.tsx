import { useMemo } from 'react'
import { View } from 'nitro-ui-renderer'
import { DetailScreen } from '../components/Screen'
import { transactionTitle, transactionVisual } from '../components/TransactionRow'
import { useTablesVersion } from '../data/db'
import { getAccount, getCategory } from '../data/entities'
import { confirmTransactions, deleteWithUndo, findDuplicateGroups, pendingTransactions } from '../data/transactions'
import { relativeDayLabel, timeOfDay } from '../domain/dates'
import { formatMoney } from '../domain/money'
import { paymentMethodLabels, sourceLabels, type Transaction } from '../domain/types'
import { useAppNavigation } from '../navigation/types'
import { haptic } from '../platform/haptics'
import { radius, space, usePalette, withAlpha } from '../theme'
import { Amount } from '../ui/Amount'
import { Badge, Button, EmptyState, HueIcon, Icon, Pressable, Row, SectionHeader, Stack, Surface, Txt } from '../ui/primitives'
import { showToast, ToastHost } from '../ui/Toast'

/** The inbox for automatically detected transactions and likely duplicates. */
export function ReviewScreen() {
  const navigation = useAppNavigation()
  const palette = usePalette()
  const version = useTablesVersion(['transactions'])
  const { pending, duplicates } = useMemo(
    () => ({ pending: pendingTransactions(), duplicates: findDuplicateGroups(10).filter((group) => group.length > 1) }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [version],
  )
  const pendingTotal = pending.filter((item) => item.type === 'expense').reduce((sum, item) => sum + item.amount, 0)

  const discard = (ids: string[], message: string) => {
    const { undo } = deleteWithUndo(ids)
    haptic.warning()
    showToast({ message, icon: 'trash-2', action: { label: 'Undo', onPress: () => void undo() } })
  }

  return (
    <View layout={{ flex: 1 }}>
      <DetailScreen>
        {pending.length === 0 && duplicates.length === 0 ? (
          <EmptyState icon="circle-check" title="All caught up" message="Detected payments and possible duplicates show up here. Nothing counts toward your totals until you confirm it." />
        ) : (
          <Surface tone="sunken" padding={space.lg}>
            <Row align="flex-start">
              <Icon name="shield-check" size={18} color={palette.accent} />
              <Txt variant="footnote" tone="secondary" layout={{ flex: 1 }}>
                Detected entries are read on this device only. They stay out of your balances and budgets until you confirm them.
              </Txt>
            </Row>
          </Surface>
        )}

        {pending.length > 0 && (
          <Stack gap={space.md}>
            <SectionHeader title={`To review · ${pending.length}`} subtitle={pendingTotal > 0 ? `${formatMoney(pendingTotal)} in expenses` : undefined} />
            {pending.map((transaction) => (
              <PendingCard
                key={transaction.id}
                transaction={transaction}
                onOpen={() => navigation.navigate('TransactionDetail', { id: transaction.id })}
                onConfirm={() => {
                  confirmTransactions([transaction.id])
                  haptic.success()
                  showToast({ message: `${transactionTitle(transaction)} confirmed`, icon: 'circle-check', tone: 'positive' })
                }}
                onEdit={() => navigation.navigate('AddTransaction', { id: transaction.id })}
                onDiscard={() => discard([transaction.id], 'Discarded')}
              />
            ))}
            {pending.length > 1 && (
              <Button
                title={`Confirm all ${pending.length}`}
                icon="check"
                variant="tonal"
                onPress={() => {
                  confirmTransactions(pending.map((item) => item.id))
                  haptic.success()
                  showToast({ message: `${pending.length} transactions confirmed`, icon: 'circle-check', tone: 'positive' })
                }}
              />
            )}
          </Stack>
        )}

        {duplicates.length > 0 && (
          <Stack gap={space.md}>
            <SectionHeader title="Possible duplicates" subtitle="Same amount and merchant within the same hour" />
            {duplicates.map((group) => {
              const [keep, ...extra] = [...group].sort((a, b) => a.createdAt - b.createdAt)
              if (keep === undefined) return null
              return (
                <Surface key={keep.id} padding={space.lg} layout={{ gap: space.md }}>
                  <Row>
                    <HueIcon icon={transactionVisual(keep).icon} hue={transactionVisual(keep).hue} size={38} />
                    <Stack gap={2} layout={{ flex: 1 }}>
                      <Txt variant="bodyMedium" lines={1}>
                        {transactionTitle(keep)}
                      </Txt>
                      <Txt variant="footnote" tone="secondary" lines={1}>
                        {`${group.length} entries · ${relativeDayLabel(keep.occurredAt)} · ${timeOfDay(keep.occurredAt)}`}
                      </Txt>
                    </Stack>
                    <Amount value={keep.amount} variant="bodyMedium" />
                  </Row>
                  <Row gap={space.xs} layout={{ flexWrap: 'wrap' }}>
                    {group.map((item) => (
                      <Badge key={item.id} label={sourceLabels[item.source]} tone="neutral" />
                    ))}
                  </Row>
                  <Button title={extra.length === 1 ? 'Delete the copy' : `Delete ${extra.length} copies`} variant="secondary" size="sm" icon="trash-2" onPress={() => discard(extra.map((item) => item.id), 'Duplicate removed')} />
                </Surface>
              )
            })}
          </Stack>
        )}
      </DetailScreen>
      <ToastHost bottomOffset={24} />
    </View>
  )
}

function PendingCard({ transaction, onOpen, onConfirm, onEdit, onDiscard }: { transaction: Transaction; onOpen: () => void; onConfirm: () => void; onEdit: () => void; onDiscard: () => void }) {
  const palette = usePalette()
  const visual = transactionVisual(transaction)
  const category = getCategory(transaction.categoryId)
  const account = getAccount(transaction.accountId)
  const income = transaction.type === 'income'
  return (
    <Surface padding={0} layout={{ overflow: 'hidden' }} style={{ borderColor: withAlpha(palette.warning, 0.3) }}>
      <Pressable onPress={onOpen} pressedScale={0.99} layout={{ flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.lg }}>
        <HueIcon icon={visual.icon} hue={visual.hue} size={42} />
        <Stack gap={3} layout={{ flex: 1 }}>
          <Txt variant="bodyMedium" lines={1}>
            {transactionTitle(transaction)}
          </Txt>
          <Txt variant="footnote" tone="secondary" lines={1}>
            {`${category?.name ?? 'Uncategorized'} · ${account?.name ?? ''}`}
          </Txt>
          <Txt variant="caption" tone="tertiary" lines={1}>
            {`${sourceLabels[transaction.source]} · ${relativeDayLabel(transaction.occurredAt)} ${timeOfDay(transaction.occurredAt)} · ${paymentMethodLabels[transaction.paymentMethod]}`}
          </Txt>
        </Stack>
        <Amount value={income ? transaction.amount : -transaction.amount} signed={income} variant="headline" color={income ? palette.positive : palette.textPrimary} />
      </Pressable>
      {transaction.note.length > 0 && (
        <View layout={{ marginHorizontal: space.lg, marginBottom: space.md, padding: space.sm }} style={{ background: palette.surfaceSunken, cornerRadius: radius.sm }}>
          <Txt variant="caption" tone="secondary" lines={3}>
            {transaction.note}
          </Txt>
        </View>
      )}
      <Row gap={space.sm} layout={{ paddingHorizontal: space.lg, paddingBottom: space.lg }}>
        <Button title="Confirm" icon="check" size="sm" fill onPress={onConfirm} />
        <Button title="Edit" size="sm" variant="secondary" fill onPress={onEdit} />
        <Button title="Discard" size="sm" variant="ghost" onPress={onDiscard} />
      </Row>
    </Surface>
  )
}
