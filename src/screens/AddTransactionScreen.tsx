import { useEffect, useMemo, useRef, useState } from 'react'
import { Keyboard, ScrollView, ScrollViewContent, TextInput, View, useKeyboardInset, useSafeAreaInsets, type TextInputRef } from 'nitro-ui-renderer'
import { HorizontalStrip } from '../components/HorizontalStrip'
import { Calendar } from '../components/Calendar'
import { TimePicker } from '../components/TimePicker'
import { CategoryPicker } from '../components/CategoryPicker'
import { getCategory, listAccounts } from '../data/entities'
import { createTransaction, findLikelyDuplicate, getTransaction, learnCategory, recentMerchants, suggestCategoryFor, updateTransaction, type TransactionDraft } from '../data/transactions'
import { addDays, isSameDay, shortDate, startOfDay, timeOfDay } from '../domain/dates'
import { formatMoney, getActiveCurrency } from '../domain/money'
import { paymentMethodIcons, paymentMethodLabels, type Account, type PaymentMethod, type Transaction, type TransactionType } from '../domain/types'
import { useAppNavigation, useParams } from '../navigation/types'
import { haptic } from '../platform/haptics'
import { radius, space, usePalette, withAlpha } from '../theme'
import { Badge, Button, Chip, HueIcon, Icon, IconButton, Pressable, Row, Segmented, Stack, Switch, Txt } from '../ui/primitives'
import { Sheet } from '../ui/Sheet'
import { showToast } from '../ui/Toast'

const methodsByKind: Record<Account['kind'], PaymentMethod> = { bank: 'upi', credit_card: 'credit_card', wallet: 'wallet', cash: 'cash' }
const allMethods: PaymentMethod[] = ['upi', 'credit_card', 'debit_card', 'bank_transfer', 'cash', 'wallet', 'other']

function amountTextFromPaise(paise: number): string {
  const rupees = Math.floor(paise / 100)
  const fraction = paise % 100
  return fraction === 0 ? String(rupees) : `${rupees}.${String(fraction).padStart(2, '0').replace(/0$/, '')}`
}

function paiseFromText(text: string): number {
  if (text.length === 0) return 0
  const [whole = '0', fraction = ''] = text.split('.')
  return Number(whole) * 100 + Number(fraction.padEnd(2, '0').slice(0, 2))
}

/** Groups the integer part with the active currency's separators while typing. */
function displayAmount(text: string): string {
  const [whole = '0', fraction] = text.length === 0 ? ['0'] : text.split('.')
  const grouped = formatMoney(Number(whole) * 100, { bare: true, decimals: 'never' })
  return fraction === undefined ? grouped : `${grouped}.${fraction}`
}

export function AddTransactionScreen() {
  const palette = usePalette()
  const insets = useSafeAreaInsets()
  const keyboardInset = useKeyboardInset()
  const navigation = useAppNavigation()
  const params = useParams('AddTransaction')
  const existing = useMemo<Transaction | undefined>(() => (params?.id === undefined ? undefined : getTransaction(params.id)), [params?.id])
  const prefill = params?.prefill
  const accounts = useMemo(() => listAccounts(), [])

  const [type, setType] = useState<TransactionType>(existing?.type ?? prefill?.type ?? 'expense')
  const [amountText, setAmountText] = useState(() => (existing !== undefined ? amountTextFromPaise(existing.amount) : prefill?.amount !== undefined ? amountTextFromPaise(prefill.amount) : ''))
  const [merchant, setMerchant] = useState(existing?.merchant ?? prefill?.merchant ?? '')
  const [note, setNote] = useState(existing?.note ?? prefill?.note ?? '')
  const [tagsText, setTagsText] = useState(existing?.tags.join(', ') ?? prefill?.tags?.join(', ') ?? '')
  const [categoryId, setCategoryId] = useState<string | null>(existing?.categoryId ?? prefill?.categoryId ?? null)
  const [categoryChosen, setCategoryChosen] = useState(existing !== undefined || prefill?.categoryId !== undefined)
  const [accountId, setAccountId] = useState(existing?.accountId ?? prefill?.accountId ?? accounts[0]?.id ?? '')
  const [toAccountId, setToAccountId] = useState<string | null>(existing?.toAccountId ?? accounts[1]?.id ?? null)
  const [method, setMethod] = useState<PaymentMethod>(existing?.paymentMethod ?? prefill?.paymentMethod ?? methodsByKind[accounts.find((account) => account.id === accountId)?.kind ?? 'bank'])
  const [occurredAt, setOccurredAt] = useState(existing?.occurredAt ?? prefill?.occurredAt ?? Date.now())
  const [reimbursable, setReimbursable] = useState(existing?.reimbursable ?? false)
  const [sheet, setSheet] = useState<'category' | 'date' | 'time' | undefined>(undefined)
  const [duplicate, setDuplicate] = useState<Transaction | undefined>(undefined)
  const [error, setError] = useState<string | undefined>(undefined)
  const [keypad, setKeypad] = useState(existing === undefined && prefill?.amount === undefined)
  const merchantInput = useRef<TextInputRef | null>(null)

  const amount = paiseFromText(amountText)
  const suggestion = useMemo(() => (type === 'transfer' || merchant.trim().length < 2 ? undefined : suggestCategoryFor({ merchant, note, type })), [merchant, note, type])
  const recents = useMemo(() => (type === 'transfer' ? [] : recentMerchants(type, 10)), [type])

  // Follow the suggestion until the user picks a category themselves.
  useEffect(() => {
    if (categoryChosen) return
    if (suggestion !== undefined) setCategoryId(suggestion.categoryId)
    else if (type === 'income') setCategoryId('other_income')
    else if (type === 'expense') setCategoryId(null)
  }, [suggestion, categoryChosen, type])

  useEffect(() => {
    if (keyboardInset > 0) setKeypad(false)
  }, [keyboardInset])

  const category = getCategory(categoryId)
  const title = existing !== undefined ? 'Edit transaction' : type === 'income' ? 'New income' : type === 'transfer' ? 'New transfer' : 'New expense'

  const press = (key: string) => {
    setError(undefined)
    setDuplicate(undefined)
    setAmountText((current) => {
      if (key === 'back') return current.slice(0, -1)
      if (key === '.') return current.includes('.') ? current : current.length === 0 ? '0.' : `${current}.`
      const [whole = '', fraction] = current.split('.')
      if (fraction !== undefined && fraction.length >= 2) return current
      if (fraction === undefined && whole.length >= 10) return current
      if (current === '0') return key === '0' ? current : key
      return current + key
    })
  }

  const save = (allowDuplicate = false) => {
    const account = accounts.find((item) => item.id === accountId)
    if (amount <= 0) {
      setError('Enter an amount.')
      haptic.error()
      setKeypad(true)
      return
    }
    if (account === undefined) {
      setError('Add an account in Settings first.')
      return
    }
    if (type === 'expense' && categoryId === null) {
      setError('Choose a category.')
      setSheet('category')
      return
    }
    const draft: TransactionDraft = {
      type,
      amount,
      categoryId: type === 'transfer' ? null : categoryId,
      accountId,
      toAccountId: type === 'transfer' ? toAccountId : null,
      // A time picked later than now (closing the time sheet early) is saved as now.
      occurredAt: Math.min(occurredAt, Date.now()),
      merchant: merchant.trim(),
      note: note.trim(),
      tags: tagsText
        .split(',')
        .map((tag) => tag.trim().toLowerCase())
        .filter((tag) => tag.length > 0),
      paymentMethod: type === 'transfer' ? 'bank_transfer' : method,
      source: existing?.source ?? prefill?.source ?? 'manual',
      status: 'confirmed',
      reimbursable: type === 'expense' && reimbursable,
      receiptPath: existing?.receiptPath ?? prefill?.receiptPath ?? null,
      externalRef: existing?.externalRef ?? prefill?.externalRef ?? null,
      isSample: existing?.isSample ?? false,
    }
    try {
      if (existing === undefined) {
        if (!allowDuplicate) {
          const match = findLikelyDuplicate({ amount, type, occurredAt, merchant: draft.merchant, accountId, externalRef: draft.externalRef })
          if (match !== undefined) {
            setDuplicate(match)
            haptic.warning()
            return
          }
        }
        createTransaction(draft)
        if (categoryChosen && draft.categoryId !== null && draft.merchant.length > 0 && suggestion?.categoryId !== draft.categoryId) learnCategory(draft.merchant, draft.categoryId)
      } else {
        updateTransaction(existing.id, draft)
      }
      haptic.success()
      showToast({ message: existing === undefined ? `${type === 'income' ? 'Income' : type === 'transfer' ? 'Transfer' : 'Expense'} of ${formatMoney(amount)} saved` : 'Changes saved', icon: 'circle-check', tone: 'positive' })
      navigation.goBack()
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : String(problem))
      haptic.error()
    }
  }

  const accent = type === 'income' ? palette.positive : type === 'transfer' ? palette.info : palette.textPrimary

  return (
    <View layout={{ flex: 1 }} style={{ background: palette.canvas }}>
      <Row justify="space-between" layout={{ paddingHorizontal: space.lg, paddingTop: space.lg, paddingBottom: space.sm }}>
        <IconButton name="x" onPress={() => navigation.goBack()} />
        <Txt variant="headline" lines={1}>
          {title}
        </Txt>
        <Button title="Save" size="sm" onPress={() => save()} />
      </Row>
      {existing === undefined && (
        <Segmented
          layout={{ marginHorizontal: space.lg, marginTop: space.xs }}
          value={type}
          onChange={(next) => {
            setType(next)
            setCategoryChosen(false)
          }}
          options={[
            { value: 'expense', label: 'Expense' },
            { value: 'income', label: 'Income' },
            { value: 'transfer', label: 'Transfer' },
          ]}
        />
      )}
      <Pressable
        onPress={() => {
          void Keyboard.dismiss()
          setKeypad(true)
        }}
        pressedScale={0.98}
        haptic={false}
        layout={{ alignItems: 'center', paddingVertical: space.xl, gap: space.xs }}
      >
        <Row gap={4} align="flex-start">
          <Txt variant="title2" color={amount > 0 ? accent : palette.textTertiary} layout={{ marginTop: 8 }} lines={1}>
            {getActiveCurrency().symbol.trim()}
          </Txt>
          <Txt variant="hero" size={52} tabular color={amount > 0 ? accent : palette.textTertiary} lines={1}>
            {displayAmount(amountText)}
          </Txt>
          {keypad && <View layout={{ width: 2, height: 46, marginTop: 6 }} style={{ background: palette.accent, cornerRadius: 1 }} />}
        </Row>
        {error !== undefined ? (
          <Txt variant="footnote" tone="negative" lines={1}>
            {error}
          </Txt>
        ) : (
          <Txt variant="footnote" tone="tertiary" lines={1}>
            {keypad ? 'Type an amount' : 'Tap to edit the amount'}
          </Txt>
        )}
      </Pressable>

      <ScrollView showsVerticalScrollIndicator={false}>
        <ScrollViewContent layout={{ paddingHorizontal: space.lg, paddingBottom: (keypad ? 0 : keyboardInset) + insets.bottom + 40, gap: space.lg }}>
          {duplicate !== undefined && (
            <View layout={{ padding: space.md, gap: space.sm, borderWidth: 1 }} style={{ background: palette.warningSoft, borderColor: withAlpha(palette.warning, 0.4), cornerRadius: radius.md }}>
              <Row gap={space.sm}>
                <Icon name="triangle-alert" size={18} color={palette.warning} />
                <Txt variant="callout" layout={{ flex: 1 }}>
                  {`Looks like a duplicate of ${duplicate.merchant.length > 0 ? duplicate.merchant : 'an existing entry'} · ${formatMoney(duplicate.amount)} on ${shortDate(duplicate.occurredAt)}`}
                </Txt>
              </Row>
              <Row gap={space.sm}>
                <Button title="Save anyway" size="sm" variant="secondary" onPress={() => save(true)} />
                <Button title="Cancel" size="sm" variant="ghost" onPress={() => navigation.goBack()} />
              </Row>
            </View>
          )}

          {type !== 'transfer' && (
            <Field label={type === 'income' ? 'Received from' : 'Paid to'}>
              <TextInput ref={merchantInput} defaultValue={merchant} placeholder={type === 'income' ? 'Employer, client or person' : 'Merchant or person'} onTextChanged={(change) => setMerchant(change.text)} layout={{ height: 48, paddingHorizontal: space.md }} style={{ background: palette.surface, cornerRadius: radius.md }} />
              {recents.length > 0 && merchant.length === 0 && (
                <HorizontalStrip
                  height={32}
                  gap={space.xs}
                  layout={{ marginTop: space.sm }}
                  items={recents.map((recent) => ({
                    key: recent.merchant,
                    signature: `${recent.merchant}:${recent.categoryId ?? ''}`,
                    render: () => (
                      <Chip
                        size="sm"
                        label={recent.merchant}
                        onPress={() => {
                          merchantInput.current?.setText(recent.merchant)
                          setMerchant(recent.merchant)
                          if (recent.categoryId !== null) {
                            setCategoryId(recent.categoryId)
                            setCategoryChosen(true)
                          }
                        }}
                      />
                    ),
                  }))}
                />
              )}
            </Field>
          )}

          {type !== 'transfer' && (
            <Field label="Category">
              <Pressable onPress={() => setSheet('category')} pressedScale={0.98} layout={{ flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md }} style={{ background: palette.surface, cornerRadius: radius.md }}>
                {category === undefined ? (
                  <View layout={{ width: 36, height: 36, alignItems: 'center', justifyContent: 'center' }} style={{ background: palette.surfaceSunken, cornerRadius: 12 }}>
                    <Icon name="tag" size={18} color={palette.textTertiary} />
                  </View>
                ) : (
                  <HueIcon icon={category.icon} hue={category.hue} size={36} />
                )}
                <Stack gap={2} layout={{ flex: 1 }}>
                  <Txt variant="bodyMedium" tone={category === undefined ? 'tertiary' : 'primary'} lines={1}>
                    {category?.name ?? 'Choose a category'}
                  </Txt>
                  {!categoryChosen && suggestion !== undefined && (
                    <Txt variant="caption" tone="secondary" lines={2}>
                      {suggestion.reason}
                    </Txt>
                  )}
                </Stack>
                {!categoryChosen && suggestion !== undefined && <Badge label={suggestion.confidence >= 0.9 ? 'Learned' : 'Suggested'} icon="sparkles" />}
                <Icon name="chevron-right" size={16} color={palette.textTertiary} />
              </Pressable>
            </Field>
          )}

          <Field label={type === 'transfer' ? 'From' : type === 'income' ? 'Into' : 'Paid from'}>
            <AccountChips
              accounts={accounts}
              value={accountId}
              onChange={(id) => {
                setAccountId(id)
                const kind = accounts.find((account) => account.id === id)?.kind
                if (kind !== undefined) setMethod(methodsByKind[kind])
              }}
            />
          </Field>
          {type === 'transfer' && (
            <Field label="To">
              <AccountChips accounts={accounts.filter((account) => account.id !== accountId)} value={toAccountId ?? ''} onChange={setToAccountId} />
            </Field>
          )}

          {type !== 'transfer' && (
            <Field label="Payment method">
              <View layout={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
                {allMethods.map((item) => (
                  <Chip key={item} size="sm" icon={paymentMethodIcons[item]} label={paymentMethodLabels[item]} selected={method === item} onPress={() => setMethod(item)} />
                ))}
              </View>
            </Field>
          )}

          <Field label="When">
            <Row gap={space.xs} layout={{ flexWrap: 'wrap' }}>
              <Chip size="sm" label="Today" selected={isSameDay(occurredAt, Date.now())} onPress={() => setOccurredAt(Date.now())} />
              <Chip size="sm" label="Yesterday" selected={isSameDay(occurredAt, addDays(Date.now(), -1))} onPress={() => setOccurredAt(addDays(Date.now(), -1))} />
              <Chip size="sm" icon="calendar" label={isSameDay(occurredAt, Date.now()) || isSameDay(occurredAt, addDays(Date.now(), -1)) ? 'Pick date' : shortDate(occurredAt)} selected={!isSameDay(occurredAt, Date.now()) && !isSameDay(occurredAt, addDays(Date.now(), -1))} onPress={() => setSheet('date')} />
              <Chip size="sm" icon="clock" label={timeOfDay(occurredAt)} onPress={() => setSheet('time')} />
            </Row>
          </Field>

          <Field label="Note">
            <TextInput defaultValue={note} placeholder="What was it for?" onTextChanged={(change) => setNote(change.text)} layout={{ height: 48, paddingHorizontal: space.md }} style={{ background: palette.surface, cornerRadius: radius.md }} />
          </Field>
          <Field label="Tags">
            <TextInput defaultValue={tagsText} placeholder="work, trip-goa (comma separated)" onTextChanged={(change) => setTagsText(change.text)} layout={{ height: 48, paddingHorizontal: space.md }} style={{ background: palette.surface, cornerRadius: radius.md }} />
          </Field>
          {type === 'expense' && (
            <Row layout={{ padding: space.md }} style={{ background: palette.surface, cornerRadius: radius.md }}>
              <Icon name="undo-2" size={18} color={palette.info} />
              <Stack gap={2} layout={{ flex: 1 }}>
                <Txt variant="bodyMedium" lines={1}>
                  Reimbursable
                </Txt>
                <Txt variant="caption" tone="secondary" lines={1}>
                  Track money you expect to get back
                </Txt>
              </Stack>
              <Switch value={reimbursable} onChange={setReimbursable} />
            </Row>
          )}
        </ScrollViewContent>
      </ScrollView>

      {keypad && <Keypad onKey={press} onDone={() => save()} insetBottom={insets.bottom} canSave={amount > 0} />}

      <Sheet visible={sheet === 'category'} title="Category" onClose={() => setSheet(undefined)} height={560}>
        <CategoryPicker
          kind={type === 'income' ? 'income' : 'expense'}
          value={categoryId}
          suggestedId={suggestion?.categoryId}
          onChange={(id) => {
            setCategoryId(id)
            setCategoryChosen(true)
            setSheet(undefined)
            setError(undefined)
          }}
        />
      </Sheet>
      <Sheet visible={sheet === 'time'} title="Time" onClose={() => setSheet(undefined)} height={380}>
        <Stack gap={space.lg}>
          <TimePicker value={occurredAt} onChange={setOccurredAt} />
          {occurredAt > Date.now() && (
            <Txt variant="caption" tone="warning" align="center">
              That time hasn’t happened yet today.
            </Txt>
          )}
          <Button title="Done" disabled={occurredAt > Date.now()} onPress={() => setSheet(undefined)} />
        </Stack>
      </Sheet>
      <Sheet visible={sheet === 'date'} title="Date" onClose={() => setSheet(undefined)} height={420}>
        <Calendar
          value={occurredAt}
          onChange={(day) => {
            // Keep the time of day; past days default to midday so they sort sensibly.
            const time = isSameDay(day, Date.now()) ? Date.now() : startOfDay(day) + (occurredAt - startOfDay(occurredAt))
            setOccurredAt(Math.min(time, Date.now()))
            setSheet(undefined)
          }}
        />
      </Sheet>
    </View>
  )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <Stack gap={space.sm}>
      <Txt variant="caption" tone="secondary" lines={1}>
        {label.toUpperCase()}
      </Txt>
      {children}
    </Stack>
  )
}

function AccountChips({ accounts, value, onChange }: { accounts: Account[]; value: string; onChange: (id: string) => void }) {
  return (
    <View layout={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
      {accounts.map((account) => (
        <Chip key={account.id} size="sm" label={account.name} icon={account.kind === 'credit_card' ? 'credit-card' : account.kind === 'wallet' ? 'wallet' : account.kind === 'cash' ? 'banknote' : 'landmark'} selected={account.id === value} onPress={() => onChange(account.id)} />
      ))}
    </View>
  )
}

const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', 'back']

function Keypad({ onKey, onDone, insetBottom, canSave }: { onKey: (key: string) => void; onDone: () => void; insetBottom: number; canSave: boolean }) {
  const palette = usePalette()
  return (
    <View layout={{ paddingHorizontal: space.md, paddingTop: space.sm, paddingBottom: insetBottom + space.sm, gap: space.sm }} style={{ background: palette.surface, cornerRadius: radius.xl, maskedCorners: ['topLeft', 'topRight'] }}>
      <View layout={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        {keys.map((key) => (
          <View key={key} layout={{ width: '33.333%', padding: 3 }}>
            <Pressable onPress={() => onKey(key)} haptic="light" pressedScale={0.94} layout={{ height: 52, alignItems: 'center', justifyContent: 'center' }} style={{ background: palette.surfaceRaised, cornerRadius: radius.md }}>
              {key === 'back' ? (
                <Icon name="chevron-left" size={24} color={palette.textPrimary} />
              ) : (
                <Txt variant="title2" tabular weight="medium" lines={1}>
                  {key}
                </Txt>
              )}
            </Pressable>
          </View>
        ))}
      </View>
      <Button title={canSave ? 'Save' : 'Enter an amount'} size="lg" disabled={!canSave} onPress={onDone} layout={{ marginHorizontal: 3 }} />
    </View>
  )
}
