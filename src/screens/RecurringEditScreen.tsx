import { useMemo, useState } from 'react'
import { Calendar } from '../components/Calendar'
import { CategoryPicker } from '../components/CategoryPicker'
import { AmountField, Field, FormScreen, OptionRow, PickerRow, TextField } from '../components/Form'
import { deleteRecurring, getAccount, getCategory, getRecurring, listAccounts, nextDueAfter, paymentForCycle, recurringHistory, saveRecurring } from '../data/entities'
import { markRecurringPaid, undoMarkRecurringPaid } from '../data/recurring'
import { addMonths, longDate, relativeDayLabel, startOfDay } from '../domain/dates'
import { dueLabel } from './RecurringScreen'
import { formatMoney } from '../domain/money'
import type { Cadence, RecurringStatus } from '../domain/types'
import { useAppNavigation, useParams } from '../navigation/types'
import { haptic } from '../platform/haptics'
import { space, usePalette } from '../theme'
import { Amount } from '../ui/Amount'
import { Button, Icon, Row, Stack, Surface, Switch, Txt } from '../ui/primitives'
import { Sheet } from '../ui/Sheet'
import { showToast } from '../ui/Toast'

export function RecurringEditScreen() {
  const navigation = useAppNavigation()
  const params = useParams('RecurringEdit')
  const palette = usePalette()
  const existing = useMemo(() => (params?.id === undefined ? undefined : getRecurring(params.id)), [params?.id])
  const accounts = useMemo(() => listAccounts(), [])
  const [name, setName] = useState(existing?.name ?? '')
  const [merchant, setMerchant] = useState(existing?.merchant ?? '')
  const [amount, setAmount] = useState<number | undefined>(existing?.amount)
  const [cadence, setCadence] = useState<Cadence>(existing?.cadence ?? 'monthly')
  const [nextDue, setNextDue] = useState(existing?.nextDue ?? addMonths(startOfDay(Date.now()), 1))
  const [categoryId, setCategoryId] = useState<string | null>(existing?.categoryId ?? 'bills')
  const [accountId, setAccountId] = useState<string | null>(existing?.accountId ?? accounts[0]?.id ?? null)
  const [isSubscription, setIsSubscription] = useState(existing?.isSubscription ?? false)
  const [remind, setRemind] = useState(existing?.remindDaysBefore ?? 1)
  const [status, setStatus] = useState<RecurringStatus>(existing?.status === 'suggested' || existing === undefined ? 'active' : existing.status)
  const [sheet, setSheet] = useState<'date' | 'category' | 'delete' | undefined>(undefined)
  const [error, setError] = useState<string | undefined>(undefined)
  const history = useMemo(() => (existing === undefined ? [] : recurringHistory(existing, 8)), [existing])
  const category = getCategory(categoryId)
  const paidThisCycle = useMemo(() => (existing === undefined || existing.status !== 'active' ? undefined : paymentForCycle(existing)), [existing])

  const markPaid = () => {
    if (existing === undefined) return
    try {
      const marked = markRecurringPaid(existing)
      haptic.success()
      showToast({
        message: `${marked.recordedId === null ? 'Marked paid' : `Recorded ${formatMoney(existing.amount, { decimals: 'never' })}`} · next on ${longDate(marked.nextDue)}`,
        icon: 'circle-check',
        tone: 'positive',
        action: { label: 'Undo', onPress: () => undoMarkRecurringPaid(existing.id, marked) },
      })
      navigation.goBack()
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : String(problem))
    }
  }

  const save = () => {
    if (name.trim().length === 0) return setError('Give it a name.')
    if (amount === undefined || amount <= 0) return setError('Enter the usual amount.')
    try {
      saveRecurring({ id: existing?.id, name, merchant: merchant.trim().length > 0 ? merchant : name, amount, categoryId, accountId, cadence, nextDue, isSubscription, status, remindDaysBefore: remind })
      haptic.success()
      showToast({ message: existing === undefined ? `${name.trim()} added` : 'Saved', icon: 'repeat', tone: 'positive' })
      navigation.goBack()
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : String(problem))
    }
  }

  return (
    <FormScreen
      title={existing === undefined ? 'New recurring' : existing.status === 'suggested' ? 'Confirm recurring' : 'Edit recurring'}
      onClose={() => navigation.goBack()}
      onSave={save}
      saveLabel={existing?.status === 'suggested' ? 'Track' : 'Save'}
      overlays={
        <>
          <Sheet visible={sheet === 'date'} title="Next payment" onClose={() => setSheet(undefined)} height={420}>
            <Calendar
              allowFuture
              value={nextDue}
              onChange={(day) => {
                setNextDue(startOfDay(day))
                setSheet(undefined)
              }}
            />
          </Sheet>
          <Sheet visible={sheet === 'category'} title="Category" onClose={() => setSheet(undefined)} height={560}>
            <CategoryPicker
              kind="expense"
              value={categoryId}
              onChange={(id) => {
                setCategoryId(id)
                if (id === 'subscriptions') setIsSubscription(true)
                setSheet(undefined)
              }}
            />
          </Sheet>
          <Sheet visible={sheet === 'delete'} title="Delete recurring payment?" onClose={() => setSheet(undefined)} height={200}>
            <Stack gap={space.lg}>
              <Txt variant="callout" tone="secondary">
                Past transactions stay. Only the schedule and reminders are removed.
              </Txt>
              <Row gap={space.sm}>
                <Button title="Cancel" variant="secondary" fill onPress={() => setSheet(undefined)} />
                <Button
                  title="Delete"
                  variant="destructive"
                  fill
                  onPress={() => {
                    if (existing !== undefined) deleteRecurring(existing.id)
                    navigation.goBack()
                  }}
                />
              </Row>
            </Stack>
          </Sheet>
        </>
      }
    >
      {existing !== undefined && existing.status === 'active' && (
        <Surface padding={space.lg} layout={{ gap: space.md }}>
          <Row gap={space.md}>
            <Icon name={paidThisCycle === undefined ? 'calendar-clock' : 'circle-check'} size={20} color={paidThisCycle === undefined ? palette.accent : palette.positive} />
            <Stack gap={2} layout={{ flex: 1 }}>
              <Txt variant="bodyMedium">{paidThisCycle === undefined ? `${dueLabel(existing.nextDue)} · ${longDate(existing.nextDue)}` : `Paid ${relativeDayLabel(paidThisCycle.occurredAt).toLowerCase()}`}</Txt>
              <Txt variant="caption" tone="secondary">
                {paidThisCycle === undefined
                  ? `Records ${formatMoney(existing.amount, { decimals: 'never' })} from ${getAccount(existing.accountId)?.name ?? 'your first account'} and moves the next payment to ${longDate(nextDueAfter(existing.nextDue, existing.cadence))}. Already logged it? Daybook finds payments to this merchant on its own.`
                  : `Found a ${formatMoney(paidThisCycle.amount, { decimals: 'never' })} payment for this instalment.`}
              </Txt>
            </Stack>
          </Row>
          <Button title={paidThisCycle === undefined ? 'Mark as paid' : 'Move to next due date'} icon="check" variant={paidThisCycle === undefined ? 'primary' : 'secondary'} onPress={markPaid} />
        </Surface>
      )}
      <Field label="Name">
        <TextField value={name} placeholder="Rent, Netflix, Car EMI…" onChange={setName} />
      </Field>
      <Field label="Usual amount">
        <AmountField value={amount} onChange={setAmount} />
      </Field>
      <Field label="Repeats">
        <OptionRow
          value={cadence}
          onChange={setCadence}
          options={[
            { value: 'weekly', label: 'Weekly' },
            { value: 'monthly', label: 'Monthly' },
            { value: 'quarterly', label: 'Quarterly' },
            { value: 'yearly', label: 'Yearly' },
          ]}
        />
      </Field>
      <Field label="Schedule">
        <PickerRow icon="calendar" label="Next payment" value={longDate(nextDue)} onPress={() => setSheet('date')} />
        <PickerRow icon={category?.icon ?? 'tag'} label="Category" value={category?.name ?? 'None'} onPress={() => setSheet('category')} />
      </Field>
      <Field label="Paid from">
        <OptionRow value={accountId ?? ''} onChange={(id) => setAccountId(id)} options={accounts.map((account) => ({ value: account.id, label: account.name }))} />
      </Field>
      <Field label="Remind me">
        <OptionRow
          value={remind}
          onChange={setRemind}
          options={[
            { value: 0, label: 'On the day' },
            { value: 1, label: '1 day before' },
            { value: 3, label: '3 days before' },
            { value: 7, label: 'A week before' },
          ]}
        />
      </Field>
      <Surface padding={space.md} layout={{ gap: space.md }}>
        <Row>
          <Stack gap={2} layout={{ flex: 1 }}>
            <Txt variant="bodyMedium" lines={1}>
              Subscription
            </Txt>
            <Txt variant="caption" tone="secondary" lines={1}>
              Counted in your subscriptions total
            </Txt>
          </Stack>
          <Switch value={isSubscription} onChange={setIsSubscription} />
        </Row>
        {existing !== undefined && existing.status !== 'suggested' && (
          <Row>
            <Stack gap={2} layout={{ flex: 1 }}>
              <Txt variant="bodyMedium" lines={1}>
                Paused
              </Txt>
              <Txt variant="caption" tone="secondary" lines={1}>
                No reminders while paused
              </Txt>
            </Stack>
            <Switch value={status === 'paused'} onChange={(value) => setStatus(value ? 'paused' : 'active')} />
          </Row>
        )}
      </Surface>
      <Field label="Merchant to match (optional)" hint="Past payments to this merchant appear in the history below.">
        <TextField value={merchant} placeholder={name.length > 0 ? name : 'Same as name'} onChange={setMerchant} />
      </Field>

      {history.length > 0 && (
        <Field label="Recent payments">
          <Surface padding={0} layout={{ overflow: 'hidden' }}>
            {history.map((payment) => (
              <Row key={payment.id} layout={{ paddingHorizontal: space.lg, paddingVertical: space.md }}>
                <Txt variant="callout" tone="secondary" layout={{ flex: 1 }} lines={1}>
                  {relativeDayLabel(payment.occurredAt)}
                </Txt>
                <Amount value={payment.amount} variant="callout" color={amount !== undefined && Math.abs(payment.amount - amount) > amount * 0.1 ? palette.warning : undefined} />
              </Row>
            ))}
          </Surface>
          {amount !== undefined && history.some((payment) => Math.abs(payment.amount - amount) > amount * 0.1) && (
            <Txt variant="caption" tone="warning">
              {`Highlighted payments differ from ${formatMoney(amount)} by more than 10%.`}
            </Txt>
          )}
        </Field>
      )}
      {error !== undefined && (
        <Txt variant="footnote" tone="negative">
          {error}
        </Txt>
      )}
      {existing !== undefined && <Button title="Delete" variant="ghost" icon="trash-2" onPress={() => setSheet('delete')} />}
    </FormScreen>
  )
}
