import type { ReactNode } from 'react'
import { ScrollView, ScrollViewContent, View, useKeyboardInset, useSafeAreaInsets, type ScrollEvent } from 'nitro-ui-renderer'
import { space, usePalette } from '../theme'
import { Row, Stack, Txt } from '../ui/primitives'
import type { LayoutStyleProps } from '../ui/types'

/**
 * Standard tab screen: a scrolling canvas with a large title header that respects the safe area.
 * Tab screens have no native navigation bar, so the header is drawn here.
 */
export function Screen({
  title,
  eyebrow,
  actions,
  children,
  footer,
  bottomInset = 120,
  onScroll,
  contentLayout,
  header,
}: {
  title?: string
  eyebrow?: string
  actions?: ReactNode
  children: ReactNode
  /** Rendered over the scroll view, pinned to the bottom (for floating buttons). */
  footer?: ReactNode
  bottomInset?: number
  onScroll?: (event: ScrollEvent) => void
  contentLayout?: LayoutStyleProps
  /** Replaces the default title block. */
  header?: ReactNode
}) {
  const palette = usePalette()
  const insets = useSafeAreaInsets()
  return (
    <View layout={{ flex: 1 }} style={{ background: palette.canvas }}>
      <ScrollView contentInsetAdjustmentBehavior="never" showsVerticalScrollIndicator={false} onScroll={onScroll}>
        <ScrollViewContent layout={{ paddingTop: insets.top + space.md, paddingBottom: insets.bottom + bottomInset, paddingHorizontal: space.lg, gap: space.xxl, ...contentLayout }}>
          {header ??
            (title !== undefined && (
              <Row justify="space-between" align="flex-end" layout={{ minHeight: 44 }}>
                <Stack gap={2} layout={{ flex: 1 }}>
                  {eyebrow !== undefined && (
                    <Txt variant="subhead" tone="secondary" lines={1}>
                      {eyebrow}
                    </Txt>
                  )}
                  <Txt variant="title1" lines={1}>
                    {title}
                  </Txt>
                </Stack>
                {actions !== undefined && <Row gap={space.sm}>{actions}</Row>}
              </Row>
            ))}
          {children}
        </ScrollViewContent>
      </ScrollView>
      {footer}
    </View>
  )
}

/** Plain scrolling body for pushed stack screens, which already have a native navigation bar. */
export function DetailScreen({ children, bottomInset = 40, contentLayout }: { children: ReactNode; bottomInset?: number; contentLayout?: LayoutStyleProps }) {
  const palette = usePalette()
  const insets = useSafeAreaInsets()
  // Room to scroll a focused field above the keyboard.
  const keyboard = useKeyboardInset()
  return (
    <View layout={{ flex: 1 }} style={{ background: palette.canvas }}>
      <ScrollView showsVerticalScrollIndicator={false}>
        <ScrollViewContent layout={{ paddingTop: space.lg, paddingBottom: Math.max(insets.bottom + bottomInset, keyboard + space.xl), paddingHorizontal: space.lg, gap: space.xxl, ...contentLayout }}>{children}</ScrollViewContent>
      </ScrollView>
    </View>
  )
}
