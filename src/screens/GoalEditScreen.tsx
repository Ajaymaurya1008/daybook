import { useMemo, useState } from 'react'
import { Calendar } from '../components/Calendar'
import { AmountField, Field, FormScreen, HuePicker, IconPicker, PickerRow, TextField } from '../components/Form'
import { deleteGoal, getGoalProgress, saveGoal } from '../data/entities'
import { endOfDay, longDate } from '../domain/dates'
import { useAppNavigation, useParams } from '../navigation/types'
import { haptic } from '../platform/haptics'
import { space, type CategoryHue } from '../theme'
import type { IconName } from '../ui/icons'
import { Button, HueIcon, Row, Stack, Txt } from '../ui/primitives'
import { Sheet } from '../ui/Sheet'
import { showToast } from '../ui/Toast'

export function GoalEditScreen() {
  const navigation = useAppNavigation()
  const params = useParams('GoalEdit')
  const existing = useMemo(() => (params?.id === undefined ? undefined : getGoalProgress(params.id)?.goal), [params?.id])
  const [name, setName] = useState(existing?.name ?? '')
  const [icon, setIcon] = useState<IconName>(existing?.icon ?? 'piggy-bank')
  const [hue, setHue] = useState<CategoryHue>(existing?.hue ?? 'mint')
  const [target, setTarget] = useState<number | undefined>(existing?.targetAmount)
  const [targetDate, setTargetDate] = useState<number | null>(existing?.targetDate ?? null)
  const [sheet, setSheet] = useState<'date' | 'delete' | undefined>(undefined)
  const [error, setError] = useState<string | undefined>(undefined)

  const save = () => {
    if (name.trim().length === 0) return setError('Give the goal a name.')
    if (target === undefined || target <= 0) return setError('Enter a target amount.')
    try {
      const id = saveGoal({ id: existing?.id, name, icon, hue, targetAmount: target, targetDate })
      haptic.success()
      showToast({ message: existing === undefined ? 'Goal created' : 'Goal updated', icon: 'piggy-bank', tone: 'positive' })
      navigation.goBack()
      if (existing === undefined) navigation.navigate('GoalDetail', { id })
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : String(problem))
    }
  }

  return (
    <FormScreen
      title={existing === undefined ? 'New goal' : 'Edit goal'}
      onClose={() => navigation.goBack()}
      onSave={save}
      overlays={
        <>
          <Sheet visible={sheet === 'date'} title="Target date" onClose={() => setSheet(undefined)} height={420}>
            <Calendar
              allowFuture
              value={targetDate ?? Date.now()}
              onChange={(day) => {
                setTargetDate(endOfDay(day))
                setSheet(undefined)
              }}
            />
          </Sheet>
          <Sheet visible={sheet === 'delete'} title="Delete this goal?" onClose={() => setSheet(undefined)} height={210}>
            <Stack gap={space.lg}>
              <Txt variant="callout" tone="secondary">
                Its contribution history is deleted too. Account balances are not affected.
              </Txt>
              <Row gap={space.sm}>
                <Button title="Cancel" variant="secondary" fill onPress={() => setSheet(undefined)} />
                <Button
                  title="Delete"
                  variant="destructive"
                  fill
                  onPress={() => {
                    if (existing !== undefined) deleteGoal(existing.id)
                    navigation.goBack()
                    navigation.goBack()
                  }}
                />
              </Row>
            </Stack>
          </Sheet>
        </>
      }
    >
      <Row layout={{ justifyContent: 'center', paddingVertical: space.sm }}>
        <HueIcon icon={icon} hue={hue} size={64} />
      </Row>
      <Field label="Name">
        <TextField value={name} placeholder="Emergency fund, Goa trip…" onChange={setName} />
      </Field>
      <Field label="Target">
        <AmountField value={target} onChange={setTarget} />
      </Field>
      <Field label="By when (optional)" hint="With a date, Daybook shows how much to set aside each month.">
        <PickerRow icon="calendar" label="Target date" value={targetDate === null ? 'None' : longDate(targetDate)} onPress={() => setSheet('date')} />
        {targetDate !== null && <Button title="Remove date" variant="ghost" size="sm" onPress={() => setTargetDate(null)} />}
      </Field>
      <Field label="Colour">
        <HuePicker value={hue} onChange={setHue} />
      </Field>
      <Field label="Icon">
        <IconPicker value={icon} hue={hue} onChange={setIcon} />
      </Field>
      {error !== undefined && (
        <Txt variant="footnote" tone="negative">
          {error}
        </Txt>
      )}
      {existing !== undefined && <Button title="Delete goal" variant="ghost" icon="trash-2" onPress={() => setSheet('delete')} />}
    </FormScreen>
  )
}
