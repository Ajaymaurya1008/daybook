import type { ReactNode } from 'react'
import { space } from '../theme'
import { IconButton, Row, Txt } from '../ui/primitives'

/** Header for sheet-presented screens, which hide the native navigation bar. */
export function ModalHeader({ title, onClose, trailing }: { title: string; onClose: () => void; trailing?: ReactNode }) {
  return (
    <Row justify="space-between" layout={{ paddingHorizontal: space.lg, paddingTop: space.lg, paddingBottom: space.sm, minHeight: 64 }}>
      <IconButton name="x" onPress={onClose} />
      <Txt variant="headline" lines={1} layout={{ flexShrink: 1 }}>
        {title}
      </Txt>
      <Row gap={0} layout={{ minWidth: 40, justifyContent: 'flex-end' }}>
        {trailing}
      </Row>
    </Row>
  )
}
