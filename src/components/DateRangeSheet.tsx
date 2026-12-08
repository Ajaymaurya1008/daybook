import { useEffect, useState } from 'react'
import { endOfDay, longDate, startOfDay, type DateRange } from '../domain/dates'
import { space } from '../theme'
import { Button, Row, Stack, Txt } from '../ui/primitives'
import { Sheet } from '../ui/Sheet'
import { Calendar } from './Calendar'

/** Pick a start day, then an end day. Tapping an earlier day second swaps them. */
export function DateRangeSheet({ visible, value, onApply, onClose }: { visible: boolean; value?: DateRange; onApply: (range: DateRange) => void; onClose: () => void }) {
  const [start, setStart] = useState<number | undefined>(undefined)
  const [end, setEnd] = useState<number | undefined>(undefined)

  useEffect(() => {
    if (!visible) return
    setStart(value === undefined ? undefined : startOfDay(value.start))
    setEnd(value === undefined ? undefined : startOfDay(value.end))
  }, [visible, value])

  const pick = (day: number) => {
    if (start === undefined || end !== undefined) {
      setStart(day)
      setEnd(undefined)
      return
    }
    setStart(Math.min(start, day))
    setEnd(Math.max(start, day))
  }

  const prompt = start === undefined ? 'Tap the first day' : end === undefined ? `From ${longDate(start)}. Now tap the last day.` : `${longDate(start)} – ${longDate(end)}`

  return (
    <Sheet visible={visible} title="Custom range" onClose={onClose} height={560}>
      <Stack gap={space.lg}>
        <Txt variant="callout" tone="secondary" lines={2}>
          {prompt}
        </Txt>
        <Calendar value={end ?? start ?? startOfDay(Date.now())} rangeStart={start} onChange={pick} />
        <Row gap={space.sm}>
          <Button title="Cancel" variant="secondary" fill onPress={onClose} />
          <Button
            title="Apply"
            fill
            disabled={start === undefined}
            onPress={() => {
              if (start === undefined) return
              onApply({ start: startOfDay(start), end: endOfDay(end ?? start) })
            }}
          />
        </Row>
      </Stack>
    </Sheet>
  )
}
