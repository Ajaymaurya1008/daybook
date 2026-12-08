import { useMemo } from 'react'
import { DetailScreen } from '../components/Screen'
import { useTablesVersion } from '../data/db'
import { listGoals, type GoalProgress } from '../data/entities'
import { monthYear, shortDate } from '../domain/dates'
import { formatMoney, percent } from '../domain/money'
import { useAppNavigation } from '../navigation/types'
import { space, useTheme } from '../theme'
import { Amount } from '../ui/Amount'
import { Button, EmptyState, HueIcon, ProgressBar, Row, Stack, Surface, Txt } from '../ui/primitives'

export function goalForecast(item: GoalProgress, now = Date.now()): string {
  if (item.ratio >= 1) return 'Reached'
  if (item.goal.targetDate !== null && item.goal.targetDate < now) return `Target date ${shortDate(item.goal.targetDate)} has passed`
  if (item.monthlyNeeded !== null) return `${formatMoney(item.monthlyNeeded, { decimals: 'never' })}/month to reach it by ${monthYear(item.goal.targetDate ?? now)}`
  if (item.estimatedCompletion !== null) return `At your pace: ${monthYear(item.estimatedCompletion)}`
  return 'Add money to start tracking pace'
}

export function GoalsScreen() {
  const navigation = useAppNavigation()
  const theme = useTheme()
  const version = useTablesVersion(['goals'])
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const goals = useMemo(() => listGoals(), [version])
  const saved = goals.reduce((sum, item) => sum + item.saved, 0)
  const target = goals.reduce((sum, item) => sum + item.goal.targetAmount, 0)

  return (
    <DetailScreen>
      {goals.length === 0 ? (
        <Surface>
          <EmptyState icon="piggy-bank" title="Save toward something" message="An emergency fund, a trip or a new laptop. Set a target and an optional date, and Daybook works out the monthly amount." action="Create a goal" onAction={() => navigation.navigate('GoalEdit')} />
        </Surface>
      ) : (
        <>
          <Surface tone="raised" padding={space.xl} layout={{ gap: space.sm }}>
            <Txt variant="subhead" tone="secondary" lines={1}>
              Saved across goals
            </Txt>
            <Amount value={saved} variant="display" decimals="never" animated />
            <Txt variant="footnote" tone="secondary" lines={1}>
              {`${percent(target > 0 ? saved / target : 0)} of ${formatMoney(target, { decimals: 'never' })} across ${goals.length} ${goals.length === 1 ? 'goal' : 'goals'}`}
            </Txt>
          </Surface>
          <Stack gap={space.md}>
            {goals.map((item) => {
              const color = theme.hue(item.goal.hue)
              return (
                <Surface key={item.goal.id} padding={space.lg} layout={{ gap: space.md }} onPress={() => navigation.navigate('GoalDetail', { id: item.goal.id })}>
                  <Row>
                    <HueIcon icon={item.goal.icon} hue={item.goal.hue} size={42} />
                    <Stack gap={2} layout={{ flex: 1 }}>
                      <Txt variant="bodyMedium" lines={1}>
                        {item.goal.name}
                      </Txt>
                      <Txt variant="caption" tone={item.ratio >= 1 ? 'positive' : 'tertiary'} lines={1}>
                        {goalForecast(item)}
                      </Txt>
                    </Stack>
                    <Txt variant="headline" tabular color={color} lines={1}>
                      {percent(Math.min(1, item.ratio))}
                    </Txt>
                  </Row>
                  <ProgressBar ratio={item.ratio} color={color} height={8} />
                  <Row justify="space-between">
                    <Txt variant="footnote" tabular lines={1}>
                      {formatMoney(item.saved, { decimals: 'never' })}
                    </Txt>
                    <Txt variant="footnote" tone="tertiary" tabular lines={1}>
                      {formatMoney(item.goal.targetAmount, { decimals: 'never' })}
                    </Txt>
                  </Row>
                </Surface>
              )
            })}
          </Stack>
          <Button title="New goal" icon="plus" variant="secondary" onPress={() => navigation.navigate('GoalEdit')} />
        </>
      )}
    </DetailScreen>
  )
}
