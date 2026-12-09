import { useMemo, useState } from 'react'
import { Calendar } from '../components/Calendar'
import { CategoryPicker } from '../components/CategoryPicker'
import { AmountField, Field, FormScreen, OptionRow, PickerRow, TextField } from '../components/Form'
import { categoryTrend } from '../data/analytics'
import { budgetHistory, deleteBudget, getBudget, getCategory, saveBudget } from '../data/entities'
import { endOfDay, monthName, shortDate, startOfDay } from '../domain/dates'
import { formatMoney } from '../domain/money'
import type { BudgetPeriod } from '../domain/types'
import { useAppNavigation, useParams } from '../navigation/types'
import { haptic } from '../platform/haptics'
import { space, usePalette } from '../theme'
import { BarChart } from '../ui/charts'
import { Button, Pressable, Row, Stack, Surface, Txt } from '../ui/primitives'
import { Sheet } from '../ui/Sheet'
import { showToast } from '../ui/Toast'

export function BudgetEditScreen() {
  const navigation = useAppNavigation()
  const params = useParams('BudgetEdit')
  const palette = usePalette()
  const existing = useMemo(() => (params?.id === undefined ? undefined : getBudget(params.id)), [params?.id])
  const [categoryId, setCategoryId] = useState<string | null>(existing?.categoryId ?? params?.categoryId ?? null)
  const [name, setName] = useState(existing?.name ?? '')
  const [nameTouched, setNameTouched] = useState(existing !== undefined)
  const [amount, setAmount] = useState<number | undefined>(existing?.amount)
  const [amountRevision, setAmountRevision] = useState(0)
  const [period, setPeriod] = useState<BudgetPeriod>(existing?.period ?? 'monthly')
  const [startDate, setStartDate] = useState<number | null>(existing?.startDate ?? null)
  const [endDate, setEndDate] = useState<number | null>(existing?.endDate ?? null)
  const [alertAt, setAlertAt] = useState(existing?.alertAt ?? 0.8)
  const [sheet, setSheet] = useState<'category' | 'start' | 'end' | 'delete' | undefined>(undefined)
  const [error, setError] = useState<string | undefined>(undefined)

  const category = getCategory(categoryId)
  const defaultName = categoryId === null ? (period === 'weekly' ? 'Weekly spending' : 'Monthly spending') : (category?.name ?? 'Budget')
  const average = useMemo(() => {
    if (categoryId === null) return undefined
    const trend = categoryTrend(categoryId, 3)
    return trend.reduce((sum, point) => sum + point.amount, 0) / Math.max(1, trend.length)
  }, [categoryId])
  const history = useMemo(() => (existing === undefined || existing.period === 'custom' ? [] : budgetHistory(existing, existing.period === 'weekly' ? 8 : 6)), [existing])
  const weekly = existing?.period === 'weekly'

  const save = () => {
    if (amount === undefined || amount <= 0) {
      setError('Enter a limit greater than zero.')
      haptic.error()
      return
    }
    try {
      saveBudget({ id: existing?.id, name: nameTouched && name.trim().length > 0 ? name : defaultName, categoryId, amount, period, startDate: period === 'custom' ? startDate : null, endDate: period === 'custom' ? endDate : null, alertAt })
      haptic.success()
      showToast({ message: existing === undefined ? 'Budget created' : 'Budget updated', icon: 'target', tone: 'positive' })
      navigation.goBack()
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : String(problem))
      haptic.error()
    }
  }

  return (
    <FormScreen
      title={existing === undefined ? 'New budget' : 'Edit budget'}
      onClose={() => navigation.goBack()}
      onSave={save}
      overlays={
        <>
          <Sheet visible={sheet === 'category'} title="Budget for" onClose={() => setSheet(undefined)} height={600}>
            <Stack gap={space.md}>
              <Pressable
                onPress={() => {
                  setCategoryId(null)
                  setSheet(undefined)
                }}
                layout={{ padding: space.md }}
                style={{ background: categoryId === null ? palette.accentSoft : palette.surface, cornerRadius: 14 }}
              >
                <Txt variant="bodyMedium" lines={1}>
                  All spending
                </Txt>
                <Txt variant="caption" tone="secondary" lines={1}>
                  One limit across every expense category
                </Txt>
              </Pressable>
              <CategoryPicker
                kind="expense"
                value={categoryId}
                onChange={(id) => {
                  setCategoryId(id)
                  setSheet(undefined)
                }}
              />
            </Stack>
          </Sheet>
          <Sheet visible={sheet === 'start' || sheet === 'end'} title={sheet === 'start' ? 'Starts' : 'Ends'} onClose={() => setSheet(undefined)} height={420}>
            <Calendar
              allowFuture
              value={(sheet === 'start' ? startDate : endDate) ?? Date.now()}
              rangeStart={sheet === 'end' ? (startDate ?? undefined) : undefined}
              onChange={(day) => {
                if (sheet === 'start') setStartDate(startOfDay(day))
                else setEndDate(endOfDay(day))
                setSheet(undefined)
              }}
            />
          </Sheet>
          <Sheet visible={sheet === 'delete'} title="Delete this budget?" onClose={() => setSheet(undefined)} height={200}>
            <Stack gap={space.lg}>
              <Txt variant="callout" tone="secondary">
                Your transactions are not affected.
              </Txt>
              <Row gap={space.sm}>
                <Button title="Cancel" variant="secondary" fill onPress={() => setSheet(undefined)} />
                <Button
                  title="Delete"
                  variant="destructive"
                  fill
                  onPress={() => {
                    if (existing !== undefined) deleteBudget(existing.id)
                    navigation.goBack()
                  }}
                />
              </Row>
            </Stack>
          </Sheet>
        </>
      }
    >
      <Field label="Applies to">
        <PickerRow icon={category?.icon ?? 'layers'} label="Category" value={category?.name ?? 'All spending'} onPress={() => setSheet('category')} />
      </Field>

      <Field label="Limit" hint={average !== undefined && average > 0 ? `You averaged ${formatMoney(Math.round(average), { decimals: 'never' })} a month here over the last 3 months.` : undefined}>
        <AmountField value={amount} onChange={setAmount} revision={amountRevision} />
        {average !== undefined && average > 0 && (
          <Row gap={space.xs}>
            {[0.9, 1, 1.1].map((factor) => {
              const value = Math.round((average * factor) / 50000) * 50000
              return (
                <Button
                  key={factor}
                  title={formatMoney(value, { decimals: 'never' })}
                  size="sm"
                  variant="tonal"
                  onPress={() => {
                    setAmount(value)
                    setAmountRevision((current) => current + 1)
                  }}
                />
              )
            })}
          </Row>
        )}
      </Field>

      <Field label="Period">
        <OptionRow
          value={period}
          onChange={setPeriod}
          options={[
            { value: 'monthly', label: 'Monthly' },
            { value: 'weekly', label: 'Weekly' },
            { value: 'custom', label: 'Custom dates' },
          ]}
        />
        {period === 'custom' && (
          <Row gap={space.sm}>
            <Button title={startDate === null ? 'Start date' : shortDate(startDate)} variant="secondary" icon="calendar" fill onPress={() => setSheet('start')} />
            <Button title={endDate === null ? 'End date' : shortDate(endDate)} variant="secondary" icon="calendar" fill onPress={() => setSheet('end')} />
          </Row>
        )}
      </Field>

      <Field label="Warn me at" hint="Daybook warns you once when spending crosses this share of the limit.">
        <OptionRow
          value={alertAt}
          onChange={setAlertAt}
          options={[
            { value: 0.5, label: '50%' },
            { value: 0.75, label: '75%' },
            { value: 0.8, label: '80%' },
            { value: 0.9, label: '90%' },
            { value: 1, label: '100%' },
          ]}
        />
      </Field>

      <Field label="Name">
        <TextField
          value={name}
          placeholder={defaultName}
          onChange={(text) => {
            setName(text)
            setNameTouched(true)
          }}
        />
      </Field>

      {history.length > 0 && (
        <Surface padding={space.lg} layout={{ gap: space.md }}>
          <Txt variant="headline" lines={1}>
            {weekly ? 'Past weeks' : 'Past months'}
          </Txt>
          <BarChart
            data={history.map((point) => ({ key: point.start, label: weekly ? `${new Date(point.start).getDate()}/${new Date(point.start).getMonth() + 1}` : monthName(point.start, true), value: point.spent, color: point.spent > point.limit ? palette.negative : undefined }))}
            average={existing?.amount}
            averageLabel="Limit"
            accessibilityLabel={weekly ? 'Spending against this budget in past weeks' : 'Spending against this budget in past months'}
            showValues={!weekly}
            height={150}
          />
          <Txt variant="caption" tone="tertiary">
            {`The line is your limit. ${history.filter((point) => point.spent > point.limit).length} of ${history.length} ${weekly ? 'weeks' : 'months'} went over.`}
          </Txt>
        </Surface>
      )}

      {error !== undefined && (
        <Txt variant="footnote" tone="negative">
          {error}
        </Txt>
      )}
      {existing !== undefined && <Button title="Delete budget" variant="ghost" icon="trash-2" onPress={() => setSheet('delete')} />}
    </FormScreen>
  )
}
