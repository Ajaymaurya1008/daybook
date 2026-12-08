import type { ReactNode } from 'react'
import { View } from 'nitro-ui-renderer'
import { space, usePalette, withAlpha } from '../theme'
import { Icon, Row, Stack, Surface, Txt, type IconName } from '../ui/primitives'

/** An inline message card. `tone` decides the accent colour. */
export function Notice({ icon, title, message, tone = 'info' }: { icon: IconName; title?: string; message: string; tone?: 'info' | 'warning' | 'negative' | 'positive' }) {
  const palette = usePalette()
  const color = tone === 'warning' ? palette.warning : tone === 'negative' ? palette.negative : tone === 'positive' ? palette.positive : palette.info
  return (
    <Surface padding={space.lg} style={{ background: withAlpha(color, 0.1), borderColor: withAlpha(color, 0.3) }} layout={{ borderWidth: 1 }}>
      <Row gap={space.md} align="flex-start">
        <Icon name={icon} size={18} color={color} layout={{ marginTop: 1 }} />
        <Stack gap={space.xs} layout={{ flex: 1 }}>
          {title !== undefined && <Txt variant="subhead" weight="semibold">{title}</Txt>}
          <Txt variant="footnote" tone="secondary">
            {message}
          </Txt>
        </Stack>
      </Row>
    </Surface>
  )
}

/** Actions pinned to the bottom of a DetailScreen. Give the screen enough bottom inset to clear it. */
export function BottomBar({ children }: { children: ReactNode }) {
  const palette = usePalette()
  return (
    <View layout={{ position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: space.lg, paddingTop: space.md, paddingBottom: space.xxxl, flexDirection: 'row', gap: space.sm }} style={{ background: palette.canvas, borderColor: palette.hairline }}>
      {children}
    </View>
  )
}
