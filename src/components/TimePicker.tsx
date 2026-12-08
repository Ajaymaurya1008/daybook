import { startOfDay } from '../domain/dates'
import { radius, space, usePalette } from '../theme'
import { IconButton, Row, Segmented, Stack, Txt } from '../ui/primitives'
import { View } from 'nitro-ui-renderer'

const MINUTE = 60 * 1000
const HOUR = 60 * MINUTE

/** Hour and minute steppers with AM/PM. Changes stay within the same day as `value`. */
export function TimePicker({ value, onChange }: { value: number; onChange: (time: number) => void }) {
  const day = startOfDay(value)
  const date = new Date(value)
  const hours = date.getHours()
  const minutes = date.getMinutes()
  const set = (nextHours: number, nextMinutes: number) => onChange(day + (((nextHours % 24) + 24) % 24) * HOUR + nextMinutes * MINUTE)
  const stepMinutes = (direction: 1 | -1) => {
    // Snap to the next multiple of five, wrapping within the hour.
    const next = direction > 0 ? Math.floor(minutes / 5) * 5 + 5 : Math.ceil(minutes / 5) * 5 - 5
    set(hours, ((next % 60) + 60) % 60)
  }
  const twelve = hours % 12 === 0 ? 12 : hours % 12
  return (
    <Stack gap={space.lg} layout={{ alignItems: 'center' }}>
      <Row gap={space.lg} align="center">
        <Stepper label={String(twelve)} onUp={() => set(hours + 1, minutes)} onDown={() => set(hours - 1, minutes)} />
        <Txt variant="title1">:</Txt>
        <Stepper label={String(minutes).padStart(2, '0')} onUp={() => stepMinutes(1)} onDown={() => stepMinutes(-1)} />
      </Row>
      <Segmented
        value={hours < 12 ? 'am' : 'pm'}
        onChange={(half) => set(half === 'am' ? hours % 12 : (hours % 12) + 12, minutes)}
        options={[
          { value: 'am', label: 'AM' },
          { value: 'pm', label: 'PM' },
        ]}
        layout={{ width: 200 }}
      />
    </Stack>
  )
}

function Stepper({ label, onUp, onDown }: { label: string; onUp: () => void; onDown: () => void }) {
  const palette = usePalette()
  return (
    <Stack gap={space.xs} layout={{ alignItems: 'center' }}>
      <IconButton name="chevron-up" onPress={onUp} />
      <View layout={{ width: 84, height: 64, alignItems: 'center', justifyContent: 'center' }} style={{ background: palette.surface, cornerRadius: radius.md }}>
        <Txt variant="title1" tabular>
          {label}
        </Txt>
      </View>
      <IconButton name="chevron-down" onPress={onDown} />
    </Stack>
  )
}
