import { useMemo, type ReactNode } from 'react'
import { ScrollView, ScrollViewContent, TapGestureRecognizer, View, useSafeAreaInsets, type ViewSpec } from 'nitro-ui-renderer'
import { radius, space, usePalette } from '../theme'
import { IconButton, Row, Txt } from './primitives'

/**
 * An in-screen bottom sheet for quick pickers (bulk categorize, sort). It stays inside the current
 * screen, so it can call back into that screen's state directly. Full forms use native modal screens.
 */
export function Sheet({ visible, title, onClose, children, height = 520 }: { visible: boolean; title: string; onClose: () => void; children: ReactNode; height?: number }) {
  const palette = usePalette()
  const insets = useSafeAreaInsets()
  const scrimTap = useMemo(() => new TapGestureRecognizer(), [])
  scrimTap.onTap = onClose
  if (!visible) return null
  return (
    <View layout={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, justifyContent: 'flex-end' }}>
      <View
        gestureRecognizers={[scrimTap]}
        layout={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}
        style={{ background: palette.scrim, opacity: 0 }}
        ref={(view: ViewSpec | null) => {
          if (view === null || view.opacity > 0.5) return
          view.animateSpring(0.3, 1, () => {
            view.opacity = 1
          }).startAnimation()
        }}
      />
      <View
        layout={{ height: height + insets.bottom, paddingBottom: insets.bottom + space.md }}
        style={{ background: palette.surfaceRaised, cornerRadius: radius.xxl, maskedCorners: ['topLeft', 'topRight'], cornerCurve: 'continuous', translateY: 600 }}
        ref={(view: ViewSpec | null) => {
          if (view === null || view.translation.y === 0) return
          view.animateSpring(0.5, 0.86, () => view.setTranslation(0, 0, 0)).startAnimation()
        }}
      >
        <View layout={{ alignItems: 'center', paddingTop: space.sm }}>
          <View layout={{ width: 36, height: 5 }} style={{ background: palette.textTertiary, opacity: 0.4, cornerRadius: 3 }} />
        </View>
        <Row justify="space-between" layout={{ paddingHorizontal: space.lg, paddingTop: space.sm, paddingBottom: space.md }}>
          <Txt variant="title3" lines={1}>
            {title}
          </Txt>
          <IconButton name="x" size={32} onPress={onClose} />
        </Row>
        <ScrollView showsVerticalScrollIndicator={false}>
          <ScrollViewContent layout={{ paddingHorizontal: space.lg, paddingBottom: space.md }}>{children}</ScrollViewContent>
        </ScrollView>
      </View>
    </View>
  )
}
