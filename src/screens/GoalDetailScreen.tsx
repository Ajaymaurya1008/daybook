import { useEffect, useMemo, useState } from 'react'
import { View } from 'nitro-ui-renderer'
import { AmountField, Field, OptionRow, TextField } from '../components/Form'
import { DetailScreen } from '../components/Screen'
import { useTablesVersion } from '../data/db'
import { addContribution, deleteContribution, getGoalProgress, listContributions } from '../data/entities'
import { relativeDayLabel } from '../domain/dates'
import { formatMoney, percent } from '../domain/money'
import { useAppNavigation, useParams } from '../navigation/types'
import { haptic } from '../platform/haptics'
import { space, usePalette, useTheme } from '../theme'
import { Amount } from '../ui/Amount'
import { Button, EmptyState, HueIcon, IconButton, ProgressBar, Row, SectionHeader, Stack, Surface, Txt } from '../ui/primitives'
import { Sheet } from '../ui/Sheet'
import { showToast, ToastHost } from '../ui/Toast'
import { goalForecast } from './GoalsScreen'

export function GoalDetailScreen() {
  const { id } = useParams('GoalDetail')
  const navigation = useAppNavigation()
  const theme = useTheme()
  const palette = usePalette()
  const version = useTablesVersion(['goals'])
  const data = useMemo(
    () => ({ progress: getGoalProgress(id), contributions: listContributions(id) }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [id, version],
  )
  const [sheet, setSheet] = useState<'add' | undefined>(undefined)
  const [direction, setDirection] = useState<'add' | 'withdraw'>('add')
  const [amount, setAmount] = useState<number | undefined>(undefined)
  const [note, setNote] = useState('')
  const [revision, setRevision] = useState(0)

  useEffect(() => {
    if (data.progress !== undefined) navigation.setOptions({ title: data.progress.goal.name })
  }, [data.progress, navigation])

  if (data.progress === undefined) {
    return (
      <DetailScreen>
        <EmptyState icon="piggy-bank" title="Goal not found" message="It may have been deleted." />
      </DetailScreen>
    )
  }
  const { goal, saved, ratio } = data.progress
  const color = theme.hue(goal.hue)
  const remaining = Math.max(0, goal.targetAmount - saved)

  const openSheet = (next: 'add' | 'withdraw') => {
    setDirection(next)
    setAmount(undefined)
    setNote('')
    setRevision((value) => value + 1)
    setSheet('add')
  }

  const submit = () => {
    if (amount === undefined || amount <= 0) return
    if (direction === 'withdraw' && amount > saved) {
      showToast({ message: `Only ${formatMoney(saved)} is saved in this goal`, icon: 'triangle-alert', tone: 'negative' })
      return
    }
    addContribution(goal.id, direction === 'add' ? amount : -amount, Date.now(), note.trim())
    haptic.success()
    setSheet(undefined)
    const reached = direction === 'add' && saved < goal.targetAmount && saved + amount >= goal.targetAmount
    showToast({ message: reached ? `${goal.name} reached!` : direction === 'add' ? `Added ${formatMoney(amount)}` : `Withdrew ${formatMoney(amount)}`, icon: reached ? 'sparkles' : 'piggy-bank', tone: 'positive' })
  }

  return (
    <View layout={{ flex: 1 }}>
      <DetailScreen>
        <Stack gap={space.md} layout={{ alignItems: 'center', paddingTop: space.sm }}>
          <HueIcon icon={goal.icon} hue={goal.hue} size={64} />
          <Amount value={saved} variant="display" decimals="never" animated />
          <Txt variant="subhead" tone="secondary" lines={1}>
            {`of ${formatMoney(goal.targetAmount, { decimals: 'never' })} · ${percent(Math.min(1, ratio))}`}
          </Txt>
          <View layout={{ alignSelf: 'stretch' }}>
            <ProgressBar ratio={ratio} color={color} height={12} />
          </View>
          <Txt variant="footnote" tone={ratio >= 1 ? 'positive' : 'secondary'} align="center">
            {ratio >= 1 ? 'Goal reached. Nicely done.' : `${formatMoney(remaining, { decimals: 'never' })} to go · ${goalForecast(data.progress)}`}
          </Txt>
        </Stack>

        <Row gap={space.sm}>
          <Button title="Add money" icon="plus" fill onPress={() => openSheet('add')} />
          <Button title="Withdraw" variant="secondary" fill disabled={saved <= 0} onPress={() => openSheet('withdraw')} />
          <IconButton name="pencil" tone="surface" size={44} onPress={() => navigation.navigate('GoalEdit', { id: goal.id })} />
        </Row>

        <Surface tone="sunken" padding={space.md}>
          <Txt variant="caption" tone="secondary">
            Goal money is a plan, not a separate account. Moving it here does not change your account balances. Record the actual transfer in Activity if you move it to another account.
          </Txt>
        </Surface>

        <Stack gap={space.sm}>
          <SectionHeader title="History" />
          {data.contributions.length === 0 ? (
            <Surface>
              <EmptyState compact icon="history" title="No contributions yet" message="Add money whenever you set some aside." />
            </Surface>
          ) : (
            <Surface padding={0} layout={{ overflow: 'hidden' }}>
              {data.contributions.map((item) => (
                <Row key={item.id} layout={{ paddingHorizontal: space.lg, paddingVertical: space.md }}>
                  <Stack gap={2} layout={{ flex: 1 }}>
                    <Txt variant="bodyMedium" lines={1}>
                      {item.note.length > 0 ? item.note : item.amount >= 0 ? 'Added' : 'Withdrawn'}
                    </Txt>
                    <Txt variant="caption" tone="tertiary" lines={1}>
                      {relativeDayLabel(item.occurredAt)}
                    </Txt>
                  </Stack>
                  <Amount value={item.amount} signed variant="callout" color={item.amount >= 0 ? palette.positive : palette.negative} />
                  <IconButton
                    name="x"
                    size={28}
                    tone="plain"
                    color={palette.textTertiary}
                    onPress={() => {
                      deleteContribution(item.id)
                      showToast({ message: 'Entry removed', icon: 'trash-2' })
                    }}
                  />
                </Row>
              ))}
            </Surface>
          )}
        </Stack>
      </DetailScreen>

      <Sheet visible={sheet === 'add'} title={direction === 'add' ? `Add to ${goal.name}` : `Withdraw from ${goal.name}`} onClose={() => setSheet(undefined)} height={400}>
        <Stack gap={space.lg}>
          <OptionRow
            value={direction}
            onChange={setDirection}
            options={[
              { value: 'add', label: 'Add' },
              { value: 'withdraw', label: 'Withdraw' },
            ]}
          />
          <Field label="Amount">
            <AmountField value={amount} onChange={setAmount} revision={revision} />
          </Field>
          <Field label="Note">
            <TextField value={note} placeholder="Bonus, monthly transfer…" onChange={setNote} revision={revision} />
          </Field>
          <Button title={direction === 'add' ? 'Add money' : 'Withdraw'} size="lg" disabled={amount === undefined || amount <= 0} onPress={submit} />
        </Stack>
      </Sheet>
      <ToastHost bottomOffset={24} />
    </View>
  )
}
