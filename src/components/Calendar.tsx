import { useState } from 'react'
import { View } from 'nitro-ui-renderer'
import { addMonths, isSameDay, monthYear, startOfDay, startOfMonth } from '../domain/dates'
import { radius, space, usePalette } from '../theme'
import { IconButton, Pressable, Row, Txt } from '../ui/primitives'

const weekdayInitials = ['M', 'T', 'W', 'T', 'F', 'S', 'S']

/** A month grid for picking a day. Weeks start on Monday. Future days can be disabled. */
export function Calendar({ value, onChange, allowFuture = false, rangeStart }: { value: number; onChange: (day: number) => void; allowFuture?: boolean; rangeStart?: number }) {
  const palette = usePalette()
  const [month, setMonth] = useState(() => startOfMonth(value))
  const today = startOfDay(Date.now())
  const first = new Date(month)
  const leading = (first.getDay() + 6) % 7
  const days = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate()
  const cells: (number | undefined)[] = [...Array.from({ length: leading }, () => undefined), ...Array.from({ length: days }, (_, index) => new Date(first.getFullYear(), first.getMonth(), index + 1).getTime())]
  while (cells.length % 7 !== 0) cells.push(undefined)
  const canGoForward = allowFuture || addMonths(month, 1) <= today
  return (
    <View layout={{ gap: space.sm }}>
      <Row justify="space-between">
        <IconButton name="chevron-left" size={34} onPress={() => setMonth((current) => addMonths(current, -1))} />
        <Txt variant="headline" lines={1}>
          {monthYear(month)}
        </Txt>
        <IconButton name="chevron-right" size={34} onPress={canGoForward ? () => setMonth((current) => addMonths(current, 1)) : undefined} />
      </Row>
      <Row gap={0}>
        {weekdayInitials.map((initial, index) => (
          <Txt key={index} variant="caption" tone="tertiary" align="center" layout={{ flex: 1 }} lines={1}>
            {initial}
          </Txt>
        ))}
      </Row>
      {Array.from({ length: cells.length / 7 }, (_, week) => (
        <Row key={week} gap={0}>
          {cells.slice(week * 7, week * 7 + 7).map((day, index) => {
            if (day === undefined) return <View key={index} layout={{ flex: 1, height: 40 }} />
            const selected = isSameDay(day, value)
            const inRange = rangeStart !== undefined && day >= startOfDay(Math.min(rangeStart, value)) && day <= startOfDay(Math.max(rangeStart, value))
            const disabled = !allowFuture && day > today
            const isToday = day === today
            return (
              <Pressable
                key={index}
                onPress={disabled ? undefined : () => onChange(day)}
                haptic="selection"
                pressedScale={0.9}
                layout={{ flex: 1, height: 40, alignItems: 'center', justifyContent: 'center' }}
                style={{ background: inRange && !selected ? palette.accentSoft : undefined }}
              >
                <View layout={{ width: 36, height: 36, alignItems: 'center', justifyContent: 'center', borderWidth: isToday && !selected ? 1 : 0 }} style={{ background: selected ? palette.accent : undefined, cornerRadius: radius.pill, borderColor: palette.accent }}>
                  <Txt variant="callout" tabular color={selected ? palette.textOnAccent : disabled ? palette.textTertiary : palette.textPrimary} lines={1}>
                    {String(new Date(day).getDate())}
                  </Txt>
                </View>
              </Pressable>
            )
          })}
        </Row>
      ))}
    </View>
  )
}
